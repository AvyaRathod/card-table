import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type CardPick, type GameDef, type GameIntent, type GameState, type Snapshot, GameDef as GameDefSchema, zoneKey } from '@cardtable/schema';
import { engine, verifyDeck } from '../src';
import rummyJson from '../../schema/test/fixtures/rummy-13.json';
import { room } from './table';

const rummy = GameDefSchema.parse(rummyJson);
// Every perm open, a `top` pile that starts face down, private and public per-player zones.
const open = { take: 'any', put: 'any', look: 'any', shuffle: 'any', reorder: 'any' } as const;
const mixed: GameDef = {
  ...rummy,
  id: 'mixed',
  deck: { base: 'standard52', copies: 1, jokers: 1, removeRanks: ['2', '3'] },
  zones: [
    { id: 'pile', owner: 'table', layout: 'stack', visibility: 'top', perms: open },
    { id: 'pool', owner: 'table', layout: 'grid', visibility: 'none', perms: { take: 'top', put: 'any', look: 'owner' } },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: open },
    { id: 'show', owner: 'each', layout: 'spread', visibility: 'all', perms: { put: 'owner', take: 'owner' } },
  ],
  setup: [{ shuffle: 'pile' }, { deal: { from: 'pile', to: 'hand', count: 5 } }, { move: { from: 'pile', to: 'pool', count: 4 } }],
  turns: { order: 'clockwise', enforce: true },
  counters: [{ id: 'pot', owner: 'table', initial: 0 }, { id: 'chips', owner: 'each', initial: 10 }],
};

const refOf = (key: string) => {
  const [zone, seat] = key.split('@') as [string, string?];
  return seat ? { zone, seat } : { zone };
};

/** Turn five arbitrary numbers into some intent against the current state (many will be refused; that's fine). */
function intentFrom(s: GameState, [k, a, b, c]: number[]): GameIntent {
  const keys = Object.keys(s.zones);
  const z = refOf(keys[a! % keys.length]!);
  const z2 = refOf(keys[b! % keys.length]!);
  const cards = s.zones[keys[a! % keys.length]!]!.cards;
  const pick: CardPick =
    c! % 3 === 0 ? { top: (b! % 3) + 1 } : c! % 3 === 1 ? { at: [b! % Math.max(cards.length, 1)] } : { ids: [cards[b! % Math.max(cards.length, 1)]?.id ?? 'AS#0'] };
  const seat = s.seats[b! % s.seats.length]?.id ?? 's1';
  const all: GameIntent[] = [
    { type: 'move', from: z, to: z2, cards: pick },
    { type: 'move', from: z, to: z2, cards: pick, faceUp: c! % 2 === 0 },
    { type: 'flip', zone: z, cards: pick },
    { type: 'reveal', zone: z },
    { type: 'shuffle', zone: z },
    { type: 'deal', from: z, to: refOf(keys[b! % keys.length]!).zone, count: (c! % 2) + 1 },
    { type: 'peek', zone: z, cards: pick },
    { type: 'sort', zone: z, order: cards.map((x) => x.id).reverse() },
    { type: 'counter', counter: { counter: c! % 2 ? 'chips' : 'pot', seat: c! % 2 ? seat : undefined }, delta: b! - 5 },
    { type: 'endTurn' },
    { type: 'skip' },
    { type: 'pause' },
    { type: 'resume' },
    { type: 'remove', seat },
    { type: 'handover', seat },
    { type: 'undoRequest', target: b! + 1 },
  ];
  return all[k! % all.length]!;
}

/** Independent statement of who may see a face: face up, an `all` zone, or your own `owner` zone. */
function mayView(def: GameDef, key: string, faceUp: boolean, viewer: string) {
  const { zone, seat } = refOf(key);
  const vis = def.zones.find((d) => d.id === zone)!.visibility;
  return faceUp || vis === 'all' || (vis === 'owner' && seat === viewer);
}

function assertNoLeak(snap: Snapshot, full: GameState, viewer: string) {
  expect('commit' in snap).toBe(false);
  for (const [key, z] of Object.entries(snap.zones))
    z.cards.forEach((c, i) => {
      if ('hidden' in c) return;
      expect(full.zones[key]!.cards[i]).toEqual(c);
      expect(mayView(full.def, key, c.faceUp, viewer)).toBe(true);
    });
}

describe('redaction and replay (property)', () => {
  it('replay(log) == state; redacted replay == redact(state); no face ever leaks', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 1, max: 4 }),
        fc.integer(),
        fc.array(fc.tuple(fc.nat(9), fc.array(fc.nat(60), { minLength: 4, maxLength: 4 })), { maxLength: 60 }),
        (useMixed, players, seed, steps) => {
          const t = room(useMixed ? mixed : rummy, players, seed);
          const viewers = [...t.state.seats.map((s) => s.id), 'watcher'];
          const snaps = new Map(viewers.map((v) => [v, engine.redactState(t.initial, v)]));
          let full = t.initial;
          // Push every not-yet-seen log event through each viewer's redacted stream and compare.
          const feed = () => {
            for (const e of t.log.slice(full.seq)) {
              for (const v of viewers) {
                const red = engine.redactEvent(e, v, full);
                if (red.kind === 'moved' || red.kind === 'flipped' || red.kind === 'shuffled' || red.kind === 'peeked') {
                  const key = zoneKey(red.kind === 'moved' ? red.to : red.zone);
                  for (const c of red.cards)
                    if (!('hidden' in c)) expect((red.kind === 'peeked' && v === e.actor) || mayView(full.def, key, c.faceUp, v)).toBe(true);
                }
                snaps.set(v, engine.reduce(snaps.get(v)!, red));
              }
              full = engine.reduce(full, e);
              for (const v of viewers) {
                expect(snaps.get(v)).toEqual(engine.redactState(full, v));
                assertNoLeak(snaps.get(v)!, full, v);
              }
            }
          };
          feed();
          for (const [actorIdx, nums] of steps) {
            const actor = t.state.seats[actorIdx % (t.state.seats.length + 1)]?.id ?? 'stranger';
            const r = engine.apply(t.state, actor, intentFrom(t.state, nums), t.rng);
            if (!r.ok) continue;
            t.commit(r.events, actor);
            feed();
          }
          // Ending (if a random step didn't already) reveals a deck order that matches the start commitment.
          if (t.state.phase !== 'ended') {
            const gm = t.state.seats.find((x) => x.role === 'gm')!.id;
            if (t.state.phase === 'paused') t.act(gm, { type: 'resume' });
            t.act(gm, { type: 'end' });
            feed();
          }
          const [started, ended] = [t.log[0]!, t.log.at(-1)!];
          if (started.kind !== 'started' || ended.kind !== 'ended') throw new Error('log must open with started and close with ended');
          expect(verifyDeck(started.deckHash, ended.deckOrder, ended.salt)).toBe(true);
          const replay = t.log.reduce((s, e) => engine.reduce(s, e), t.initial);
          expect(replay).toEqual(t.state);
          const ids = Object.values(t.state.zones).flatMap((z) => z.cards.map((c) => c.id));
          expect(new Set(ids).size).toBe(ids.length);
          expect(ids.length).toBe(t.initial.zones[t.state.def.zones[0]!.id]!.cards.length);
        },
      ),
      { numRuns: 150 },
    );
  });
});
