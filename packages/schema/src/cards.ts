import { z } from 'zod';

/** Standard ranks. "10" is two characters; everything else is one. */
export const Rank = z.enum(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
export type Rank = z.infer<typeof Rank>;

/** Suits: spades, hearts, diamonds, clubs. */
export const Suit = z.enum(['S', 'H', 'D', 'C']);
export type Suit = z.infer<typeof Suit>;

const CARD_ID = /^(?:(A|[2-9]|10|J|Q|K)([SHDC])|JK|[PA](?:0|[1-9]\d*)|[otpr](?:\d|S|R|D)|W4?|L[a-z0-9]+|S(?:0|[1-9]\d?))#(0|[1-9]\d*)$/;
const TEXT_ID = /^([PA])(0|[1-9]\d*)#/;
const LAND_ID = /^L/;
const SAME_ID = /^S/;
const COLOUR_ID = /^(?:([otpr])(\d|S|R|D)|(W4?))#/;

/** Colour-deck symbols (deck base `colour`): numbers 0–9 and the action cards. */
export const ColourRank = z.enum(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2', 'wild', 'wild4']);
export type ColourRank = z.infer<typeof ColourRank>;

/**
 * The colour deck's four colours ride on the four suit slots, so suit matching and the chooseSuit prompt work unchanged:
 * Teal = S, Rose = H, Saffron = D, Plum = C. In ids: t, r, o, p.
 */
export const COLOUR_OF_LETTER = { t: 'S', r: 'H', o: 'D', p: 'C' } as const;
const COLOUR_SYM = { S: 'skip', R: 'reverse', D: 'draw2' } as const;

/**
 * Stable id of one physical card, unique within a game.
 * Format: `<rank><suit>#<copy>` for standard cards ("AS#0", "10H#1"; copy = 0-based deck copy),
 * `JK#<n>` for jokers (n = 0-based joker index across the whole deck),
 * `P<n>#0` / `A<n>#0` for text cards (deck base `text`): prompt / answer n of the def's pack,
 * `<colour><symbol>#<copy>` for colour cards (deck base `colour`): colour t/r/o/p, symbol 0–9, S(kip), R(everse), D(raw two),
 * `W#<n>` / `W4#<n>` for the colourless Wild / Wild Draw Four,
 * and `L<code>#<copy>` for Land Grab cards (deck base `land`; codes and faces in ./land),
 * and `S<n>#0` for Same Same cards (deck base `same`).
 */
export const CardId = z.string().regex(CARD_ID, 'bad CardId');
export type CardId = z.infer<typeof CardId>;

/** A card's face. `rank` is "JK" and `suit` null for a joker; colour cards have a ColourRank (wilds: suit null). */
export interface Card {
  id: CardId;
  rank: Rank | 'JK' | ColourRank;
  suit: Suit | null;
}

/** Build a CardId. For a joker pass ("JK", null, jokerIndex). */
export const formatCardId = (rank: Rank | 'JK', suit: Suit | null, copy: number): CardId =>
  rank === 'JK' ? `JK#${copy}` : `${rank}${suit}#${copy}`;

/** Parse a CardId into its face; throws on a malformed id, a text card (see parseTextCard), a Land Grab card (see landFace) or a Same Same card. */
export function parseCardId(id: CardId): Card {
  const m = CARD_ID.exec(id);
  if (!m || TEXT_ID.test(id) || LAND_ID.test(id) || SAME_ID.test(id)) throw new Error(`bad CardId: ${id}`);
  const k = COLOUR_ID.exec(id);
  if (k)
    return k[3]
      ? { id, rank: k[3] === 'W' ? 'wild' : 'wild4', suit: null }
      : { id, rank: (COLOUR_SYM[k[2] as keyof typeof COLOUR_SYM] ?? k[2]) as ColourRank, suit: COLOUR_OF_LETTER[k[1] as keyof typeof COLOUR_OF_LETTER] };
  return m[1] ? { id, rank: m[1] as Rank, suit: m[2] as Suit } : { id, rank: 'JK', suit: null };
}

/** A text card (deck base `text`): kind P = prompt, A = answer, and its index in the pack; null for a playing card. */
export function parseTextCard(id: CardId): { kind: 'P' | 'A'; n: number } | null {
  const m = TEXT_ID.exec(id);
  return m ? { kind: m[1] as 'P' | 'A', n: Number(m[2]) } : null;
}
