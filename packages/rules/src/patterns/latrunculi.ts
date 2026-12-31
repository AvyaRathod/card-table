import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- latrunculi: place 20 soldiers each, then march; trap an enemy between two, take him away on your next turn; one soldier left loses ----

export const LAT_SIZE = 8;
export const LAT_SOLDIERS = 20;
/** Moves in a row without a capture after which the game stops: two small armies could dodge each other for ever. */
export const LAT_QUIET = 100;
const SQUARES = LAT_SIZE ** 2;

type Lat = NonNullable<RulesState['latrunculi']>;
export type LatBoard = Pick<Lat, 'cells' | 'captives'>;

/** The square one step from `at`, or null off the board. */
const step = (at: number, [dr, dc]: readonly [number, number]) => {
  const [r, c] = [Math.floor(at / LAT_SIZE) + dr, (at % LAT_SIZE) + dc];
  return r >= 0 && r < LAT_SIZE && c >= 0 && c < LAT_SIZE ? r * LAT_SIZE + c : null;
};
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
/** The two squares that trap whoever stands on a square: either side of it, and in a corner its two neighbours. */
export const LAT_PAIRS: readonly (readonly [number, number])[][] = Array.from({ length: SQUARES }, (_, at) => {
  const [up, down, left, right] = DIRS.map((d) => step(at, d));
  const near = [up, down, left, right].filter((x): x is number => x != null);
  if (near.length === 2) return [[near[0]!, near[1]!]];
  return [[up, down], [left, right]].filter((p): p is [number, number] => p.every((x) => x != null));
});

const holds = ({ cells, captives }: LatBoard, pair: readonly number[], by: SeatId) => pair.every((i) => cells[i] === by && !captives.includes(i));

/** Where the soldier on `at` may go: one square, or over one free friend to the empty square behind him. */
export function latMoves({ cells, captives }: LatBoard, at: number, simple: boolean): number[] {
  const who = cells[at];
  if (!who || captives.includes(at)) return [];
  return DIRS.flatMap((d) => {
    const next = step(at, d);
    if (next === null) return [];
    if (!cells[next]) return [next];
    const over = !simple && cells[next] === who && !captives.includes(next) ? step(next, d) : null;
    return over !== null && !cells[over] ? [over] : [];
  });
}

/** The board after a move: whom it trapped (`simple`: they are gone already) and who got free. */
export function latStep(b: LatBoard, from: number, to: number, simple: boolean): { cells: Lat['cells']; captives: number[]; trapped: number[]; freed: number[] } {
  const who = b.cells[from]!;
  const cells = [...b.cells];
  cells[to] = who;
  cells[from] = null;
  const trapped = DIRS.flatMap((d) => {
    const n = step(to, d);
    const enemy = n !== null && cells[n] && cells[n] !== who && !b.captives.includes(n);
    return enemy && LAT_PAIRS[n]!.some((p) => p.includes(to) && holds({ cells, captives: b.captives }, p, who)) ? [n] : [];
  });
  if (simple) {
    for (const i of trapped) cells[i] = null;
    return { cells, captives: [], trapped, freed: [] };
  }
  let captives = [...b.captives, ...trapped];
  const freed: number[] = [];
  // The mover's friends first: a trapped guard guards nobody. Then the enemies this soldier walked away from.
  for (const mine of [true, false]) {
    const loose = captives.filter((i) => {
      const owner = cells[i]!;
      return (owner === who) === mine && !LAT_PAIRS[i]!.some((p) => p.every((x) => cells[x] && cells[x] !== owner && !captives.includes(x)));
    });
    freed.push(...loose);
    captives = captives.filter((i) => !loose.includes(i));
  }
  return { cells, captives, trapped, freed };
}

/** There and back twice running: the same trip a third time is refused. */
export const latAgain = (trail: readonly (readonly [number, number])[], from: number, to: number) =>
  trail.length === 4 && trail.every(([a, b], i) => (i % 2 ? a === to && b === from : a === from && b === to));

/** Every legal move of `seat`, as [from, to]. */
export const latAll = (l: Pick<Lat, 'cells' | 'captives' | 'simple' | 'trail'>, seat: SeatId): [number, number][] =>
  l.cells.flatMap((who, at) => (who === seat ? latMoves(l, at, l.simple).filter((to) => !latAgain(l.trail[seat] ?? [], at, to)).map((to): [number, number] => [at, to]) : []));

export const latLeft = (cells: Lat['cells'], seat: SeatId) => cells.filter((s) => s === seat).length;
/** Enemies `seat` holds. */
export const latHeld = ({ cells, captives }: LatBoard, seat: SeatId) => captives.filter((i) => cells[i] !== seat);

const other = (l: Lat, seat: SeatId) => l.order.find((s) => s !== seat)!;

function finish(run: Run, winners: SeatId[], why: NonNullable<Lat['why']>) {
  Object.assign(run.rs.latrunculi!, { step: 'over', turn: null, why });
  run.rs.winners = run.rs.gameWinners = winners;
  run.rs.phase = 'over';
  run.log.push(`game over (${why}): ${winners.join(', ')} won`);
  emit(run, { type: 'end' });
}

/** Nobody can go on: whoever took more wins; the same number shares it. */
function count(run: Run, why: 'stuck' | 'quiet') {
  const { order, taken } = run.rs.latrunculi!;
  const most = Math.max(...order.map((s) => taken[s]!));
  finish(run, order.filter((s) => taken[s] === most), why);
}

/** Down to one soldier: the enemy wins. */
function beaten(run: Run, seat: SeatId) {
  const l = run.rs.latrunculi!;
  if (latLeft(l.cells, seat) > 1) return false;
  finish(run, [other(l, seat)], 'last');
  return true;
}

function takeAway(l: Lat, by: SeatId, at: number) {
  l.last!.gone.push({ at, seat: l.cells[at]! });
  l.cells[at] = null;
  l.captives = l.captives.filter((i) => i !== at);
  l.taken[by]! += 1;
  l.quiet = 0;
}

/** Ready to move: or stuck, which ends the game. */
function march(run: Run) {
  const l = run.rs.latrunculi!;
  l.step = 'play';
  if (!latAll(l, l.turn!).length) count(run, 'stuck');
}

function startTurn(run: Run, seat: SeatId) {
  const l = run.rs.latrunculi!;
  Object.assign(l, { turn: seat, turns: l.turns + 1 });
  const held = latHeld(l, seat);
  if (held.length > 1) return void (l.step = 'take');
  if (held.length) {
    takeAway(l, seat, held[0]!);
    if (beaten(run, other(l, seat))) return;
  }
  if (l.quiet >= LAT_QUIET) return count(run, 'quiet');
  march(run);
}

const seen = (l: Lat, seat: SeatId, kind: NonNullable<Lat['last']>['kind'], at: { from?: number; to?: number } = {}) => {
  l.last = { n: (l.last?.n ?? 0) + 1, kind, seat, from: at.from ?? null, to: at.to ?? null, trapped: [], freed: [], gone: [] };
};

function place(run: Run, at: number) {
  const l = run.rs.latrunculi!;
  const seat = l.turn!;
  l.cells[at] = seat;
  l.hand[seat]! -= 1;
  seen(l, seat, 'place', { to: at });
  if (l.order.some((s) => l.hand[s])) Object.assign(l, { turn: other(l, seat), turns: l.turns + 1 });
  else startTurn(run, l.order[0]!);
}

function take(run: Run, at: number) {
  const l = run.rs.latrunculi!;
  seen(l, l.turn!, 'take');
  takeAway(l, l.turn!, at);
  l.turns += 1;
  if (!beaten(run, other(l, l.turn!))) march(run);
}

function move(run: Run, from: number, to: number) {
  const l = run.rs.latrunculi!;
  const seat = l.turn!;
  const enemy = other(l, seat);
  seen(l, seat, 'move', { from, to });
  const after = latStep(l, from, to, l.simple);
  l.quiet = after.trapped.length ? 0 : l.quiet + 1;
  Object.assign(l.last!, { trapped: after.trapped, freed: after.freed });
  if (l.simple) {
    l.last!.gone = after.trapped.map((at) => ({ at, seat: enemy }));
    l.taken[seat]! += after.trapped.length;
  }
  Object.assign(l, { cells: after.cells, captives: after.captives });
  l.trail[seat] = [...l.trail[seat]!, [from, to] as [number, number]].slice(-4);
  run.log.push(`${seat} moved ${from} to ${to}${after.trapped.length ? `, trapping ${after.trapped.join(', ')}` : ''}`);
  if (!beaten(run, enemy)) startTurn(run, enemy);
}

/** Dice for the app's own moves: a shuffle, whose cards' relative ranks are the random numbers (as in spin). */
function shuffle(run: Run) {
  run.rs.latrunculi!.wait = true;
  emit(run, { type: 'shuffle', zone: { zone: 'deck' } });
}

/** The shuffle is in: place for whoever asked (or ran out of time), or make their move. */
function random(run: Run, ids: readonly string[]) {
  const l = run.rs.latrunculi!;
  l.wait = false;
  /** Uniform on 0..n-1, and independent for each n. */
  const pick = <T>(xs: readonly T[]): T => xs[ids.slice(0, xs.length - 1).filter((x) => x < ids[xs.length - 1]!).length]!;
  if (l.step === 'place') {
    do place(run, pick(l.cells.flatMap((s, i) => (s ? [] : [i]))));
    while ((l.step as Lat['step']) === 'place' && l.fill.includes(l.turn!));
    return;
  }
  if (l.step === 'take') take(run, pick(latHeld(l, l.turn!)));
  if ((l.step as Lat['step']) === 'play') move(run, ...pick(latAll(l, l.turn!)));
}

/** After any change: the turn is announced once, however many soldiers the app placed. */
function pass(run: Run) {
  const l = run.rs.latrunculi!;
  if (l.step === 'over') return;
  if (l.turn !== run.state.turn) run.giveTurn(l.turn!);
  if (l.step === 'place' && l.fill.includes(l.turn!)) shuffle(run);
}

export const latrunculi: PartyPattern<'latrunculi'> = {
  name: 'latrunculi',
  zones: ['deck'],
  owns: (rs) => !!rs.latrunculi,
  moveHint: 'tap the board',
  start(run, p) {
    const order = turnOrder(run.state);
    const each = <T>(v: () => T) => Object.fromEntries(order.map((s) => [s, v()]));
    run.rs.phase = 'play';
    run.rs.latrunculi = { step: 'place', simple: p.simple, order, turn: order[0]!, turns: 1, cells: Array(SQUARES).fill(null), captives: [], hand: each(() => LAT_SOLDIERS), taken: each(() => 0), fill: [], wait: false, trail: each(() => []), quiet: 0, last: null, why: null };
    run.giveTurn(order[0]!);
  },
  allowed(_state, rs, seat) {
    const l = rs.latrunculi!;
    const filling = l.step === 'place' && !l.fill.includes(seat) && l.order.includes(seat) && l.hand[seat]! > 0;
    return !l.wait && ((l.step !== 'over' && l.turn === seat) || filling) ? [{ type: 'latrunculi' }] : [];
  },
  event(run, e) {
    const l = run.rs.latrunculi!;
    if (e.kind === 'seatRemoved' && l.step !== 'over' && l.order.includes(e.seat)) return finish(run, [other(l, e.seat)], 'left');
    if (e.kind === 'shuffled' && l.wait && l.step !== 'over') {
      random(run, e.cards.map((c) => c.id));
      pass(run);
    }
  },
  intent(run, seat, ri) {
    const l = run.rs.latrunculi!;
    if (ri.type !== 'latrunculi') return `you can't ${ri.type} in Latrunculi`;
    const { act, at = -1, to = -1 } = ri;
    if (act === 'fill') {
      if (l.step !== 'place' || l.fill.includes(seat)) return 'there is nothing left to place';
      l.fill.push(seat);
      pass(run);
      return null;
    }
    if (l.turn !== seat) return 'it is not your turn';
    if (act !== { place: 'place', take: 'take', play: 'move', over: '' }[l.step]) return l.step === 'take' ? 'take a prisoner away first' : `you can't ${act} now`;
    if (act === 'place') {
      if (at < 0 || l.cells[at]) return 'that square is taken';
      place(run, at);
    } else if (act === 'take') {
      if (!latHeld(l, seat).includes(at)) return 'pick one of your prisoners';
      take(run, at);
    } else {
      if (l.cells[at] !== seat || !latMoves(l, at, l.simple).includes(to)) return 'he can’t go there';
      if (latAgain(l.trail[seat]!, at, to)) return 'not there and back again: move someone else';
      move(run, at, to);
    }
    pass(run);
    return null;
  },
  view: (rs) => ({ latrunculi: rs.latrunculi! }),
  deadline(rs, turnSeconds) {
    const l = rs.latrunculi!;
    return turnSeconds && l.step !== 'over' && !l.wait ? { key: `latrunculi:${l.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Time ran out: the app plays something legal for them. */
  timeout(run) {
    const l = run.rs.latrunculi!;
    if (l.step !== 'over' && !l.wait) shuffle(run);
  },
};
