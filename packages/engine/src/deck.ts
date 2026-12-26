import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { type CardId, type DeckDef, type Rng, LAND_DECKS, Rank, Suit, formatCardId } from '@cardtable/schema';

// Global in browsers, Workers and Node 19+; declared here because the base tsconfig has no DOM/Node libs.
declare const crypto: { getRandomValues(a: Uint32Array): Uint32Array };

/**
 * Every card of a deck in a fixed order: per copy, suits S H D C, ranks A..K minus removeRanks; then the jokers.
 * Text decks: the answers, then the prompts (top). Colour decks: two of each coloured card, then the wilds.
 * With `dealEvenly`, the lowest cards (2♣ 2♦ 2♥ 2♠, then the 3s, …) are left out until the deck divides among `players`.
 */
export function buildDeck(deck: DeckDef, players = 0): CardId[] {
  if (deck.base === 'colour')
    return [
      ...[0, 1].flatMap((c) => ['t', 'r', 'o', 'p'].flatMap((k) => ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'S', 'R', 'D'].map((s) => `${k}${s}#${c}`))),
      ...[0, 1, 2, 3].flatMap((n) => [`W#${n}`, `W4#${n}`]),
    ];
  if (deck.base === 'land') return LAND_DECKS[deck.edition].flatMap(([code, n]) => Array.from({ length: n }, (_, i) => `${code}#${i}`));
  if (deck.base === 'same') return Array.from({ length: 57 }, (_, i) => `S${i}#0`);
  if (deck.base === 'text') return [...Array.from({ length: deck.answers }, (_, i) => `A${i}#0`), ...deck.prompts.map((_, i) => `P${i}#0`)];
  const ranks = Rank.options.filter((r) => !deck.removeRanks?.includes(r));
  const ids: CardId[] = [];
  for (let c = 0; c < deck.copies; c++) for (const s of Suit.options) for (const r of ranks) ids.push(formatCardId(r, s, c));
  for (let j = 0; j < deck.jokers; j++) ids.push(formatCardId('JK', null, j));
  if (!deck.dealEvenly || players < 2) return ids;
  const low = (['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as Rank[]).filter((r) => ranks.includes(r));
  const drop = low.flatMap((r) => (['C', 'D', 'H', 'S'] as Suit[]).map((s) => formatCardId(r, s, 0))).slice(0, ids.length % players);
  return ids.filter((id) => !drop.includes(id));
}

/** Production RNG backed by crypto.getRandomValues. */
export const cryptoRng = (): Rng => ({ nextUint32: () => crypto.getRandomValues(new Uint32Array(1))[0]! });

/** Deterministic RNG (mulberry32) for tests and replays; never for real games. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return {
    nextUint32() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (t ^ (t >>> 14)) >>> 0;
    },
  };
}

/** Uniform integer in [0, n), rejection-sampled so there is no modulo bias. */
export function randomInt(rng: Rng, n: number): number {
  const limit = 2 ** 32 - (2 ** 32 % n);
  for (;;) {
    const x = rng.nextUint32();
    if (x < limit) return x % n;
  }
}

/** Fisher–Yates shuffle into a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** 128-bit random hex salt for the deck commitment. */
export const makeSalt = (rng: Rng): string =>
  Array.from({ length: 4 }, () => rng.nextUint32().toString(16).padStart(8, '0')).join('');

/** Deck commitment: hex SHA-256 of `${salt}:${ids joined by ","}`. */
export const deckHash = (deckOrder: readonly CardId[], salt: string): string =>
  bytesToHex(sha256(utf8ToBytes(`${salt}:${deckOrder.join(',')}`)));

/** True if a revealed deck order and salt (from `ended`) match the hash published in `started`. */
export const verifyDeck = (hash: string, deckOrder: readonly CardId[], salt: string): boolean =>
  deckHash(deckOrder, salt) === hash;
