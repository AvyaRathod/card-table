import { type Event, type EventBody, GameDef, type GameIntent, type GameState, type Seat, type SeatId, formatCardId, type Rank, type Suit } from '@cardtable/schema';
import { engine, seededRng } from '@cardtable/engine';
import { type RuleIntent, type RulesIntent, type RulesState, afterEvent, applyRulesIntent, checkIntent, startRules } from '../src';

export const seats = (n: number): Seat[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `P${i + 1}`, role: i ? 'player' : 'gm', plays: true }));

/** "8C" → "8C#0"; colour-deck codes ("t7", "W4") just get the copy. */
export const id = (code: string, copy = 0) => {
  const m = /^(10|[AJQK2-9])([SHDC])$/.exec(code);
  return m ? formatCardId(m[1] as Rank, m[2] as Suit, copy) : `${code}#${copy}`;
};

/**
 * A room the way apps/server should wire rules in: every player intent goes through checkIntent (block = reject),
 * then the engine; every committed event goes through afterEvent; rule intents are applied as the GM with actor null.
 */
export function room(raw: unknown, players: number, seed = 1) {
  const def = GameDef.parse(raw);
  const rng = seededRng(seed);
  const gm = 's1';
  const init = engine.init(def, seats(players), rng);
  const t = { def, state: init.state as GameState, rs: null as unknown as RulesState, log: [] as string[], events: [] as Event[] };
  const queue: RuleIntent[] = [];
  const commit = (bodies: EventBody[], actor: SeatId | null, rules = true) => {
    for (const b of bodies) {
      const e = { ...b, seq: t.state.seq + 1, at: 0, actor } as Event;
      t.state = engine.reduce(t.state, e);
      t.events.push(e);
      if (rules && t.rs) take(afterEvent(def, t.state, t.rs, e));
    }
  };
  const take = (o: { rs: RulesState; intents: RuleIntent[]; log: string[] }) => {
    t.rs = o.rs;
    t.log.push(...o.log);
    queue.push(...o.intents);
  };
  const drain = () => {
    for (let guard = 0; queue.length; guard++) {
      if (guard > 5000) throw new Error('rules loop');
      const { actor, intent } = queue.shift()!;
      const r = engine.apply(t.state, actor, intent, rng);
      if (!r.ok) throw new Error(`rule intent refused: ${r.reason} ${JSON.stringify(intent)}`);
      commit(r.events, actor);
    }
  };
  commit(init.events, null, false);
  take(startRules(def, t.state));
  drain();

  /** A player intent: returns the verdict; applied unless blocked. */
  const act = (seat: SeatId, intent: GameIntent) => {
    const v = checkIntent(def, t.state, t.rs, seat, intent);
    if (v.verdict === 'block') return v;
    const r = engine.apply(t.state, seat, intent, rng);
    if (!r.ok) throw new Error(r.reason);
    commit(r.events, seat);
    drain();
    return v;
  };
  const rule = (seat: SeatId, ri: RulesIntent, now = 0) => {
    const r = applyRulesIntent(def, t.state, t.rs, seat, ri, now);
    if (!r.ok) return r;
    take(r);
    drain();
    return r;
  };
  const check = (seat: SeatId, intent: GameIntent) => checkIntent(def, t.state, t.rs, seat, intent);
  /** Replace zone contents (test setup only). Codes like "8C"; cards keep faceUp false except in `top` zones. */
  const rig = (zones: Record<string, string[]>) => {
    const used = new Set(Object.values(zones).flat().map((c) => id(c)));
    const all = Object.fromEntries(Object.entries(t.state.zones).map(([k, z]) => [k, { cards: z.cards.filter((c) => !used.has(c.id)) }]));
    for (const [k, codes] of Object.entries(zones)) all[k] = { cards: codes.map((c) => ({ id: id(c), faceUp: k === 'discard' })) };
    t.state = { ...t.state, zones: all };
  };
  const hand = (seat: SeatId) => t.state.zones[`hand@${seat}`]!.cards.map((c) => c.id);
  const play = (seat: SeatId, code: string, to = 'discard') => act(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: to }, cards: { ids: [id(code)] } });
  return Object.assign(t, { act, rule, check, rig, hand, play, drain, take });
}
