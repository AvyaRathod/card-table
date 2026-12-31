import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- mansion (The Mansion of Happiness): throw one die, race along 67 squares; virtues help, vices send you back ----

export const MANSION_END = 67;
/** Too big a throw at the end: back to the Seat of Expectation. */
const EXPECTATION = 60;
const DECK = 'deck';
export const MANSION_VIRTUES: readonly number[] = [2, 4, 13, 15, 18, 23, 31, 33, 38, 42, 45, 52, 54];
export const MANSION_VICES: readonly number[] = [7, 20, 25, 61];
/** Pictures that send you to another square. */
export const MANSION_SENDS: Readonly<Record<number, number>> = { 6: 10, 9: 12, 14: 6, 17: 11, 26: 18, 28: 22, 43: 36, 47: 40, 63: 55 };
/** Crimes: the cell you are locked in, and the turns you miss there. */
export const MANSION_CRIMES: Readonly<Record<number, { cell: number; miss: number }>> = { 34: { cell: 30, miss: 1 }, 57: { cell: 50, miss: 2 } };

type Mansion = NonNullable<RulesState['mansion']>;
type Move = NonNullable<Mansion['last']>['moves'][number];

/** A uniform 1–6 from a shuffled pile: the relative rank of its sixth card. */
export const dieOf = (ids: readonly string[]) => 1 + ids.slice(0, 5).filter((x) => x < ids[5]!).length;

/** Square 0 = outside the board: the game starts again, and so does the count of throws too big for the end. */
function put(m: Mansion, seat: SeatId, at: number) {
  m.pos[seat] = at;
  if (at === 0) m.over = m.over.filter((s) => s !== seat);
}

const prisoner = (m: Mansion, cell: number) => m.order.find((s) => m.pos[s] === cell && s in m.locked);

/** Where a throw takes `seat`: the pieces that move, in order. Squares you are sent to do nothing more. */
export function mansionMove(m: Mansion, seat: SeatId, die: number): Move[] {
  const from = m.pos[seat]!;
  const legs: Move['legs'] = [];
  const out: Move[] = [{ seat, from, legs }];
  const go = (to: number, why: Move['legs'][number]['why']) => {
    legs.push({ to, why });
    put(m, seat, to);
  };
  const at = from + die;
  if (at > MANSION_END) {
    if (m.over.includes(seat)) go(0, 'again');
    else {
      m.over.push(seat);
      go(EXPECTATION, 'over');
    }
  } else {
    go(at, 'throw');
    const crime = MANSION_CRIMES[at];
    if (crime) {
      const free = prisoner(m, crime.cell);
      go(crime.cell, 'crime');
      m.locked[seat] = crime.miss;
      if (free) {
        delete m.locked[free];
        put(m, free, 0);
        out.push({ seat: free, from: crime.cell, legs: [{ to: 0, why: 'freed' }] });
      }
      return out; // a cell takes a prisoner beside a visitor: nobody changes places
    }
    if (MANSION_VIRTUES.includes(at)) go(at + 6, 'virtue');
    else if (MANSION_VICES.includes(at)) go(from, 'vice');
    else if (MANSION_SENDS[at]) go(MANSION_SENDS[at], 'sent');
    else if (prisoner(m, at)) go(from, 'guarded');
  }
  const end = m.pos[seat]!;
  if (end === 0 || end === from || end === MANSION_END) return out;
  for (const s of m.order)
    if (s !== seat && m.pos[s] === end) {
      put(m, s, from);
      out.push({ seat: s, from: end, legs: [{ to: from, why: 'swap' }] });
    }
  return out;
}

function finish(run: Run, winner: SeatId) {
  Object.assign(run.rs.mansion!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function giveTurn(run: Run, seat: SeatId) {
  const m = run.rs.mansion!;
  Object.assign(m, { step: 'play', turn: seat, turns: m.turns + 1 });
  run.giveTurn(seat);
}

/** The next player from place `i` on. Prisoners miss their turns; the one after that, they start the game again. */
function nextTurn(run: Run, i: number) {
  const m = run.rs.mansion!;
  for (; ; i++) {
    const seat = m.order[i % m.order.length]!;
    const left = m.locked[seat];
    if (left) {
      m.locked[seat] = left - 1;
      continue;
    }
    if (left === 0) {
      delete m.locked[seat];
      m.last?.moves.push({ seat, from: m.pos[seat]!, legs: [{ to: 0, why: 'served' }] });
      put(m, seat, 0);
    }
    return giveTurn(run, seat);
  }
}

function roll(run: Run) {
  run.rs.mansion!.step = 'rolling';
  emit(run, { type: 'shuffle', zone: { zone: DECK } });
}

export const mansion: PartyPattern<'mansion'> = {
  name: 'mansion',
  zones: [DECK],
  owns: (rs) => !!rs.mansion,
  moveHint: 'throw the die',
  start(run) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.mansion = { step: 'play', order, seated: [...order], turn: null, turns: 0, pos: Object.fromEntries(order.map((s) => [s, 0])), locked: {}, over: [], last: null };
    giveTurn(run, order[0]!);
  },
  allowed(_state, rs, seat) {
    const m = rs.mansion!;
    return m.step === 'play' && m.turn === seat ? [{ type: 'spin' }] : [];
  },
  event(run, e) {
    const m = run.rs.mansion!;
    if (e.kind === 'shuffled' && e.zone.zone === DECK && m.step === 'rolling' && m.turn) {
      const seat = m.turn;
      const die = dieOf(e.cards.map((c) => c.id));
      m.last = { n: (m.last?.n ?? 0) + 1, dice: [die], moves: mansionMove(m, seat, die) };
      run.log.push(`${seat} threw ${die}: square ${m.pos[seat]}`);
      if (m.pos[seat] === MANSION_END) finish(run, seat);
      else nextTurn(run, m.order.indexOf(seat) + 1);
    }
    if (e.kind === 'seatRemoved' && m.step !== 'over' && m.order.includes(e.seat)) {
      const i = m.order.indexOf(e.seat);
      m.order = m.order.filter((s) => s !== e.seat);
      m.over = m.over.filter((s) => s !== e.seat);
      delete m.pos[e.seat];
      delete m.locked[e.seat];
      if (m.last) m.last.moves = m.last.moves.filter((x) => x.seat !== e.seat);
      if (m.order.length === 1) finish(run, m.order[0]!);
      else if (m.turn === e.seat) nextTurn(run, i);
    }
  },
  intent(run, _seat, ri) {
    if (ri.type !== 'spin') return `you can't ${ri.type} in The Mansion of Happiness`;
    roll(run);
    return null;
  },
  view: (rs) => ({ mansion: rs.mansion! }),
  deadline(rs, turnSeconds) {
    const m = rs.mansion!;
    return turnSeconds && m.step === 'play' ? { key: `mansion:${m.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Nothing to decide: the app throws for them. */
  timeout(run) {
    if (run.rs.mansion!.step === 'play') roll(run);
  },
};
