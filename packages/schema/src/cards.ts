import { z } from 'zod';

/** Standard ranks. "10" is two characters; everything else is one. */
export const Rank = z.enum(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
export type Rank = z.infer<typeof Rank>;

/** Suits: spades, hearts, diamonds, clubs. */
export const Suit = z.enum(['S', 'H', 'D', 'C']);
export type Suit = z.infer<typeof Suit>;

const CARD_ID = /^(?:(A|[2-9]|10|J|Q|K)([SHDC])|JK|[PA](?:0|[1-9]\d*))#(0|[1-9]\d*)$/;
const TEXT_ID = /^([PA])(0|[1-9]\d*)#/;

/**
 * Stable id of one physical card, unique within a game.
 * Format: `<rank><suit>#<copy>` for standard cards ("AS#0", "10H#1"; copy = 0-based deck copy),
 * `JK#<n>` for jokers (n = 0-based joker index across the whole deck),
 * `P<n>#0` / `A<n>#0` for text cards (deck base `text`): prompt / answer n of the def's pack.
 */
export const CardId = z.string().regex(CARD_ID, 'bad CardId');
export type CardId = z.infer<typeof CardId>;

/** A card's face. `rank` is "JK" and `suit` null for a joker. */
export interface Card {
  id: CardId;
  rank: Rank | 'JK';
  suit: Suit | null;
}

/** Build a CardId. For a joker pass ("JK", null, jokerIndex). */
export const formatCardId = (rank: Rank | 'JK', suit: Suit | null, copy: number): CardId =>
  rank === 'JK' ? `JK#${copy}` : `${rank}${suit}#${copy}`;

/** Parse a CardId into its face; throws on a malformed id or a text card (see parseTextCard). */
export function parseCardId(id: CardId): Card {
  const m = CARD_ID.exec(id);
  if (!m || TEXT_ID.test(id)) throw new Error(`bad CardId: ${id}`);
  return m[1] ? { id, rank: m[1] as Rank, suit: m[2] as Suit } : { id, rank: 'JK', suit: null };
}

/** A text card (deck base `text`): kind P = prompt, A = answer, and its index in the pack; null for a playing card. */
export function parseTextCard(id: CardId): { kind: 'P' | 'A'; n: number } | null {
  const m = TEXT_ID.exec(id);
  return m ? { kind: m[1] as 'P' | 'A', n: Number(m[2]) } : null;
}
