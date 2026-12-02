import { describe, expect, it } from 'vitest';
import { type Event, GameDef, type Snapshot } from '@cardtable/schema';
import { engine, seededRng, verifyDeck } from '../src';
import rummyJson from '../../schema/test/fixtures/rummy-13.json';
import { room, seats } from './table';

const rummy = GameDef.parse(rummyJson);
const ids = (cards: { id?: string }[]) => cards.map((c) => c.id);

describe('init + setup', () => {
  it('returns the pre-setup state and setup events, started first', () => {
    const { state, events } = engine.init(rummy, seats(3), seededRng(1));
    expect(state.seq).toBe(0);
    expect(state.zones.draw!.cards).toHaveLength(106);
    expect(state.zones.draw!.cards.every((c) => !c.faceUp)).toBe(true);
    expect(Object.keys(state.zones)).toEqual(['draw', 'discard', 'hand@s1', 'hand@s2', 'hand@s3', 'melds@s1', 'melds@s2', 'melds@s3']);
    expect(state.counters).toEqual({ 'points@s1': 0, 'points@s2': 0, 'points@s3': 0 });
    expect(events[0]!.kind).toBe('started');
    expect(events.at(-1)).toEqual({ kind: 'turn', seat: 's1' });
  });

  it('Rummy setup: 13 face-down per hand, 1 face-up discard, rest in draw', () => {
    const t = room(rummy, 4);
    for (const s of ['s1', 's2', 's3', 's4']) {
      expect(t.state.zones[`hand@s${s.slice(1)}`]!.cards).toHaveLength(13);
      expect(t.state.zones[`hand@${s}`]!.cards.every((c) => !c.faceUp)).toBe(true);
    }
    expect(t.state.zones.discard!.cards).toEqual([expect.objectContaining({ faceUp: true })]);
    expect(t.state.zones.draw!.cards).toHaveLength(106 - 52 - 1);
    expect(t.state.turn).toBe('s1');
    expect(t.state.seq).toBe(t.log.length);
  });

  it('deals round-robin from the top', () => {
    const t = room(rummy, 2);
    const shuffled = t.log.find((e) => e.kind === 'shuffled')!;
    if (shuffled.kind !== 'shuffled') throw 0;
    const top = ids(shuffled.cards).reverse();
    expect(ids(t.state.zones['hand@s1']!.cards)).toEqual(top.filter((_, i) => i < 26 && i % 2 === 0));
    expect(ids(t.state.zones['hand@s2']!.cards)).toEqual(top.filter((_, i) => i < 26 && i % 2 === 1));
  });

  it('commits to the post-setup deck order', () => {
    // The salt is the last 4 RNG draws, so recording them lets the test check the commitment.
    const base = seededRng(5);
    const draws: number[] = [];
    const { state, events } = engine.init(rummy, seats(2), { nextUint32: () => (draws.push(base.nextUint32()), draws.at(-1)!) });
    let s = state;
    events.forEach((b, i) => (s = engine.reduce(s, { ...b, seq: i + 1, at: 0, actor: null } as Event)));
    const order = Object.values(s.zones).flatMap((z) => z.cards.map((c) => c.id));
    const salt = draws.slice(-4).map((x) => x.toString(16).padStart(8, '0')).join('');
    const started = events[0]!;
    if (started.kind !== 'started') throw 0;
    expect(verifyDeck(started.deckHash, order, salt)).toBe(true);
    expect(verifyDeck(started.deckHash, [...order].reverse(), salt)).toBe(false);
  });

  it('keeps every card exactly once', () => {
    const t = room(rummy, 6);
    const all = Object.values(t.state.zones).flatMap((z) => ids(z.cards));
    expect(all).toHaveLength(106);
    expect(new Set(all).size).toBe(106);
  });
});

describe('permissions (Rummy zones)', () => {
  const t = () => room(rummy, 3);

  it('draw: take top only, put gm', () => {
    const r = t();
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } })).toBeNull();
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 2 } })).toMatch(/top card/);
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { at: [0] } })).toMatch(/top card/);
    const own = r.state.zones['hand@s2']!.cards[0]!.id;
    expect(r.refusal('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'draw' }, cards: { ids: [own] } })).toMatch(/put/);
    expect(r.refusal('s2', { type: 'shuffle', zone: { zone: 'draw' } })).toMatch(/shuffle/);
    expect(r.refusal('s1', { type: 'shuffle', zone: { zone: 'draw' } })).toBeNull();
  });

  it('ids must be visible to the actor, so hidden cards cannot be probed', () => {
    const r = t();
    const hidden = r.state.zones.draw!.cards.at(-1)!.id;
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { ids: [hidden] } })).toBe('bad card pick');
    const theirs = r.state.zones['hand@s3']!.cards[0]!.id;
    expect(r.refusal('s1', { type: 'peek', zone: { zone: 'hand', seat: 's3' }, cards: { ids: [theirs] } })).toBe('bad card pick');
  });

  it('hand: only the owner takes, puts, reorders; GM passes perm checks', () => {
    const r = t();
    const c = r.state.zones['hand@s3']!.cards;
    expect(r.refusal('s2', { type: 'move', from: { zone: 'hand', seat: 's3' }, to: { zone: 'discard' }, cards: { at: [0] } })).toMatch(/take/);
    expect(r.refusal('s3', { type: 'move', from: { zone: 'hand', seat: 's3' }, to: { zone: 'discard' }, cards: { at: [0] } })).toBeNull();
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, cards: { top: 1 } })).toMatch(/put/);
    expect(r.refusal('s3', { type: 'sort', zone: { zone: 'hand', seat: 's3' }, order: ids(c).reverse() as string[] })).toBeNull();
    expect(r.refusal('s2', { type: 'sort', zone: { zone: 'hand', seat: 's3' }, order: ids(c).reverse() as string[] })).toMatch(/reorder/);
    expect(r.refusal('s1', { type: 'move', from: { zone: 'hand', seat: 's3' }, to: { zone: 'discard' }, cards: { at: [0] } })).toBeNull();
  });

  it('melds: owner puts, nobody but the GM takes', () => {
    const r = t();
    r.act('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'melds', seat: 's2' }, cards: { at: [0, 1, 2] } });
    expect(r.state.zones['melds@s2']!.cards).toHaveLength(3);
    expect(r.refusal('s3', { type: 'move', from: { zone: 'hand', seat: 's3' }, to: { zone: 'melds', seat: 's2' }, cards: { at: [0] } })).toMatch(/put/);
    expect(r.refusal('s2', { type: 'move', from: { zone: 'melds', seat: 's2' }, to: { zone: 'hand', seat: 's2' }, cards: { at: [0] } })).toMatch(/take/);
    expect(r.refusal('s1', { type: 'move', from: { zone: 'melds', seat: 's2' }, to: { zone: 'hand', seat: 's2' }, cards: { at: [0] } })).toBeNull();
  });

  it('discard: anyone puts (lands face up) and takes the top', () => {
    const r = t();
    const card = r.state.zones['hand@s2']!.cards[0]!;
    r.act('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [card.id] } });
    expect(r.state.zones.discard!.cards.at(-1)).toEqual({ id: card.id, faceUp: true });
    expect(r.refusal('s3', { type: 'move', from: { zone: 'discard' }, to: { zone: 'hand', seat: 's3' }, cards: { at: [0] } })).toMatch(/top card/);
    r.act('s3', { type: 'move', from: { zone: 'discard' }, to: { zone: 'hand', seat: 's3' }, cards: { ids: [card.id] }, faceUp: false });
    expect(r.state.zones['hand@s3']!.cards.at(-1)).toEqual({ id: card.id, faceUp: false });
  });

  it('refuses unknown or mis-addressed zones and counters', () => {
    const r = t();
    expect(r.refusal('s2', { type: 'move', from: { zone: 'hand' }, to: { zone: 'discard' }, cards: { top: 1 } })).toMatch(/no zone/);
    expect(r.refusal('s2', { type: 'shuffle', zone: { zone: 'draw', seat: 's2' } })).toMatch(/no zone/);
    expect(r.refusal('s2', { type: 'counter', counter: { counter: 'points', seat: 's3' }, delta: 5 })).toMatch(/not your counter/);
    expect(r.refusal('s2', { type: 'counter', counter: { counter: 'nope' }, delta: 5 })).toMatch(/no counter/);
    expect(r.act('s2', { type: 'counter', counter: { counter: 'points', seat: 's2' }, delta: 5 }).counters['points@s2']).toBe(5);
  });

  it('peek reveals faces only to the actor; flip and reveal need take', () => {
    const r = t();
    const before = r.state;
    r.act('s1', { type: 'peek', zone: { zone: 'draw' }, cards: { top: 2 } });
    const e = r.log.at(-1)!;
    expect(engine.redactEvent(e, 's1', before)).toEqual(e);
    const other = engine.redactEvent(e, 's2', before);
    if (other.kind !== 'peeked') throw 0;
    expect(other.cards).toEqual([{ hidden: true }, { hidden: true }]);
    expect(r.state.zones).toEqual(before.zones);
    expect(r.refusal('s2', { type: 'peek', zone: { zone: 'draw' }, cards: { top: 1 } })).toMatch(/look/);
    expect(r.refusal('s2', { type: 'reveal', zone: { zone: 'hand', seat: 's3' } })).toMatch(/take/);
    r.act('s2', { type: 'reveal', zone: { zone: 'hand', seat: 's2' } });
    expect(r.state.zones['hand@s2']!.cards.every((c) => c.faceUp)).toBe(true);
  });
});

describe('visibility and redaction', () => {
  it('each seat sees only its own hand, the GM included; face-up and `all` cards are public', () => {
    const r = room(rummy, 3);
    r.act('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'melds', seat: 's2' }, cards: { at: [0] } });
    const hidden = (v: Snapshot, key: string) => v.zones[key]!.cards.every((c) => 'hidden' in c);
    const shown = (v: Snapshot, key: string) => v.zones[key]!.cards.every((c) => !('hidden' in c));
    for (const viewer of ['s1', 's2', 's3', 'spectator']) {
      const v = engine.redactState(r.state, viewer);
      for (const s of ['s1', 's2', 's3']) expect(viewer === s ? shown(v, `hand@${s}`) : hidden(v, `hand@${s}`)).toBe(true);
      expect(hidden(v, 'draw')).toBe(true);
      expect(shown(v, 'discard')).toBe(true);
      expect(shown(v, 'melds@s2')).toBe(true);
    }
  });
});

describe('turns, phase and GM controls', () => {
  it('turn marker is advisory unless turns.enforce', () => {
    const free = room(rummy, 3);
    expect(free.refusal('s3', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, cards: { top: 1 } })).toBeNull();
    const locked = room({ ...rummy, turns: { order: 'clockwise', enforce: true } }, 3);
    expect(locked.refusal('s3', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, cards: { top: 1 } })).toMatch(/turn/);
    expect(locked.refusal('s3', { type: 'endTurn' })).toMatch(/turn/);
    locked.act('s1', { type: 'endTurn' });
    expect(locked.state.turn).toBe('s2');
    expect(locked.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } })).toBeNull();
    // GM is exempt from the lock.
    expect(locked.refusal('s1', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } })).toBeNull();
  });

  it('turn order wraps, honours counterclockwise and skip', () => {
    const r = room({ ...rummy, turns: { order: 'counterclockwise', enforce: false } }, 3);
    expect(r.state.turn).toBe('s3');
    r.act('s3', { type: 'endTurn' });
    expect(r.state.turn).toBe('s2');
    r.act('s1', { type: 'skip' });
    expect(r.state.turn).toBe('s1');
    r.act('s1', { type: 'skip' });
    expect(r.state.turn).toBe('s3');
  });

  it('GM-only intents, pause blocks players, remove passes the turn, handover moves the GM', () => {
    const r = room(rummy, 3);
    for (const type of ['pause', 'end', 'skip'] as const) expect(r.refusal('s2', { type })).toBe('GM only');
    r.act('s1', { type: 'pause' });
    expect(r.state.phase).toBe('paused');
    expect(r.refusal('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } })).toMatch(/paused/);
    r.act('s1', { type: 'resume' });
    r.act('s1', { type: 'endTurn' });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.state.seats.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(r.state.turn).toBe('s3');
    expect(r.refusal('s2', { type: 'endTurn' })).toBe('not seated');
    r.act('s1', { type: 'handover', seat: 's3' });
    expect(r.state.seats.find((s) => s.id === 's3')!.role).toBe('gm');
    expect(r.refusal('s1', { type: 'pause' })).toBe('GM only');
    r.act('s3', { type: 'undoRequest', target: 2 });
    expect(r.log.at(-1)!.kind).toBe('undoRequested');
    r.act('s3', { type: 'end' });
    expect(r.state.phase).toBe('ended');
    expect(r.refusal('s3', { type: 'endTurn' })).toBe('game over');
  });

  it('GM deal tops up every hand', () => {
    const r = room(rummy, 2);
    r.act('s1', { type: 'deal', from: { zone: 'draw' }, to: 'hand', count: 2 });
    expect(r.state.zones['hand@s1']!.cards).toHaveLength(15);
    expect(r.state.zones['hand@s2']!.cards).toHaveLength(15);
    expect(r.refusal('s2', { type: 'deal', from: { zone: 'draw' }, to: 'hand', count: 1 })).toBe('GM only');
  });
});

describe('rules support', () => {
  const teams = GameDef.parse({
    ...rummyJson,
    teams: 'opposite',
    counters: [...rummyJson.counters, { id: 'tricks', owner: 'team', initial: 0 }],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: { byRound: [3, 5] } } }],
  });

  it('team counters: one per team, team1 = 1st and 3rd playing seat; players bump only their own team', () => {
    const r = room(teams, 4);
    expect(r.state.counters).toMatchObject({ 'tricks@team1': 0, 'tricks@team2': 0 });
    r.act('s3', { type: 'counter', counter: { counter: 'tricks', seat: 'team1' }, delta: 2 });
    expect(r.state.counters['tricks@team1']).toBe(2);
    expect(r.refusal('s2', { type: 'counter', counter: { counter: 'tricks', seat: 'team1' }, delta: 1 })).toBe('not your counter');
    expect(r.refusal('s2', { type: 'counter', counter: { counter: 'tricks', seat: 'team2' }, delta: 1 })).toBeNull();
  });

  it('init deals the byRound count for the given round', () => {
    expect(room(teams, 2).state.zones['hand@s1']!.cards).toHaveLength(3);
    const { state, events } = engine.init(teams, seats(2), seededRng(1), 2);
    let s = state;
    events.forEach((b, i) => (s = engine.reduce(s, { ...b, seq: i + 1, at: 0, actor: null } as Event)));
    expect(s.zones['hand@s1']!.cards).toHaveLength(5);
  });

  it('the system actor (null) has GM rights; setTurn is GM/system only and emits one turn event', () => {
    const r = room(rummy, 3);
    expect(engine.apply(r.state, null, { type: 'setTurn', seat: 's3' }, r.rng)).toEqual({ ok: true, events: [{ kind: 'turn', seat: 's3' }] });
    expect(engine.apply(r.state, null, { type: 'move', from: { zone: 'draw' }, to: { zone: 'discard' }, cards: { top: 2 } }, r.rng).ok).toBe(true);
    expect(r.refusal('s2', { type: 'setTurn', seat: 's2' })).toBe('GM only');
    expect(r.refusal('s1', { type: 'setTurn', seat: 'nobody' })).toBe('not a playing seat');
  });

  it('deal honours faceUp', () => {
    const r = room(rummy, 2);
    r.act('s1', { type: 'deal', from: { zone: 'draw' }, to: 'hand', count: 1, faceUp: true });
    expect(r.state.zones['hand@s2']!.cards.at(-1)!.faceUp).toBe(true);
  });

  it('state and every snapshot keep the deck hash from `started`', () => {
    const r = room(rummy, 2);
    const started = r.log[0]!;
    if (started.kind !== 'started') throw 0;
    expect(r.state.deckHash).toBe(started.deckHash);
    expect(engine.redactState(r.state, 's2').deckHash).toBe(started.deckHash);
  });
});
