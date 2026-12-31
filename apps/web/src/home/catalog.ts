import type { GameDef } from '@cardtable/schema';
import type { GameId } from '@cardtable/templates';

export const playersText = (d: GameDef) => (d.players.min === d.players.max ? `${d.players.min} player${d.players.min === 1 ? '' : 's'}` : `${d.players.min}–${d.players.max} players`);

/**
 * How the home page files each game: its category chip, the subcategory row under it, a vibe and a length for
 * "Pick for us", and the "Popular right now" row. Keyed by every GameId, so a new game must be filed here to compile.
 */
export const CATEGORIES = ['Party & Conversation', 'Guess, Act & Create', 'Bluff & Lies', 'Cards', 'Quiz & Luck', 'Board Games'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Vibe = 'Chill' | 'Competitive' | 'Silly';
export type Length = 'Quick' | 'Medium' | 'Long';
type Entry = { cat: Category; sub: string; vibe: Vibe; length: Length };

export const CATALOG: Record<GameId, Entry> = {
  scat: { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Competitive', length: 'Medium' },
  'kaali-teeri': { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  elevens: { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Chill', length: 'Quick' },
  judgement: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  hearts: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  spades: { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Long' },
  'go-boom': { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Chill', length: 'Quick' },
  'german-whist': { cat: 'Cards', sub: 'Trick-taking', vibe: 'Competitive', length: 'Medium' },
  speed: { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Competitive', length: 'Quick' },
  golf: { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Chill', length: 'Quick' },
  'ten-rush': { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Competitive', length: 'Quick' },
  'land-grab': { cat: 'Cards', sub: 'Collect & steal', vibe: 'Competitive', length: 'Medium' },
  'land-grab-cut-throat': { cat: 'Cards', sub: 'Collect & steal', vibe: 'Competitive', length: 'Medium' },
  'four-in-a-row': { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Quick' },
  goose: { cat: 'Board Games', sub: 'Race games', vibe: 'Silly', length: 'Medium' },
  'bagh-chal': { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Medium' },
  reversi: { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Medium' },
  latrunculi: { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Medium' },
  'sea-battle': { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Medium' },
  kriegsspiel: { cat: 'Board Games', sub: 'Two players', vibe: 'Competitive', length: 'Long' },
  'who-is-it': { cat: 'Board Games', sub: 'Two players', vibe: 'Chill', length: 'Quick' },
  'mansion-of-happiness': { cat: 'Board Games', sub: 'Race games', vibe: 'Silly', length: 'Medium' },
  'same-same': { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Competitive', length: 'Quick' },
  'last-card-colour': { cat: 'Cards', sub: 'Matching & collecting', vibe: 'Chill', length: 'Quick' },
  klondike: { cat: 'Cards', sub: 'Solo', vibe: 'Chill', length: 'Quick' },
  cabo: { cat: 'Cards', sub: 'Memory', vibe: 'Competitive', length: 'Medium' },
  bluff: { cat: 'Bluff & Lies', sub: 'Bluffing', vibe: 'Competitive', length: 'Medium' },
  imposter: { cat: 'Bluff & Lies', sub: 'Social deduction', vibe: 'Competitive', length: 'Medium' },
  'the-lobbyist': { cat: 'Bluff & Lies', sub: 'Social deduction', vibe: 'Silly', length: 'Medium' },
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
export const POPULAR: readonly GameId[] = ['mafia', 'never-have-i-ever', 'charades', 'truth-or-dare', 'two-truths'];

const WEEK = 7 * 86_400_000;
/**
 * Game of the week: one that is easy to miss (not in Popular, not solo), the same for everyone from Monday to Sunday
 * (UTC). A game in `off` gives way to the next one.
 */
export function gameOfTheWeek(off: readonly string[], now = Date.now()): GameId | null {
  const pool = (Object.keys(CATALOG) as GameId[]).filter((id) => id !== 'klondike' && !POPULAR.includes(id));
  const start = Math.floor((now - 4 * 86_400_000) / WEEK) % pool.length; // 5 January 1970 was a Monday
  return [...pool.slice(start), ...pool.slice(0, start)].find((id) => !off.includes(id)) ?? null;
}

/**
 * A game's look on its sheet, setup, lobby and game screens. Card games keep the felt; the others get their
 * category's colours; the ones named in skinOf have their own.
 */
export type Skin = 'cards' | 'mafia' | 'imposter' | 'ballot' | 'goose' | 'bagh-chal' | 'reversi' | 'mansion' | 'latrunculi' | 'kriegsspiel' | 'party' | 'guess' | 'bluff' | 'quiz';
const SKIN_OF: Record<Category, Skin> = { Cards: 'cards', 'Party & Conversation': 'party', 'Guess, Act & Create': 'guess', 'Bluff & Lies': 'bluff', 'Quiz & Luck': 'quiz', 'Board Games': 'quiz' };
export const skinOf = (id: GameId | null | undefined): Skin => (!id ? 'cards' : id === 'the-lobbyist' ? 'ballot' : id === 'mansion-of-happiness' ? 'mansion' : id === 'mafia' || id === 'imposter' || id === 'goose' || id === 'bagh-chal' || id === 'reversi' || id === 'latrunculi' || id === 'kriegsspiel' ? id : id === 'bluff' ? 'cards' : SKIN_OF[CATALOG[id].cat]);
