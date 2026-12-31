import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- reversi: catch a line of the other player's discs between two of yours and they all turn over; most discs at the end wins ----

export const REVERSI_SIZE = 8;
/** The four middle squares, from the top left. */
export const REVERSI_MIDDLE: readonly number[] = [27, 28, 35, 36];
/** The old London way: discs each player owns. */
export const REVERSI_DISCS = 32;
const WAYS = [-1, 0, 1].flatMap((dr) => [-1, 0, 1].map((dc) => [dr, dc] as const)).filter(([dr, dc]) => dr || dc);

type Reversi = NonNullable<RulesState['reversi']>;

/** The discs `who` turns over by playing at `at`, each line outward from it: none = they can't play there. */
export function reversiCatch(cells: readonly (SeatId | null)[], who: SeatId, at: number): number[] {
  if (cells[at]) return [];
  const caught: number[] = [];
  const row = Math.floor(at / REVERSI_SIZE);
  const col = at % REVERSI_SIZE;
  for (const [dr, dc] of WAYS) {
    const from = caught.length;
    for (let r = row + dr, c = col + dc; ; r += dr, c += dc) {
      const i = r * REVERSI_SIZE + c;
      const disc = r >= 0 && r < REVERSI_SIZE && c >= 0 && c < REVERSI_SIZE ? cells[i] : null;
      if (disc === who) break;
      if (!disc) {
        caught.length = from; // nobody of ours at the end: this line is not caught
        break;
      }
      caught.push(i);
    }
  }
  return caught;
}

/** Every square `who` may play now. */
export function reversiMoves(r: Pick<Reversi, 'step' | 'cells' | 'left'>, who: SeatId): number[] {
  if (r.step === 'start') return REVERSI_MIDDLE.filter((i) => !r.cells[i]);
  if (r.left?.[who] === 0) return [];
  return r.cells.flatMap((_, i) => (reversiCatch(r.cells, who, i).length ? [i] : []));
}

const other = (r: Reversi, seat: SeatId) => r.order.find((s) => s !== seat)!;

function giveTurn(run: Run, seat: SeatId) {
  const r = run.rs.reversi!;
  r.turn = seat;
  r.turns += 1;
  run.giveTurn(seat);
}

function finish(run: Run, winners: SeatId[]) {
  Object.assign(run.rs.reversi!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = winners;
  run.rs.phase = 'over';
  run.log.push(`game over: ${winners.join(' and ')} won`);
  emit(run, { type: 'end' });
}

function play(run: Run, seat: SeatId, at: number) {
  const r = run.rs.reversi!;
  const turned = r.step === 'start' ? [] : reversiCatch(r.cells, seat, at);
  for (const i of [at, ...turned]) r.cells[i] = seat;
  if (r.left) r.left[seat] = r.left[seat]! - 1;
  r.last = { n: (r.last?.n ?? 0) + 1, seat, at, turned };
  if (r.step === 'start' && REVERSI_MIDDLE.every((i) => r.cells[i])) r.step = 'play';
  r.passed = null;
  const next = other(r, seat);
  if (reversiMoves(r, next).length) return giveTurn(run, next);
  if (reversiMoves(r, seat).length) {
    r.passed = next;
    run.log.push(`${next} can't catch anything and passes`);
    return giveTurn(run, seat);
  }
  const discs = (s: SeatId) => r.cells.filter((c) => c === s).length;
  const most = Math.max(...r.order.map(discs));
  finish(run, r.order.filter((s) => discs(s) === most));
}

export const reversi: PartyPattern<'reversi'> = {
  name: 'reversi',
  zones: ['deck'],
  owns: (rs) => !!rs.reversi,
  moveHint: 'tap a marked square',
  start(run, p) {
    const order = turnOrder(run.state);
    const [black, white] = order as [SeatId, SeatId];
    const cells: Reversi['cells'] = Array(REVERSI_SIZE ** 2).fill(null);
    if (!p.old) REVERSI_MIDDLE.forEach((at, i) => (cells[at] = i === 0 || i === 3 ? white : black));
    run.rs.phase = 'play';
    run.rs.reversi = { step: p.old ? 'start' : 'play', order, turn: null, turns: 0, cells, left: p.old ? { [black]: REVERSI_DISCS, [white]: REVERSI_DISCS } : null, last: null, passed: null, late: false };
    giveTurn(run, black);
  },
  allowed(_state, rs, seat) {
    const r = rs.reversi!;
    return r.step !== 'over' && !r.late && r.turn === seat ? [{ type: 'disc' }] : [];
  },
  event(run, e) {
    const r = run.rs.reversi!;
    if (e.kind === 'seatRemoved' && r.step !== 'over' && r.order.includes(e.seat)) return finish(run, [other(r, e.seat)]);
    if (e.kind !== 'shuffled' || !r.late || !r.turn) return;
    r.late = false;
    const open = reversiMoves(r, r.turn);
    // The last card's rank among the first `open.length` of a shuffled pile is uniform. (Never near 52 squares are open.)
    const pile = e.cards.slice(0, open.length).map((c) => c.id);
    play(run, r.turn, open[pile.filter((id) => id < pile.at(-1)!).length]!);
  },
  intent(run, seat, ri) {
    const r = run.rs.reversi!;
    if (ri.type !== 'disc') return `you can't ${ri.type} in Reversi`;
    if (r.cells[ri.at]) return 'that square is taken';
    if (!reversiMoves(r, seat).includes(ri.at)) return r.step === 'start' ? 'start on one of the four middle squares' : 'that square catches nothing';
    play(run, seat, ri.at);
    return null;
  },
  view: (rs) => ({ reversi: rs.reversi! }),
  deadline(rs, turnSeconds) {
    const r = rs.reversi!;
    return turnSeconds && r.step !== 'over' && !r.late ? { key: `reversi:${r.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Time ran out: a random square they may play. The shuffle is the luck; `event` plays it when it lands. */
  timeout(run) {
    const r = run.rs.reversi!;
    if (r.step === 'over' || r.late) return;
    r.late = true;
    emit(run, { type: 'shuffle', zone: { zone: 'deck' } });
  },
};
