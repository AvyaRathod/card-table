import { engine, seededRng } from '@cardtable/engine';
import { Klondike } from '@cardtable/rules';
import type { Event, GameDef, GameState, Rng, Seat } from '@cardtable/schema';

/** Shuffles tried before Easy settles for a random deal. */
const TRIES = 80;
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

/** The table after the engine deals `def` with this seed (what the room will deal from the same rng). */
export function dealt(def: GameDef, seats: Seat[], seed: number): GameState {
  const { state, events } = engine.init(def, seats, seededRng(seed));
  return events.reduce((s, body, i) => engine.reduce(s, { ...body, seq: i + 1, at: 0, actor: null } as Event), state);
}

const winnable = (def: GameDef) => typeof def.turn === 'object' && def.turn.pattern === 'klondike' && !!def.turn.winnable;

/** A seed to deal `def` from; on Easy, one whose deal the hints play out to a win. */
export function dealSeed(def: GameDef, seats: Seat[]): number {
  let seed = randomSeed();
  if (winnable(def)) for (let n = 0; n < TRIES && !Klondike.playOut(Klondike.fromZones(dealt(def, seats, seed).zones), 1, 4000); n++) seed = randomSeed();
  return seed;
}

/** Easy Solitaire: a winnable deal, as an rng for the room to deal from. Other deals: undefined (shuffled at random). */
export function winnableRng(def: GameDef, seats: Seat[]): Rng | undefined {
  return winnable(def) ? seededRng(dealSeed(def, seats)) : undefined;
}
