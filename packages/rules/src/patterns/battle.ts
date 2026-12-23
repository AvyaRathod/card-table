import type { BattleShip, RulesView, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- battle (Sea Battle): both hide five ships, then take turns firing (a hit fires again); the first to sink all five wins ----

export const BATTLE_SIZE = 10;
/** The fleet, longest first: a ship's number is its place here. */
export const BATTLE_SHIPS = [
  { name: 'Carrier', length: 5 },
  { name: 'Cruiser', length: 4 },
  { name: 'Frigate', length: 3 },
  { name: 'Submarine', length: 3 },
  { name: 'Patrol boat', length: 2 },
] as const;

type Battle = NonNullable<RulesState['battle']>;

/** The squares ship number `i` covers at `s`; null = it runs off the board. */
export function shipCells(s: BattleShip, i: number): number[] | null {
  const { length } = BATTLE_SHIPS[i]!;
  const end = (s.down ? Math.floor(s.at / BATTLE_SIZE) : s.at % BATTLE_SIZE) + length;
  return end > BATTLE_SIZE ? null : Array.from({ length }, (_, k) => s.at + k * (s.down ? BATTLE_SIZE : 1));
}

/** Ship number `i` at `s` and every square round it, corners too: no other ship may be there. */
export function shipArea(s: BattleShip, i: number): number[] {
  const near = (c: number) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [Math.floor(c / BATTLE_SIZE) + dy, (c % BATTLE_SIZE) + dx] as const));
  const on = (n: number) => n >= 0 && n < BATTLE_SIZE;
  return [...new Set((shipCells(s, i) ?? []).flatMap(near).filter(([y, x]) => on(y) && on(x)).map(([y, x]) => y * BATTLE_SIZE + x))];
}

/** Why a fleet can't be placed so; null = it can. */
export function fleetProblem(ships: readonly BattleShip[]): string | null {
  const used = new Set<number>();
  const near = new Set<number>();
  for (const [i, s] of ships.entries()) {
    const cells = shipCells(s, i);
    if (!cells) return `the ${BATTLE_SHIPS[i]!.name} goes off the board`;
    if (cells.some((c) => used.has(c))) return 'two ships overlap';
    if (cells.some((c) => near.has(c))) return 'ships can’t touch, not even at a corner';
    for (const c of cells) used.add(c);
    for (const c of shipArea(s, i)) near.add(c);
  }
  return null;
}

const other = (b: Battle, seat: SeatId) => b.order.find((s) => s !== seat)!;
const isSunk = (b: Battle, seat: SeatId, i: number) => shipCells(b.fleets[seat]![i]!, i)!.every((c) => b.fired[seat]!.includes(c));
const afloat = (b: Battle, seat: SeatId) => (b.fleets[seat] ? BATTLE_SHIPS.filter((_, i) => !isSunk(b, seat, i)).length : BATTLE_SHIPS.length);
/** Shots `seat` fires a turn: never more than the squares left. */
const shotsOf = (b: Battle, seat: SeatId) => Math.min(b.salvo ? afloat(b, seat) : 1, BATTLE_SIZE ** 2 - b.fired[other(b, seat)]!.length);

function giveTurn(run: Run, seat: SeatId) {
  const b = run.rs.battle!;
  b.turn = seat;
  b.turns += 1;
  run.giveTurn(seat);
}

function finish(run: Run, winner: SeatId) {
  Object.assign(run.rs.battle!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function fire(run: Run, seat: SeatId, cells: number[]): string | null {
  const b = run.rs.battle!;
  const foe = other(b, seat);
  const need = shotsOf(b, seat);
  if (new Set(cells).size !== cells.length || cells.some((c) => b.fired[foe]!.includes(c))) return 'you have fired there already';
  if (cells.length !== need) return need === 1 ? 'pick one square' : `pick ${need} squares`;
  const before = BATTLE_SHIPS.map((_, i) => isSunk(b, foe, i));
  b.fired[foe]!.push(...cells);
  const ships = b.fleets[foe]!.flatMap((s, i) => shipCells(s, i)!);
  const sunk = BATTLE_SHIPS.map((_, i) => i).filter((i) => !before[i] && isSunk(b, foe, i));
  const hits = cells.filter((c) => ships.includes(c)).length;
  b.last = { seat, cells, hits, sunk };
  // Nothing can be next to a ship, so sinking one clears the sea round it.
  for (const i of sunk) b.fired[foe]!.push(...shipArea(b.fleets[foe]![i]!, i).filter((c) => !b.fired[foe]!.includes(c) && !ships.includes(c)));
  if (!afloat(b, foe)) finish(run, seat);
  else giveTurn(run, hits && !b.salvo ? seat : foe); // Classic: a hit fires again
  return null;
}

/** What each player's sea shows: hits and misses, and only the ships already sunk (all of them once it's over). */
function battleView({ fleets, fired, ...pub }: Battle): Pick<RulesView, 'battle' | 'fleets'> {
  const b = { ...pub, fleets, fired };
  const seas = Object.fromEntries(
    b.order.map((s) => {
      const fleet = fleets[s] ?? [];
      const taken = fleet.flatMap((x, i) => shipCells(x, i)!);
      return [s, {
        shots: fired[s]!.map((cell) => ({ cell, hit: taken.includes(cell) })),
        sunk: fleet.flatMap((x, ship) => (isSunk(b, s, ship) ? [{ ...x, ship }] : [])),
        afloat: afloat(b, s),
        ...(b.step === 'over' && fleets[s] ? { fleet } : {}),
      }];
    }),
  );
  return { battle: { ...pub, ready: b.order.filter((s) => fleets[s]), shots: b.turn ? shotsOf(b, b.turn) : 0, seas }, fleets };
}

export const battle: PartyPattern<'battle'> = {
  name: 'battle',
  zones: ['deck'],
  owns: (rs) => !!rs.battle,
  moveHint: 'tap the sea',
  start(run, p) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.battle = { step: 'place', salvo: p.salvo, order, turn: null, turns: 0, last: null, fleets: {}, fired: Object.fromEntries(order.map((s) => [s, []])) };
  },
  allowed(_state, rs, seat) {
    const b = rs.battle!;
    if (b.step === 'place') return b.order.includes(seat) ? [{ type: 'fleet' }] : [];
    return b.step === 'fire' && b.turn === seat ? [{ type: 'fire' }] : [];
  },
  event(run, e) {
    const b = run.rs.battle!;
    if (e.kind === 'seatRemoved' && b.step !== 'over' && b.order.includes(e.seat)) finish(run, other(b, e.seat));
  },
  intent(run, seat, ri) {
    const b = run.rs.battle!;
    if (ri.type === 'fire') return fire(run, seat, ri.cells);
    if (ri.type !== 'fleet') return `you can't ${ri.type} in Sea Battle`;
    const problem = fleetProblem(ri.ships);
    if (problem) return problem;
    b.fleets[seat] = ri.ships;
    if (b.order.every((s) => b.fleets[s])) {
      b.step = 'fire';
      giveTurn(run, b.order[0]!);
    }
    return null;
  },
  view: (rs) => battleView(rs.battle!),
  deadline(rs, turnSeconds) {
    const b = rs.battle!;
    return turnSeconds && b.step === 'fire' ? { key: `battle:${b.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout(run) {
    const b = run.rs.battle!;
    if (b.step !== 'fire' || !b.turn) return;
    run.log.push(`time ran out for ${b.turn}`);
    giveTurn(run, other(b, b.turn));
  },
};
