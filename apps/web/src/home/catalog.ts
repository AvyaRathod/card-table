import type { GameId } from '@cardtable/templates';

/**
 * How the home page files each game: its category chip, the subcategory row under it, a vibe and a length for
 * "Pick for us", and the "Popular right now" row. Keyed by every GameId, so a new game must be filed here to compile.
 */
export const CATEGORIES = ['Party & Conversation', 'Guess, Act & Create', 'Bluff & Lies', 'Cards', 'Quiz & Luck'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Vibe = 'Chill' | 'Competitive' | 'Silly';
export type Length = 'Quick' | 'Medium' | 'Long';
type Entry = { cat: Category; sub: string; vibe: Vibe; length: Length };

export const CATALOG: Record<GameId, Entry> = {
  'teen-patti': { cat: 'Cards', sub: 'Showdown & solo', vibe: 'Competitive', length: 'Medium' },
  'rummy-13': { cat: 'Cards', sub: 'Rummy & matching', vibe: 'Competitive', length: 'Long' },
  'kaali-teeri': { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  judgement: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  hearts: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  spades: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  'last-card-colour': { cat: 'Cards', sub: 'Rummy & matching', vibe: 'Chill', length: 'Quick' },
  klondike: { cat: 'Cards', sub: 'Showdown & solo', vibe: 'Chill', length: 'Quick' },
  bluff: { cat: 'Bluff & Lies', sub: 'Bluffing', vibe: 'Competitive', length: 'Medium' },
  mafia: { cat: 'Bluff & Lies', sub: 'Social deduction', vibe: 'Competitive', length: 'Long' },
  'two-truths': { cat: 'Bluff & Lies', sub: 'Bluffing', vibe: 'Competitive', length: 'Quick' },
  forehead: { cat: 'Guess, Act & Create', sub: 'Words', vibe: 'Silly', length: 'Quick' },
  charades: { cat: 'Guess, Act & Create', sub: 'Acting', vibe: 'Silly', length: 'Quick' },
  'secret-word': { cat: 'Guess, Act & Create', sub: 'Words', vibe: 'Silly', length: 'Medium' },
  fishbowl: { cat: 'Guess, Act & Create', sub: 'Acting', vibe: 'Silly', length: 'Long' },
  'draw-guess': { cat: 'Guess, Act & Create', sub: 'Drawing', vibe: 'Silly', length: 'Medium' },
  'name-place-animal-thing': { cat: 'Guess, Act & Create', sub: 'Words', vibe: 'Silly', length: 'Quick' },
  'fill-blank': { cat: 'Party & Conversation', sub: 'Silly', vibe: 'Silly', length: 'Quick' },
  'truth-or-dare': { cat: 'Party & Conversation', sub: 'Spicy', vibe: 'Silly', length: 'Quick' },
  'never-have-i-ever': { cat: 'Party & Conversation', sub: 'Icebreakers', vibe: 'Silly', length: 'Quick' },
  'would-you-rather': { cat: 'Party & Conversation', sub: 'Icebreakers', vibe: 'Chill', length: 'Quick' },
  'hot-seat': { cat: 'Party & Conversation', sub: 'Icebreakers', vibe: 'Chill', length: 'Quick' },
  'most-likely-to': { cat: 'Party & Conversation', sub: 'Icebreakers', vibe: 'Chill', length: 'Quick' },
  trivia: { cat: 'Quiz & Luck', sub: 'Quiz', vibe: 'Competitive', length: 'Long' },
  housie: { cat: 'Quiz & Luck', sub: 'Luck', vibe: 'Chill', length: 'Long' },
};

/** "Popular right now", in this order. */
export const POPULAR: readonly GameId[] = ['mafia', 'teen-patti', 'never-have-i-ever', 'charades', 'truth-or-dare', 'two-truths'];
