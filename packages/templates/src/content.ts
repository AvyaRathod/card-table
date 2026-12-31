import { CHARADES_PACKS } from './charades';
import { FOREHEAD_PACKS } from './forehead';
import { IMPOSTER_PACKS } from './imposter';
import { LOBBYIST_PACKS } from './lobbyist';
import { MLT_PACKS } from './mostLikelyTo';
import { NHIE_PACKS } from './neverHaveIEver';
import { NPAT_PACKS } from './npat';
import { PACKS, type Pack } from './packs';
import { SECRET_WORD_PACKS } from './secretWord';
import { TOD_PACKS } from './truthOrDare';
import { TRIVIA_PACKS } from './trivia';
import { WYR_PACKS } from './wouldYouRather';

/**
 * The question-and-answer games' text, as the admin edits it (Supabase Postgres: content_packs, content_items). A started game
 * carries its pack's text (TextDeck.text), so every phone shows the same items. The packs built into this package are
 * the database's first contents and the fallback for a phone that has never loaded the list.
 */

/** Longest item (trivia lines carry the question and four answers). */
export const ITEM_MAX = 300;
export const PACK_NAME_MAX = 40;
export const PACK_ABOUT_MAX = 120;

export type ItemKind = 'prompt' | 'answer';
/** One kind of item a game uses: its name in /admin, and the parts a line holds (joined by "|"). */
export type ItemFormat = { label: string; one: string; hint?: string; parts?: readonly string[]; min: number };
export type ContentFormat = { prompt: ItemFormat; answer?: ItemFormat };

const words = (label: string, one: string): ContentFormat => ({ prompt: { label, one, min: 10 } });
const wyr: ContentFormat = { prompt: { label: 'Questions', one: 'question', hint: 'Would you rather …', parts: ['First choice', 'Second choice'], min: 5 } };

/** The games whose text lives in the database, and how /admin edits it. */
export const CONTENT = {
  'fill-blank': {
    prompt: { label: 'Prompts', one: 'prompt', hint: 'Write ___ for each blank (at most two), or ask a question.', min: 5 },
    answer: { label: 'Answers', one: 'answer', min: 28 },
  },
  'truth-or-dare': { prompt: { label: 'Truths', one: 'truth', min: 5 }, answer: { label: 'Dares', one: 'dare', min: 5 } },
  'never-have-i-ever': { prompt: { label: 'Statements', one: 'statement', hint: 'Read as “Never have I ever …”', min: 5 } },
  'would-you-rather': wyr,
  'hot-seat': wyr,
  'most-likely-to': { prompt: { label: 'Prompts', one: 'prompt', hint: 'Read as “Who is most likely to …”', min: 5 } },
  forehead: words('Words', 'word'),
  fishbowl: words('Words', 'word'),
  'draw-guess': words('Words', 'word'),
  charades: words('Things to act', 'thing to act'),
  'secret-word': { prompt: { label: 'Words', one: 'word', parts: ['Word', 'Forbidden words (comma-separated)'], min: 10 } },
  trivia: { prompt: { label: 'Questions', one: 'question', parts: ['Question', 'Right answer', 'Wrong answer', 'Wrong answer', 'Wrong answer'], min: 5 } },
  'name-place-animal-thing': { prompt: { label: 'Letters', one: 'letter', hint: 'One capital letter each.', min: 3 }, answer: { label: 'Categories', one: 'category', min: 4 } },
  imposter: { prompt: { label: 'Words', one: 'word', hint: 'A secret word, and a loose hint for the Imposter, like Car and Transport.', parts: ['Word', 'Hint'], min: 10 } },
  'the-lobbyist': { prompt: { label: 'Questions', one: 'question', hint: 'A yes or no question that people can argue about.', min: 10 } },
} as const satisfies Record<string, ContentFormat>;
export type ContentGame = keyof typeof CONTENT;
export const isContentGame = (id: string): id is ContentGame => Object.hasOwn(CONTENT, id);
export const formatOf = (game: ContentGame, kind: ItemKind): ItemFormat | undefined => (CONTENT[game] as ContentFormat)[kind];

/** Fill the Blank's shared answer cards: a pack of answers only, mixed into rooms that ask for them, never picked on its own. */
export const SHARED_PACK = 'fill-blank-shared';

/** A pack as games use it: the switched-on items in order. */
export type ContentPack = { id: string; game: ContentGame; name: string; about: string; prompts: string[]; answers: string[] };
/** Packs by id. */
export type Content = Readonly<Record<string, ContentPack>>;
/** Which pack a game is built from: its id and items. */
export type PackSource = { id: string; pack: Pack };

const builtin = (game: ContentGame, id: string, p: Pack, name = p.name, about = ''): ContentPack => ({ id, game, name, about, prompts: p.prompts, answers: p.answers.filter(Boolean) });

/** These two shuffle a set of role cards that no player reads: the app's own, so a pack holds only its words. */
const ROLE_CARDS: Partial<Record<ContentGame, string[]>> = { imposter: IMPOSTER_PACKS['imposter-mixed']!.answers, 'the-lobbyist': LOBBYIST_PACKS['lobbyist-questions']!.answers };
const wordsOnly = (game: ContentGame, id: string, p: Pack, name = p.name, about = ''): ContentPack => ({ ...builtin(game, id, p, name, about), answers: [] });

/** The packs built into the app, in the order pickers list them (the database's first contents). */
export const BUILTIN_PACKS: readonly ContentPack[] = [
  builtin('fill-blank', 'family', PACKS.family!, 'Family', 'Clean fun for everyone.'),
  builtin('fill-blank', 'spicy', PACKS.spicy!, 'Spicy', 'Adults.'),
  builtin('fill-blank', 'nsfw', PACKS.nsfw!, 'Filthy (18+)', 'Explicit and crude, adults only.'),
  { id: SHARED_PACK, game: 'fill-blank', name: 'Shared answer cards', about: 'Mixed into rooms that ask for shared cards.', prompts: [], answers: [] },
  builtin('truth-or-dare', 'tod-couples', TOD_PACKS['tod-couples']!, 'Couples', 'Flirty, with your own partner only.'),
  builtin('truth-or-dare', 'tod-singles', TOD_PACKS['tod-singles']!, 'Singles', 'Spicy: kisses, lap dances, 7 minutes in heaven. Willing players only.'),
  builtin('never-have-i-ever', 'nhie-mild', NHIE_PACKS['nhie-mild']!, 'Party', 'Embarrassing, silly, fine for most groups.'),
  builtin('never-have-i-ever', 'nhie-spicy', NHIE_PACKS['nhie-spicy']!, 'Spicy (18+)', 'Sex, dating and hookups. Adults only.'),
  builtin('would-you-rather', 'wyr-party', WYR_PACKS['wyr-party']!, 'Party'),
  builtin('hot-seat', 'hotseat-questions', WYR_PACKS['wyr-party']!, 'Party'),
  builtin('most-likely-to', 'mlt-party', MLT_PACKS['mlt-party']!, 'Party'),
  builtin('forehead', 'forehead-mixed', FOREHEAD_PACKS['forehead-mixed']!, 'Everyday words'),
  builtin('fishbowl', 'fishbowl-words', FOREHEAD_PACKS['forehead-mixed']!, 'Everyday words'),
  builtin('draw-guess', 'draw-words', FOREHEAD_PACKS['forehead-mixed']!, 'Everyday words'),
  builtin('charades', 'charades-mixed', CHARADES_PACKS['charades-mixed']!, 'Everyday actions'),
  builtin('secret-word', 'secret-word-mixed', SECRET_WORD_PACKS['secret-word-mixed']!, 'Everyday words'),
  builtin('trivia', 'trivia-general', TRIVIA_PACKS['trivia-general']!, 'General knowledge'),
  builtin('name-place-animal-thing', 'npat-classic', NPAT_PACKS['npat-classic']!, 'Classic', 'Name, Place, Animal, Thing.'),
  builtin('name-place-animal-thing', 'npat-categories', NPAT_PACKS['npat-categories']!, 'Mixed categories', '6 different categories every round.'),
  wordsOnly('imposter', 'imposter-mixed', IMPOSTER_PACKS['imposter-mixed']!, 'Everything', 'Animals, food and daily life.'),
  wordsOnly('imposter', 'imposter-nature', IMPOSTER_PACKS['imposter-nature']!),
  wordsOnly('imposter', 'imposter-food', IMPOSTER_PACKS['imposter-food']!),
  wordsOnly('imposter', 'imposter-daily', IMPOSTER_PACKS['imposter-daily']!),
  wordsOnly('the-lobbyist', 'lobbyist-questions', LOBBYIST_PACKS['lobbyist-questions']!, 'Everyday questions'),
];
export const BUILTIN_CONTENT: Content = Object.fromEntries(BUILTIN_PACKS.map((p) => [p.id, p]));

// Built-in packs that older options name by mode (saved setups and links still carry `mode`).
const MODE_OF: Readonly<Record<string, string>> = {
  'tod-couples': 'couples',
  'tod-singles': 'singles',
  'nhie-mild': 'mild',
  'nhie-spicy': 'spicy',
  'npat-classic': 'classic',
  'npat-categories': 'categories',
};
/** The options that pick a pack (merged into a game's options). */
export const packChoice = (id: string): Record<string, string> => (MODE_OF[id] ? { mode: MODE_OF[id], pack: id } : { pack: id });

/** A pack as a game deck reads it (a text deck needs at least one answer card, even when the game uses none). */
export const toPack = (c: ContentPack): Pack => ({ name: c.name, prompts: c.prompts, answers: c.answers.length ? c.answers : (ROLE_CARDS[c.game] ?? ['']) });

/** The packs a player can pick for a game: from the loaded list, else the built-in ones. Ones with too little in them wait. The first is played when none is picked and the game's usual one is gone. */
export const packsFor = (game: string, content: Content = BUILTIN_CONTENT): ContentPack[] =>
  Object.values(content).filter((p) => p.game === game && p.id !== SHARED_PACK && !packProblem(p));

/** Why a pack can't be played (too few items switched on), or null. */
export function packProblem(c: ContentPack): string | null {
  const f = CONTENT[c.game] as ContentFormat;
  for (const kind of ['prompt', 'answer'] as const) {
    const fk = f[kind];
    const n = kind === 'prompt' ? c.prompts.length : c.answers.length;
    if (fk && n < fk.min) return `The ${c.name} pack has ${n} ${fk.label.toLowerCase()} switched on; it needs at least ${fk.min}.`;
  }
  return null;
}

/** Why an item's text is not right for its game and kind, or null. Text arrives trimmed. */
export function itemProblem(game: ContentGame, kind: ItemKind, text: string): string | null {
  const f = formatOf(game, kind);
  if (!f) return `${game} has no ${kind}s`;
  if (!text) return `the ${f.one} is empty`;
  if (text.length > ITEM_MAX) return `a ${f.one} is at most ${ITEM_MAX} characters`;
  if (f.parts) {
    const parts = text.split('|');
    if (parts.length !== f.parts.length || parts.some((p) => !p.trim())) return `a ${f.one} needs: ${f.parts.join(', ')}`;
  } else if (text.includes('|')) return `a ${f.one} can't contain "|"`;
  if (game === 'fill-blank' && kind === 'prompt' && (text.match(/___/g) ?? []).length > 2) return 'a prompt has at most two blanks (___)';
  if (game === 'name-place-animal-thing' && kind === 'prompt' && !/^[A-Z]$/.test(text)) return 'a letter is one capital letter, A to Z';
  return null;
}

/** Tidies an item as typed: trimmed, and each "|" part trimmed. */
export const cleanItem = (text: string) =>
  text
    .split('|')
    .map((p) => p.trim())
    .join('|')
    .trim();

