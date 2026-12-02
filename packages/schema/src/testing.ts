import type { Engine } from './interfaces';
import { type Event, type GameState, type RedactedEvent, type Snapshot, counterKey, zoneKey } from './state';

/**
 * Stand-in Engine for lanes that need one before packages/engine lands.
 * Accepts every intent and emits one `turn` event giving the marker to the actor; no cards ever move.
 */
export const fakeEngine: Engine = {
  init(def, seats) {
    const zones: GameState['zones'] = {};
    const counters: GameState['counters'] = {};
    const players = seats.filter((s) => s.plays);
    for (const z of def.zones)
      for (const seat of z.owner === 'each' ? players.map((s) => s.id) : [undefined])
        zones[zoneKey({ zone: z.id, seat })] = { cards: [] };
    for (const c of def.counters)
      for (const seat of c.owner === 'each' ? players.map((s) => s.id) : [undefined])
        counters[counterKey({ counter: c.id, seat })] = c.initial;
    const state: GameState = { def, seats, zones, counters, turn: null, phase: 'playing', seq: 0, undone: [] };
    return { state, events: [{ kind: 'started', deckHash: 'fake' }] };
  },
  apply(_state, actor) {
    return { ok: true, events: [{ kind: 'turn', seat: actor }] };
  },
  reduce<S extends GameState | Snapshot>(state: S, event: Event | RedactedEvent): S {
    return { ...state, seq: event.seq, turn: event.kind === 'turn' ? event.seat : state.turn };
  },
  redactState: (state) => state,
  redactEvent: (event) => event,
};
