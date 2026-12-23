import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- four (Four in a Row): drop a disc in a column; four in a line wins the round; first to `target` wins the game ----

export const FOUR_COLS = 7;
export const FOUR_ROWS = 6;
/** The four directions a line can run, as [row, column] steps. */
const LINES = [[0, 1], [1, 0], [1, 1], [1, -1]] as const;

type Four = NonNullable<RulesState['four']>;

/** The squares of the line of four or more through `at`, or null. */
export function fourLine(cells: readonly (SeatId | null)[], at: number): number[] | null {
  const who = cells[at];
  if (!who) return null;
  const run = (dr: number, dc: number) => {
    const out: number[] = [];
    let [r, c] = [Math.floor(at / FOUR_COLS) + dr, (at % FOUR_COLS) + dc];
    for (; r >= 0 && r < FOUR_ROWS && c >= 0 && c < FOUR_COLS && cells[r * FOUR_COLS + c] === who; r += dr, c += dc) out.push(r * FOUR_COLS + c);
    return out;
  };
  for (const [dr, dc] of LINES) {
    const line = [...run(-dr, -dc), at, ...run(dr, dc)];
    if (line.length >= 4) return line.sort((a, b) => a - b);
  }
  return null;
}

const other = (f: Four, seat: SeatId) => f.order.find((s) => s !== seat)!;

function giveTurn(run: Run, seat: SeatId) {
  const f = run.rs.four!;
  f.turn = seat;
  f.turns += 1;
  run.giveTurn(seat);
}

function finish(run: Run, winner: SeatId) {
  Object.assign(run.rs.four!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

/** The round is over: a win counts at once; the last one needed ends the game. */
function endRound(run: Run, winner: SeatId | null, line: number[] | null) {
  const f = run.rs.four!;
  Object.assign(f, { step: 'reveal', turn: null, line });
  run.log.push(winner ? `${winner} got four in a row` : 'the board is full: a draw');
  if (winner && (f.wins[winner] = (f.wins[winner] ?? 0) + 1) >= f.target) finish(run, winner);
}

/** A clean board; whoever didn't start the last round starts this one. */
function nextRound(run: Run) {
  const f = run.rs.four!;
  Object.assign(f, { step: 'play', cells: Array(FOUR_COLS * FOUR_ROWS).fill(null), line: null, last: null, starter: other(f, f.starter) });
  run.rs.round += 1;
  giveTurn(run, f.starter);
}

export const four: PartyPattern<'four'> = {
  name: 'four',
  zones: ['deck'],
  owns: (rs) => !!rs.four,
  moveHint: 'tap a column',
  start(run, p) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.four = { step: 'play', target: p.wins, order, turn: null, starter: order[0]!, turns: 0, cells: Array(FOUR_COLS * FOUR_ROWS).fill(null), last: null, line: null, wins: Object.fromEntries(order.map((s) => [s, 0])) };
    giveTurn(run, order[0]!);
  },
  allowed(_state, rs, seat) {
    const f = rs.four!;
    if (f.step === 'play') return f.turn === seat ? [{ type: 'drop' }] : [];
    return f.step === 'reveal' && f.order.includes(seat) ? [{ type: 'done' }] : [];
  },
  event(run, e) {
    const f = run.rs.four!;
    if (e.kind === 'seatRemoved' && f.step !== 'over' && f.order.includes(e.seat)) finish(run, other(f, e.seat));
  },
  intent(run, seat, ri) {
    const f = run.rs.four!;
    if (ri.type === 'done') {
      nextRound(run);
      return null;
    }
    if (ri.type !== 'drop') return `you can't ${ri.type} in Four in a Row`;
    let at = (FOUR_ROWS - 1) * FOUR_COLS + ri.col;
    while (at >= 0 && f.cells[at]) at -= FOUR_COLS;
    if (at < 0) return 'that column is full';
    f.cells[at] = seat;
    f.last = at;
    const line = fourLine(f.cells, at);
    if (line) endRound(run, seat, line);
    else if (f.cells.every(Boolean)) endRound(run, null, null);
    else giveTurn(run, other(f, seat));
    return null;
  },
  view: (rs) => ({ four: rs.four! }),
  deadline(rs, turnSeconds) {
    const f = rs.four!;
    return turnSeconds && f.step === 'play' ? { key: `four:${f.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout(run) {
    const f = run.rs.four!;
    if (f.step !== 'play' || !f.turn) return;
    run.log.push(`time ran out for ${f.turn}`);
    giveTurn(run, other(f, f.turn));
  },
};
