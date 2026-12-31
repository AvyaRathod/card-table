import type { SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- bagh (Bagh Chal): 4 tigers hunt 20 goats on 25 points; 5 eaten or every tiger trapped ends a game; then sides swap ----

export const BAGH_GOATS = 20;
export const BAGH_EATEN = 5;

type Bagh = NonNullable<RulesState['bagh']>;
type Cells = Bagh['cells'];
export type BaghSide = 'tigers' | 'goats';
/** `from` null = a goat put on the board; `ate` = the point of the goat jumped over. */
export type BaghMove = NonNullable<Bagh['last']>;

/** From each point, along each board line: the next point and the one behind it (-1 = off the board). Diagonals only where row + column is even. */
const LINES = Array.from({ length: 25 }, (_, at) => {
  const [r, c] = [Math.floor(at / 5), at % 5];
  const point = (dr: number, dc: number) => (r + dr >= 0 && r + dr < 5 && c + dc >= 0 && c + dc < 5 ? (r + dr) * 5 + c + dc : -1);
  return [-1, 0, 1].flatMap((dr) =>
    [-1, 0, 1].flatMap((dc) => ((dr || dc) && (!dr || !dc || (r + c) % 2 === 0) && point(dr, dc) >= 0 ? [[point(dr, dc), point(2 * dr, 2 * dc)] as const] : [])),
  );
});

function pieceMoves(cells: Cells, from: number): BaghMove[] {
  return LINES[from]!.flatMap(([next, behind]): BaghMove[] => {
    if (!cells[next]) return [{ from, to: next, ate: null }];
    return cells[from] === 'T' && cells[next] !== 'T' && behind >= 0 && !cells[behind] ? [{ from, to: behind, ate: next }] : [];
  });
}

/** Every move of the board's lines and jumps; `left` = goats still to come in. */
export function baghMoves(cells: Cells, side: BaghSide, left: number): BaghMove[] {
  if (side === 'goats' && left) return cells.flatMap((x, to) => (x ? [] : [{ from: null, to, ate: null }]));
  return cells.flatMap((x, from) => (x && (x === 'T') === (side === 'tigers') ? pieceMoves(cells, from) : []));
}

/** The points of the tigers that can neither step nor jump. */
export const baghTrapped = (cells: Cells): number[] => cells.flatMap((x, at) => (x === 'T' && !pieceMoves(cells, at).length ? [at] : []));

/** The board after a move. `G` and `H` are both goats: the two pictures take turns. */
export function baghAfter(cells: Cells, m: BaghMove, left: number): Cells {
  const next = [...cells];
  next[m.to] = m.from === null ? (left % 2 ? 'H' : 'G') : cells[m.from]!;
  if (m.from !== null) next[m.from] = null;
  if (m.ate !== null) next[m.ate] = null;
  return next;
}

const other = (side: BaghSide): BaghSide => (side === 'goats' ? 'tigers' : 'goats');
export const baghSide = (b: { tigers: SeatId }, seat: SeatId): BaghSide => (seat === b.tigers ? 'tigers' : 'goats');
const seatOf = (b: Bagh, side: BaghSide) => (side === 'tigers' ? b.tigers : b.order.find((s) => s !== b.tigers)!);
/** The board plus whose turn it is. */
const position = (cells: Cells, turn: BaghSide) => cells.map((x) => (x ? (x === 'T' ? 'T' : 'G') : '.')).join('') + turn[0];

/** The moves of the player whose turn it is: `ok`, and `banned` = only refused because they bring a position back. */
export function baghLegal(b: Bagh): { ok: BaghMove[]; banned: BaghMove[] } {
  if (!b.turn) return { ok: [], banned: [] };
  const side = baghSide(b, b.turn);
  const all = baghMoves(b.cells, side, b.left);
  const again = (m: BaghMove) => b.seen.includes(position(baghAfter(b.cells, m, b.left), other(side)));
  return { ok: all.filter((m) => !again(m)), banned: all.filter(again) };
}

const newBoard = (): Pick<Bagh, 'step' | 'cells' | 'left' | 'eaten' | 'last' | 'result' | 'seen'> => ({
  step: 'play',
  cells: Array.from({ length: 25 }, (_, at) => ([0, 4, 20, 24].includes(at) ? 'T' : null)),
  left: BAGH_GOATS,
  eaten: 0,
  last: null,
  result: null,
  seen: [],
});

function giveTurn(run: Run, seat: SeatId) {
  const b = run.rs.bagh!;
  Object.assign(b, { step: 'play', turn: seat, turns: b.turns + 1 });
  run.giveTurn(seat);
}

function finish(run: Run, winners: SeatId[]) {
  Object.assign(run.rs.bagh!, { step: 'over', turn: null });
  run.rs.winners = run.rs.gameWinners = winners;
  run.rs.phase = 'over';
  run.log.push(winners.length ? `game over: ${winners[0]} won` : 'game over: a draw');
  emit(run, { type: 'end' });
}

function endGame(run: Run, winner: BaghSide, why: NonNullable<Bagh['result']>['why']) {
  const b = run.rs.bagh!;
  Object.assign(b, { step: 'reveal', turn: null, result: { winner, why } });
  b.scores[b.tigers] = b.eaten;
  run.log.push(`the ${winner} won game ${b.game} (${why})`);
  if (b.game < b.games) return;
  if (b.games === 1) return finish(run, [seatOf(b, winner)]);
  const best = Math.max(...b.order.map((s) => b.scores[s]!));
  const top = b.order.filter((s) => b.scores[s] === best);
  finish(run, top.length === 1 ? top : []);
}

function play(run: Run, m: BaghMove) {
  const b = run.rs.bagh!;
  const next = other(baghSide(b, b.turn!));
  b.cells = baghAfter(b.cells, m, b.left);
  b.last = m;
  if (m.from === null) b.left -= 1;
  if (m.ate !== null) {
    b.eaten += 1;
    b.seen = []; // a goat fewer: no earlier position can come back
  }
  if (!b.left) b.seen.push(position(b.cells, next));
  if (b.eaten >= BAGH_EATEN) return endGame(run, 'tigers', 'eaten');
  if (next === 'tigers' && baghTrapped(b.cells).length === 4) return endGame(run, 'goats', 'trapped');
  const seat = seatOf(b, next);
  if (!baghLegal({ ...b, turn: seat }).ok.length) return endGame(run, other(next), 'stuck');
  giveTurn(run, seat);
}

export const bagh: PartyPattern<'bagh'> = {
  name: 'bagh',
  zones: ['deck'],
  owns: (rs) => !!rs.bagh,
  moveHint: 'tap a point on the board',
  start(run, p) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.bagh = { ...newBoard(), games: p.games, game: 1, order, tigers: order[1]!, turn: null, turns: 0, scores: {} };
    giveTurn(run, order[0]!);
  },
  allowed(_state, rs, seat) {
    const b = rs.bagh!;
    if (b.step === 'play') return b.turn === seat ? [{ type: 'bagh' }] : [];
    return b.step === 'reveal' && b.order.includes(seat) ? [{ type: 'done' }] : [];
  },
  event(run, e) {
    const b = run.rs.bagh!;
    if (e.kind === 'shuffled' && b.step === 'auto') {
      const { ok } = baghLegal(b);
      const ids = e.cards.map((c) => c.id);
      const last = Math.min(ok.length, ids.length) - 1;
      // The rank of card `last` among those up to it is uniform on 0…last.
      play(run, ok[ids.slice(0, last).filter((x) => x < ids[last]!).length]!);
    }
    if (e.kind === 'seatRemoved' && b.step !== 'over' && b.order.includes(e.seat)) finish(run, b.order.filter((s) => s !== e.seat));
  },
  intent(run, seat, ri) {
    const b = run.rs.bagh!;
    if (ri.type === 'done') {
      // Sides swap; the goats always start.
      Object.assign(b, newBoard(), { game: b.game + 1, tigers: b.order.find((s) => s !== b.tigers)! });
      run.rs.round += 1;
      giveTurn(run, seatOf(b, 'goats'));
      return null;
    }
    if (ri.type !== 'bagh') return `you can't ${ri.type} in Bagh Chal`;
    const { ok, banned } = baghLegal(b);
    const same = (m: BaghMove) => m.to === ri.to && m.from === ri.from;
    const m = ok.find(same);
    if (!m) return banned.some(same) ? 'that would bring back a position you have already seen' : baghSide(b, seat) === 'goats' && b.left && ri.from !== null ? 'no goat can move until all 20 are in' : 'that piece can’t go there';
    play(run, m);
    return null;
  },
  view(rs) {
    const { seen, ...b } = rs.bagh!;
    return { bagh: { ...b, banned: baghLegal(rs.bagh!).banned.map((m) => ({ from: m.from!, to: m.to })) } };
  },
  deadline(rs, turnSeconds) {
    const b = rs.bagh!;
    return turnSeconds && b.step === 'play' ? { key: `bagh:${b.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Time ran out: a random legal move. */
  timeout(run) {
    if (run.rs.bagh!.step !== 'play') return;
    run.rs.bagh!.step = 'auto';
    emit(run, { type: 'shuffle', zone: { zone: 'deck' } });
  },
};
