import { type Card, type CardFilter, type CardId, type GameDef, type GameState, type Rank, type RuleRank, type Suit, parseCardId } from '@cardtable/schema';

export const RANKS: readonly Card['rank'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export const face = (id: CardId): Card => parseCardId(id);
export const list = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
export const ruleRank = (r: RuleRank): Card['rank'] => (r === 'JOKER' ? 'JK' : r);
export const colourOf = (s: Suit | null) => (s === 'H' || s === 'D' ? 'red' : s ? 'black' : null);

export function matchesFilter(c: Card, f: CardFilter): boolean {
  if (f.rank !== undefined && !list(f.rank).map(ruleRank).includes(c.rank)) return false;
  if (f.suit !== undefined && (c.suit === null || !list(f.suit).includes(c.suit))) return false;
  if (f.colour !== undefined && colourOf(c.suit) !== f.colour) return false;
  return true;
}

/** Card strength by `cardOrder` (higher beats lower; consecutive values are one step apart). -1 = unranked (jokers). */
export function strength(def: GameDef, rank: Card['rank']): number {
  const ranks = def.cardOrder?.ranks;
  if (ranks) {
    const i = ranks.map(ruleRank).indexOf(rank);
    return i < 0 ? -1 : ranks.length - i;
  }
  const i = RANKS.indexOf(rank);
  if (i < 0) return -1; // jokers, colour-deck symbols
  return def.cardOrder?.ace === 'low' ? i : i === 0 ? 13 : i;
}

/** Wild-card test: jokers and/or every card of the rank on top of `wild.rankOf`. */
export function wildTest(def: GameDef, state: GameState): (c: Card) => boolean {
  const w = def.cardOrder?.wild;
  const top = w?.rankOf ? state.zones[w.rankOf]?.cards.at(-1) : undefined;
  const rank = top ? face(top.id).rank : null;
  return (c) => (!!w?.jokers && c.rank === 'JK') || (rank !== null && c.rank === rank);
}

/** Card value per `cardOrder.values` (first matching filter wins; default "face": A=1, pips, J/Q/K=10, joker 0). Wild cards score 0. */
export function cardValue(def: GameDef, c: Card, wild: (c: Card) => boolean): number {
  if (def.cardOrder?.wild && wild(c)) return 0;
  const v = def.cardOrder?.values;
  for (const f of v?.cards ?? []) if (matchesFilter(c, f)) return f.value;
  const d = v?.default ?? 'face';
  if (d !== 'face') return d;
  return c.rank === 'JK' ? 0 : c.rank === 'A' ? 1 : c.rank === 'J' || c.rank === 'Q' || c.rank === 'K' ? 10 : Number(c.rank);
}

/** "2C" matches any copy of the two of clubs. */
export const isCode = (c: Card, code: string) => `${c.rank}${c.suit}` === code;
