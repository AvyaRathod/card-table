import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- goose (the Game of the Goose): two dice, 63 squares; geese fly you on, dangers hold you up; first to land on 63 wins ----

export const GOOSE_END = 63;
export const GEESE: readonly number[] = [5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59];
export const GOOSE_INN = 19;
/** The well and the prison: you wait there until another player lands on it. */
export const GOOSE_TRAPS: readonly number[] = [31, 52];
/** Squares that send you to another one. */
const JUMPS: Record<number, { to: number; why: Leg['why'] }> = { 6: { to: 12, why: 'bridge' }, 42: { to: 30, why: 'maze' }, 58: { to: 1, why: 'death' } };

type Goose = NonNullable<RulesState['goose']>;
type Leg = NonNullable<Goose['last']>['moves'][number]['legs'][number];

/** Everywhere a throw takes a goose standing on `from` (0 = not on the board yet), stop by stop. */
export function goosePath(from: number, a: number, b: number): Leg[] {
  const total = a + b;
  // A first 9 would fly from goose to goose all the way to 63.
  if (from === 0 && total === 9) return [{ to: a === 4 || a === 5 ? 53 : 26, why: 'dice' }];
  const legs: Leg[] = [];
  let [at, dir, why]: [number, number, Leg['why']] = [from, 1, 'throw'];
  do {
    let to = at + dir * total;
    if (to > GOOSE_END) {
      legs.push({ to: GOOSE_END, why });
      to = 2 * GOOSE_END - to;
      // A goose met on the way back sends you further back: forwards could bounce for ever.
      [dir, why] = [-1, 'back'];
    }
    legs.push({ to, why });
    [at, why] = [to, 'goose'];
  } while (GEESE.includes(at));
  const jump = JUMPS[at];
  if (jump) legs.push(jump);
  return legs;
}

/** A shuffled pile's order as two dice: the relative ranks of its 6th and 12th cards are independent and uniform. */
export function twoDice(shuffled: readonly string[]): [number, number] {
  const rank = (i: number) => shuffled.slice(0, i).filter((x) => x < shuffled[i]!).length;
  return [(rank(5) % 6) + 1, (rank(11) % 6) + 1];
}

/** The next player who can throw: a missed turn is used up on the way. If nobody can, everyone waiting climbs out. */
function nextTurn(run: Run, after: SeatId) {
  const g = run.rs.goose!;
  if (g.order.every((s) => g.stuck.includes(s))) {
    g.stuck = [];
    if (g.last) g.last.opened = true;
  }
  let i = g.order.indexOf(after);
  let seat: SeatId;
  do {
    seat = g.order[(i = (i + 1) % g.order.length)]!;
    if (g.stuck.includes(seat)) continue;
    if (!g.resting.includes(seat)) break;
    g.resting = g.resting.filter((s) => s !== seat);
  } while (true);
  Object.assign(g, { step: 'play', turn: seat, turns: g.turns + 1 });
  run.giveTurn(seat);
}

function finish(run: Run, winner: SeatId) {
  Object.assign(run.rs.goose!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function move(run: Run, seat: SeatId, dice: [number, number]) {
  const g = run.rs.goose!;
  const from = g.pos[seat] ?? 0;
  const legs = goosePath(from, ...dice);
  const at = (g.pos[seat] = legs.at(-1)!.to);
  g.last = { n: (g.last?.n ?? 0) + 1, dice, moves: [{ seat, from, legs }], freed: null, opened: false };
  run.log.push(`${seat} threw ${dice.join(' + ')}: ${from} to ${at}`);
  if (at === GOOSE_END) return finish(run, seat);
  if (at === GOOSE_INN) g.resting.push(seat);
  if (GOOSE_TRAPS.includes(at)) {
    g.last.freed = g.stuck.find((s) => g.pos[s] === at) ?? null;
    g.stuck = [...g.stuck.filter((s) => s !== g.last!.freed), seat];
  }
  nextTurn(run, seat);
}

function throwDice(run: Run) {
  run.rs.goose!.step = 'rolling';
  emit(run, { type: 'shuffle', zone: { zone: 'deck' } });
}

export const goose: PartyPattern<'goose'> = {
  name: 'goose',
  zones: ['deck'],
  owns: (rs) => !!rs.goose,
  moveHint: 'throw the dice',
  start(run) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.goose = { step: 'play', order, scarves: [...order], turn: order[0]!, turns: 1, pos: Object.fromEntries(order.map((s) => [s, 0])), stuck: [], resting: [], last: null };
    run.giveTurn(order[0]!);
  },
  allowed(_state, rs, seat) {
    const g = rs.goose!;
    return g.step === 'play' && g.turn === seat ? [{ type: 'spin' }] : [];
  },
  event(run, e) {
    const g = run.rs.goose!;
    if (e.kind === 'shuffled' && g.step === 'rolling') move(run, g.turn!, twoDice(e.cards.map((c) => c.id)));
    if (e.kind !== 'seatRemoved' || g.step === 'over' || !g.order.includes(e.seat)) return;
    const before = g.order.at(g.order.indexOf(e.seat) - 1)!;
    for (const k of ['order', 'stuck', 'resting'] as const) g[k] = g[k].filter((s) => s !== e.seat);
    if (g.order.length === 1) finish(run, g.order[0]!);
    else if (g.turn === e.seat) nextTurn(run, before);
  },
  intent(run, _seat, ri) {
    if (ri.type !== 'spin') return `you can't ${ri.type} in Goose`;
    throwDice(run);
    return null;
  },
  view: (rs) => ({ goose: rs.goose! }),
  deadline(rs, turnSeconds) {
    const g = rs.goose!;
    return turnSeconds && g.step === 'play' ? { key: `goose:${g.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Time ran out: the app throws for them. */
  timeout(run) {
    if (run.rs.goose!.step === 'play') throwDice(run);
  },
};
