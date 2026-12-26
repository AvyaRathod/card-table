import type { RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- same (Same Same): everyone looks for the one symbol their card shares with the centre card; first to tap it takes the card ----

/** A wrong tap: that player's taps are refused for this long. */
export const SAME_LOCK_MS = 2000;
/** Nobody saw the match for this long: the centre card goes out. */
export const SAME_SECONDS = 30;

const DECK = 'deck';
/**
 * The projective plane of order 7. Its 57 points are the lines through the origin of a 3-D space over the numbers
 * modulo 7, each written with its first non-zero coordinate as 1. Point p lies on line l when p · l = 0, so points and
 * lines have the same coordinates: every line holds 8 points, and any two lines meet in exactly one. Lines are the
 * cards, points the symbols.
 */
const Z7 = [0, 1, 2, 3, 4, 5, 6];
const POINTS = [...Z7.flatMap((y) => Z7.map((z) => [1, y, z] as const)), ...Z7.map((z) => [0, 1, z] as const), [0, 0, 1] as const];
const CARDS = POINTS.map((l) => POINTS.flatMap((p, i) => ((l[0] * p[0] + l[1] * p[1] + l[2] * p[2]) % 7 ? [] : [i])));

/** The 8 symbols (0–56) on card `card` (0–56). */
export const sameSymbols = (card: number): readonly number[] => CARDS[card]!;
/** The one symbol two different cards share. */
export const sameMatch = (a: number, b: number): number => CARDS[a]!.find((s) => CARDS[b]!.includes(s))!;

type Same = NonNullable<RulesState['same']>;

function finish(run: Run) {
  const g = run.rs.same!;
  const best = Math.max(...g.order.map((s) => g.won[s]!));
  Object.assign(g, { step: 'over', centre: null, pile: [] });
  run.rs.winners = run.rs.gameWinners = g.order.length === 1 ? [...g.order] : g.order.filter((s) => g.won[s] === best);
  run.rs.phase = 'over';
  run.log.push(`game over: ${run.rs.winners.join(', ')} won with ${best} cards`);
  emit(run, { type: 'end' });
}

/** The centre card goes (to `seat`, or out) and the next one comes up; after the last one the game ends. */
function next(run: Run, last: NonNullable<Same['last']>) {
  const g = run.rs.same!;
  g.last = last;
  g.centre = g.pile.shift() ?? null;
  g.n += 1;
  if (g.centre === null) finish(run);
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.same!;
  if (ri.type !== 'same') return `you can't ${ri.type} in Same Same`;
  if (ri.card !== g.centre) return null; // too late: someone else took it, or it went out. No harm done.
  if (run.now < (g.until[seat] ?? 0)) return null; // still waiting after a wrong tap
  const match = sameMatch(g.centre, g.tops[seat]!);
  if (ri.symbol !== match) {
    if (![g.centre, g.tops[seat]!].some((c) => sameSymbols(c).includes(ri.symbol))) return 'tap a picture on one of the two cards';
    g.until[seat] = run.now + SAME_LOCK_MS;
    g.misses[seat]! += 1;
    return null;
  }
  g.tops[seat] = g.centre;
  g.won[seat]! += 1;
  next(run, { seat, card: g.centre, symbol: match });
  return null;
}

export const same: PartyPattern<'same'> = {
  name: 'same',
  zones: [DECK],
  owns: (rs) => !!rs.same,
  moveHint: 'tap the picture that is on both cards',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.same = { step: 'play', order: turnOrder(run.state), n: 0, centre: null, tops: {}, won: {}, misses: {}, last: null, pile: [], until: {}, cards: p.cards };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  },
  allowed(_state, rs, seat) {
    const g = rs.same!;
    return g.centre !== null && g.order.includes(seat) ? [{ type: 'same' }] : [];
  },
  event(run, e) {
    const g = run.rs.same!;
    if (e.kind === 'shuffled' && e.zone.zone === DECK && !g.n) {
      const cards = e.cards.map((c) => Number(/^S(\d+)#/.exec(c.id)![1]));
      for (const s of g.order) Object.assign(g, { tops: { ...g.tops, [s]: cards.shift()! }, won: { ...g.won, [s]: 1 }, misses: { ...g.misses, [s]: 0 } });
      g.pile = cards.slice(0, g.cards);
      g.centre = g.pile.shift()!;
      g.n = 1;
    }
    if (e.kind === 'seatRemoved' && g.step === 'play' && g.order.includes(e.seat)) {
      g.order = g.order.filter((s) => s !== e.seat);
      for (const by of [g.tops, g.won, g.misses, g.until]) delete by[e.seat];
      if (g.last?.seat === e.seat) g.last = null;
      if (g.order.length < 2) finish(run);
    }
  },
  intent,
  view(rs) {
    const { pile, until: _until, cards: _cards, ...pub } = rs.same!;
    return { same: { ...pub, left: pile.length } };
  },
  deadline: (rs) => (rs.same!.centre === null ? NO_CLOCK : { key: `same:${rs.same!.n}`, seconds: SAME_SECONDS }),
  timeout(run) {
    const g = run.rs.same!;
    if (g.centre !== null) next(run, { seat: null, card: g.centre, symbol: null });
  },
};
