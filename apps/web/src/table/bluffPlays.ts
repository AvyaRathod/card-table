import { type CardId, type Rank, type RedactedEvent, type SeatId, type ViewCard, parseCardId } from '@cardtable/schema';
import type { Challenge } from './hints';
import { isVisible, rankName } from './model';

export const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rankOf = (id: CardId) => parseCardId(id).rank as Rank;

/** "7s", "Kings": the round's number, as people say it. */
export const ranksName = (r: Rank) => rankName(r, 2);

const SPOKEN: Partial<Record<Rank, string>> = { '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten' };
/** A claim as you would say it at the table: "3 fives", "1 King". Next to a count, "3 5s" can't be read. */
export const say = (n: number, r: Rank | null | undefined) =>
  !r ? `${n} ${n === 1 ? 'card' : 'cards'}` : `${n} ${many(r, n)}`;
export const many = (r: Rank, n = 2) => (SPOKEN[r] ? `${SPOKEN[r]}${n === 1 ? '' : r === '6' ? 'es' : 's'}` : rankName(r, n));

/** One play of this round, oldest first. */
export type Play = { seq: number; seat: SeatId; count: number };

/** The plays since the pile was last picked up or cleared: a claim adds one, and no open claim starts the round over. */
export function roundPlays(log: readonly RedactedEvent[]): Play[] {
  let out: Play[] = [];
  for (const e of log) {
    if (e.kind !== 'rules') continue;
    if (!e.view.claim) out = [];
    else if (e.action?.type === 'claim' && e.actor) out.push({ seq: e.seq, seat: e.actor, count: e.action.count });
  }
  return out;
}

/** What the log says was claimed this round. A log cut short by a reconnect gives at least the open claim. */
export const claimedSoFar = (plays: readonly Play[], open: { count: number } | null | undefined) => Math.max(plays.reduce((n, p) => n + p.count, 0), open?.count ?? 0);

/** Your cards of `rank`. */
export const holding = (cards: readonly ViewCard[], rank: Rank | null | undefined) => (rank ? cards.filter((c) => isVisible(c) && rankOf(c.id) === rank).length : 0);

/** The number most of the picked cards have (the first picked wins a tie): the safe default when leading. */
export function mostCommonRank(ids: readonly CardId[]): Rank | null {
  const n = new Map<Rank, number>();
  for (const id of ids) n.set(rankOf(id), (n.get(rankOf(id)) ?? 0) + 1);
  let best: Rank | null = null;
  for (const [r, k] of n) if (!best || k > n.get(best)!) best = r;
  return best;
}

/** Seats round the table for `k` others, in turn order: low on your left, over the top, down your right. x, y are 0–1 of the felt. */
export function bluffSpots(k: number): { x: number; y: number }[] {
  const L = 0.11;
  const layouts: Record<number, [number, number][]> = {
    1: [[0.5, 0]],
    2: [[0.2, 0.1], [0.8, 0.1]],
    3: [[L, 0.42], [0.5, 0], [1 - L, 0.42]],
    4: [[L, 0.52], [0.28, 0.03], [0.72, 0.03], [1 - L, 0.52]],
    5: [[L, 0.6], [0.16, 0.13], [0.5, 0], [0.84, 0.13], [1 - L, 0.6]],
    6: [[L, 0.74], [L, 0.34], [0.31, 0], [0.69, 0], [1 - L, 0.34], [1 - L, 0.74]],
    7: [[L, 0.78], [L, 0.42], [0.18, 0.06], [0.5, 0], [0.82, 0.06], [1 - L, 0.42], [1 - L, 0.78]],
  };
  return (layouts[k] ?? []).map(([x, y]) => ({ x, y }));
}

/** The next seat still in the game after `from`. */
export function nextIn(order: readonly SeatId[], from: SeatId | null | undefined, out: readonly SeatId[]): SeatId | null {
  const at = order.indexOf(from as SeatId);
  if (at < 0) return null;
  for (let i = 1; i < order.length; i++) {
    const s = order[(at + i) % order.length]!;
    if (!out.includes(s)) return s;
  }
  return null;
}

/** Stacks view of a big hand: one column per number, in card order. Positions are the hand's own. */
export function handStacks(cards: readonly ViewCard[]): { rank: Rank; positions: number[] }[] {
  return RANKS.flatMap((rank) => {
    const positions = cards.flatMap((c, i) => (isVisible(c) && rankOf(c.id) === rank ? [i] : []));
    return positions.length ? [{ rank, positions }] : [];
  });
}

/** Two or three things worth remembering, for the end. Only from a log that has the whole game: a cut one could name the wrong player. */
export function bluffMoments(log: readonly RedactedEvent[], whole: boolean, name: (s: SeatId) => string, challengeAt: (upTo: RedactedEvent[]) => Challenge | null): { icon: string; text: string }[] {
  if (!whole) return [];
  const calls = log.flatMap((e, i) => (e.kind === 'rules' && e.action?.type === 'challenge' ? [challengeAt(log.slice(0, i + 1) as RedactedEvent[])] : [])).filter((c): c is Challenge => !!c);
  if (!calls.length) return [{ icon: '😇', text: 'Nobody called a single bluff' }];
  const most = (xs: SeatId[]): [SeatId, number] | null => {
    const n = new Map<SeatId, number>();
    for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
    const sorted = [...n].sort((a, b) => b[1] - a[1]);
    return sorted[0] && sorted[0][1] > (sorted[1]?.[1] ?? 0) ? sorted[0] : null; // a tie names nobody
  };
  const out: { icon: string; text: string }[] = [];
  const big = calls.reduce((a, b) => (b.takerCount > a.takerCount ? b : a));
  if (big.takerCount > 3) out.push({ icon: '🃏', text: `Biggest pile: ${name(big.taker)} picked up ${big.takerCount} cards` });
  const eye = most(calls.filter((c) => c.lied).map((c) => c.caller));
  if (eye) out.push({ icon: '👀', text: `Sharpest eye: ${name(eye[0])} caught ${eye[1]} ${eye[1] === 1 ? 'bluff' : 'bluffs'}` });
  const liar = most(calls.filter((c) => c.lied).map((c) => c.claimer));
  if (liar) out.push({ icon: '🤥', text: `Caught most: ${name(liar[0])}, ${liar[1]} ${liar[1] === 1 ? 'time' : 'times'}` });
  return out;
}
