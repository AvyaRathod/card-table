import type { Card } from '@cardtable/schema';
import { RANKS } from './cards';

export interface MeldOpts {
  groups: 'set' | 'run' | 'setOrRun';
  /** Minimum cards per group. */
  size: number;
  ace: 'high' | 'low' | 'both';
  minRuns?: number;
  minPureRuns?: number;
  isWild: (c: Card) => boolean;
  value: (c: Card) => number;
}

/** Run slots a rank can fill: A=1 (low) and/or 14 (high), 2..K = 2..13. */
const slots = (rank: Card['rank'], ace: MeldOpts['ace']): number[] => {
  const i = RANKS.indexOf(rank) + 1;
  if (rank !== 'A') return [i];
  return ace === 'low' ? [1] : ace === 'high' ? [14] : [1, 14];
};

/**
 * Least deadwood (value of cards in no group) over every split of `cards` into sets/runs, meeting minRuns/minPureRuns;
 * Infinity if those minimums can't be met. Wild cards fill any slot; leftover wilds score 0.
 * shortcut: a printed-rank wild sitting in its own natural slot still makes the run impure, upgrade if a group's Rummy needs that nuance.
 */
export function minDeadwood(cards: Card[], o: MeldOpts): number {
  const nat = cards.filter((c) => !o.isWild(c));
  const wilds0 = cards.length - nat.length;
  const sets = o.groups !== 'run';
  const runs = o.groups !== 'set';
  const memo = new Map<string, number>();

  const search = (rest: Card[], wilds: number, nRuns: number, nPure: number): number => {
    if (!rest.length) return nRuns >= (o.minRuns ?? 0) && nPure >= (o.minPureRuns ?? 0) ? 0 : Infinity;
    const key = `${rest.map((c) => c.id).join(',')}|${wilds}|${Math.min(nRuns, 9)}|${Math.min(nPure, 9)}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const [c, ...others] = rest as [Card, ...Card[]];
    let best = o.value(c) + search(others, wilds, nRuns, nPure);
    const take = (used: Card[], w: number, isRun: boolean) => {
      if (w > wilds) return;
      const left = others.filter((x) => !used.includes(x));
      best = Math.min(best, search(left, wilds - w, nRuns + (isRun ? 1 : 0), nPure + (isRun && w === 0 ? 1 : 0)));
    };
    if (sets) {
      // One card per other suit, any subset; wilds top the set up to `size`.
      const bySuit = new Map<string, Card>();
      for (const x of others) if (x.rank === c.rank && x.suit !== c.suit && x.suit && !bySuit.has(x.suit)) bySuit.set(x.suit, x);
      const pool = [...bySuit.values()];
      for (let mask = 0; mask < 1 << pool.length; mask++) {
        const used = pool.filter((_, i) => mask & (1 << i));
        take(used, Math.max(0, o.size - 1 - used.length), false);
      }
    }
    if (runs && c.suit)
      for (const p of slots(c.rank, o.ace)) {
        const lo0 = p === 14 ? 2 : 1;
        const hi0 = p === 1 ? 13 : o.ace === 'low' ? 13 : 14;
        for (let lo = Math.max(lo0, p - 13); lo <= p; lo++)
          for (let hi = Math.max(p, lo + o.size - 1); hi <= hi0; hi++) {
            const used: Card[] = [];
            let w = 0;
            for (let s = lo; s <= hi; s++) {
              if (s === p) continue;
              const x = others.find((y) => y.suit === c.suit && !used.includes(y) && slots(y.rank, o.ace).includes(s));
              if (x) used.push(x);
              else w++;
            }
            take(used, w, true);
          }
      }
    memo.set(key, best);
    return best;
  };
  return search(nat, wilds0, 0, 0);
}

/** Teen Patti hand score, compared lexicographically: trail > pure sequence > sequence > colour > pair > high card. */
export function teenPattiScore(cards: Card[]): number[] {
  const v = cards.map((c) => (c.rank === 'A' ? 14 : RANKS.indexOf(c.rank) + 1)).sort((a, b) => b - a);
  const flush = cards.length === 3 && cards.every((c) => c.suit && c.suit === cards[0]!.suit);
  const [a = 0, b = 0, c = 0] = v;
  const seq = cards.length === 3 && ((a - b === 1 && b - c === 1) || (a === 14 && b === 3 && c === 2));
  // A-K-Q tops, then A-2-3, then K-Q-J downwards.
  const seqKey = a === 14 && b === 13 ? 15 : a === 14 && b === 3 ? 14 : a;
  if (cards.length === 3 && a === c) return [6, a];
  if (seq) return [flush ? 5 : 4, seqKey];
  if (flush) return [3, ...v];
  if (a === b || b === c) return [2, b, a === b ? c : a];
  return [1, ...v];
}

export const compareScores = (x: number[], y: number[]) => {
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
