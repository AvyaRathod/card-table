import type { Event, EventBody, GameDef, GameIntent, GameState, Seat, SeatId } from '@cardtable/schema';
import { engine, seededRng } from '../src';

/** Seats s1..sN; s1 is the GM and plays. */
export const seats = (n: number): Seat[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `P${i + 1}`, role: i ? 'player' : 'gm', plays: true }));

/** Minimal in-memory room: stamps, logs and reduces events the way apps/server will. */
export function room(def: GameDef, players = 2, seed = 1) {
  const rng = seededRng(seed);
  const { state: initial, events } = engine.init(def, seats(players), rng);
  const t = { initial, state: initial, log: [] as Event[], rng };
  const commit = (bodies: EventBody[], actor: SeatId | null) => {
    for (const b of bodies) {
      const e = { ...b, seq: t.state.seq + 1, at: 0, actor } as Event;
      t.log.push(e);
      t.state = engine.reduce(t.state, e);
    }
  };
  commit(events, null);
  /** Apply an intent; throws with the reason if refused. */
  const act = (actor: SeatId, intent: GameIntent): GameState => {
    const r = engine.apply(t.state, actor, intent, rng);
    if (!r.ok) throw new Error(r.reason);
    commit(r.events, actor);
    return t.state;
  };
  /** Reason the intent is refused, or null if it would be accepted (state unchanged either way). */
  const refusal = (actor: SeatId, intent: GameIntent) => {
    const r = engine.apply(t.state, actor, intent, rng);
    return r.ok ? null : r.reason;
  };
  return Object.assign(t, { act, refusal, commit });
}
