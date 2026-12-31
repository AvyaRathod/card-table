import type { GameDef } from '@cardtable/schema';
import { z } from 'zod';
import {
  type AnswerMode,
  LAST_CARD,
  LAST_CARD_VARIANTS,
  bluff,
  caboDef,
  fillBlankDef,
  housie,
  bingo,
  judgementDef,
  heartsDef,
  spadesDef,
  goBoom,
  germanWhist,
  speed,
  golf,
  tenRush,
  fourDef,
  gooseDef,
  baghChalDef,
  reversiDef,
  mansionDef,
  latrunculiDef,
  kriegsspielDef,
  seaBattleDef,
  whoIsItDef,
  sameSameDef,
  landGrab,
  landGrabCutThroat,
  kaaliTeeriDef,
  elevens,
  lastCardDef,
  mafiaDef,
  imposterDef,
  lobbyistDef,
  neverHaveIEverDef,
  mostLikelyToDef,
  wouldYouRatherDef,
  foreheadDef,
  charadesDef,
  secretWordDef,
  fishbowlDef,
  drawGuessDef,
  DRAW_SECONDS,
  CHARADES_SECONDS,
  nameplaceDef,
  hotSeatDef,
  twoTruthsDef,
  triviaDef,
  TRIVIA_SECONDS,
  TWO_TRUTHS_SECONDS,
  NPAT_SECONDS,
  FOREHEAD_SECONDS,
  scatDef,
  klondikeDef,
  truthOrDareDef,
} from './games';
import { type Content, type PackSource, isContentGame, packChoice, packProblem, packsFor, toPack } from './content';
import { HELP, type HowToPlay } from './howToPlay';
import { MLT_PACKS } from './mostLikelyTo';
import { NHIE_PACKS } from './neverHaveIEver';
import { WYR_PACKS } from './wouldYouRather';
import { CHARADES_PACKS } from './charades';
import { SECRET_WORD_PACKS } from './secretWord';
import { IMPOSTER_PACKS } from './imposter';
import { LOBBYIST_PACKS } from './lobbyist';
import { TRIVIA_PACKS } from './trivia';
import { FOREHEAD_PACKS } from './forehead';
import { NPAT_PACKS } from './npat';
import { PACKS, type Pack } from './packs';
import { TOD_PACKS } from './truthOrDare';

/**
 * The game registry: one entry per game, the source of truth for what a game is (metadata, availability, options,
 * how its definition is built, its help, its text packs) for the home page, lobby, pass-and-play, shared links and the
 * server. The web app adds each game's screens and options UI in apps/web/src/games.tsx, keyed by these ids.
 */

export type GameCategory = 'cards' | 'party' | 'solo';
export type Variant = { readonly id: string; readonly name: string; readonly adds: string };
/** Where a game is being started: a room (everyone on their own phone) or pass-and-play on one phone. */
export type PlayMode = 'online' | 'local';

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };
/** The part of LinkParams the registry reads (this package has no DOM types). */
export interface LinkParams {
  has(name: string): boolean;
  get(name: string): string | null;
}

/** What a game declares. `options` is a strict zod object whose fields all have defaults (`parse({})` = the defaults). */
interface GameSpec<Id extends string, S extends z.ZodType<object>> {
  id: Id;
  name: string;
  /** One line for the home page card. */
  pitch: string;
  category: GameCategory;
  /** Playable in an online room / pass-and-play on one phone. */
  online: boolean;
  local: boolean;
  options: S;
  /** `src`: the pack to build from (its items from the database); without it, the built-in pack the options name. */
  build: (o: z.output<S>, src?: PackSource) => GameDef;
  /** Games with text in the database (content.ts): the pack these options play. */
  packOf?: (o: z.output<S>) => string;
  /** How to play (the rules sheet). */
  help: HowToPlay;
  /** Variations, picked by the option `variant`. */
  variants?: readonly Variant[];
  /** Each variation's instructions: its own, or `'inherit'` (the game's). Required for every variation. */
  variantHelp?: Readonly<Record<string, HowToPlay | 'inherit'>>;
  /** Instructions for definition ids older versions produced (rooms started before a change still show the right rules). */
  oldDefHelp?: Readonly<Record<string, HowToPlay>>;
  /** Old ids still found in saved preferences and links, with the options they stand for. */
  aliases?: Readonly<Record<string, Record<string, unknown>>>;
  /** Options from old shared-link parameters (before `o=`), for games that had them. */
  legacyParams?: (q: LinkParams) => Record<string, unknown>;
  /** This game's options from the flat options object devices saved before the registry. */
  legacyPrefs?: (old: Record<string, unknown>) => Record<string, unknown>;
  /** Fill the Blank: which answer cards the room uses; the server snapshots the shared ones into the definition. */
  sharedAnswers?: (o: z.output<S>) => AnswerMode;
  /** Text packs the game's decks name (`deck.pack`). */
  packs?: Readonly<Record<string, Pack>>;
  /** Bumped when the game's definition changes in a way saved rooms or links should know about. */
  version: number;
}

/** A registered game. `O` = its options; the erased form (`Game`) is what lists and the server use. */
export interface Game<Id extends string = string, O = unknown> {
  readonly id: Id;
  readonly name: string;
  readonly pitch: string;
  readonly category: GameCategory;
  readonly online: boolean;
  readonly local: boolean;
  readonly version: number;
  readonly defaults: O;
  /** The definition with default options (player counts, zones, help). */
  readonly def: GameDef;
  /** The default definition and each variation's. */
  readonly defs: readonly GameDef[];
  readonly defIds: readonly string[];
  readonly variants: readonly Variant[];
  readonly aliases: readonly string[];
  readonly packs: Readonly<Record<string, Pack>>;
  /** Can deal the server's shared answer cards (Create then shows how many there are). */
  readonly sharedCards: boolean;
  /** Validate options (unknown keys and bad values are errors; missing ones take their defaults). */
  parseOptions(input: unknown): Result<{ options: O }>;
  build(options: O): GameDef;
  /**
   * parseOptions then build, in one step, for callers that only hold the erased type. With `content` (the database's
   * packs), the game is built from its pack there and carries the pack's text; without, from the built-in pack.
   */
  resolve(input: unknown, content?: Content): Result<{ options: O; def: GameDef; sharedAnswers: AnswerMode | null }>;
  /** The pack these options play, for games with text in the database. */
  packOf(options: O): string | null;
  aliasOptions(id: string): Record<string, unknown>;
  legacyParams(q: LinkParams): Record<string, unknown>;
  legacyPrefs(old: Record<string, unknown>): Record<string, unknown>;
  /** Instructions for one of this game's definitions; throws for an id the game never declared. */
  help(defId: string): HowToPlay;
  /** Every instruction sheet it registers. */
  readonly helps: readonly HowToPlay[];
}

export function defineGame<const Id extends string, S extends z.ZodType<object>>(spec: GameSpec<Id, S>): Game<Id, z.output<S>> {
  type O = z.output<S>;
  const parseOptions = (input: unknown): Result<{ options: O }> => {
    const p = spec.options.safeParse(input ?? {});
    if (p.success) return { ok: true, options: p.data };
    const why = p.error.issues.map((i) => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`).join('; ');
    return { ok: false, error: `Invalid ${spec.name} options (${why}).` };
  };
  const defaults = spec.options.parse({});
  const def = spec.build(defaults);
  // Instructions by definition id: the game's, each variation's (declared, never guessed), then old ids.
  const helpById = new Map<string, HowToPlay>([[def.id, spec.help]]);
  for (const v of spec.variants ?? []) {
    const h = spec.variantHelp?.[v.id];
    if (!h) throw new Error(`${spec.name} variation "${v.id}" has no instructions: give it its own or 'inherit'`);
    const vd = spec.build(spec.options.parse({ variant: v.id }));
    if (!helpById.has(vd.id)) helpById.set(vd.id, h === 'inherit' ? spec.help : h);
  }
  const defs = [def, ...(spec.variants ?? []).map((v) => spec.build(spec.options.parse({ variant: v.id })))].filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i);
  for (const [id, h] of Object.entries(spec.oldDefHelp ?? {})) helpById.set(id, h);
  return {
    id: spec.id,
    name: spec.name,
    pitch: spec.pitch,
    category: spec.category,
    online: spec.online,
    local: spec.local,
    version: spec.version,
    defaults,
    def,
    defs,
    defIds: defs.map((d) => d.id),
    variants: spec.variants ?? [],
    aliases: Object.keys(spec.aliases ?? {}),
    packs: spec.packs ?? {},
    sharedCards: !!spec.sharedAnswers,
    parseOptions,
    build: spec.build,
    resolve(input, content) {
      let p = parseOptions(input);
      if (!p.ok) return p;
      // Nobody picked a pack, and the usual one is off (a cafe can hide it): the first one that is on.
      if (content && isContentGame(spec.id) && !(isRecord(input) && input.pack !== undefined) && !content[spec.packOf?.(p.options) ?? '']) {
        const first = packsFor(spec.id, content)[0];
        if (first) p = parseOptions({ ...p.options, ...packChoice(first.id) });
        if (!p.ok) return p;
      }
      const packId = spec.packOf?.(p.options);
      let src: PackSource | undefined;
      if (packId !== undefined && content && isContentGame(spec.id)) {
        const c = content[packId];
        if (c?.game !== spec.id) return { ok: false, error: `That ${spec.name} pack is switched off or gone. Pick another.` };
        const problem = packProblem(c);
        if (problem) return { ok: false, error: problem };
        src = { id: packId, pack: toPack(c) };
      } else if (packId !== undefined && !spec.packs?.[packId]) return { ok: false, error: `That ${spec.name} pack isn't on this phone yet. Go online once to load it.` };
      const built = spec.build(p.options, src);
      // The text travels with the game, so every phone shows the same items.
      const def: GameDef = src && built.deck.base === 'text' ? { ...built, deck: { ...built.deck, text: { prompts: src.pack.prompts, answers: src.pack.answers } } } : built;
      return { ok: true, options: p.options, def, sharedAnswers: spec.sharedAnswers?.(p.options) ?? null };
    },
    packOf: (o) => spec.packOf?.(o) ?? null,
    aliasOptions: (id) => ({ ...spec.aliases?.[id] }),
    legacyParams: (q) => spec.legacyParams?.(q) ?? {},
    legacyPrefs: (old) => spec.legacyPrefs?.(old) ?? {},
    help(defId) {
      const h = helpById.get(defId);
      if (!h) throw new Error(`${spec.name} has no instructions for "${defId}"`);
      return h;
    },
    helps: [...new Set(helpById.values())],
  };
}

const none = z.strictObject({});
/** A pack added in /admin (or a built-in one by id); unset = the pack the game's other options name. */
const pack = z.string().regex(/^[a-z0-9-]{1,64}$/).optional();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A nested object from old saved prefs, or nothing. */
const sub = (v: unknown) => (isRecord(v) ? v : {});
/** One old saved value under a new key, if it was there. */
const one = (key: string, v: unknown) => (v === undefined ? {} : { [key]: v });
/** Old shared-link parameters: only the ones present, so the rest keep their defaults. */
const params = (q: LinkParams, map: Record<string, [string, (v: string) => unknown]>) =>
  Object.fromEntries(Object.entries(map).flatMap(([param, [key, read]]) => (q.has(param) ? [[key, read(q.get(param)!)]] : [])));
const variantIds = LAST_CARD_VARIANTS.map((v) => v.id);

export const GAMES = [
  defineGame({
    id: 'scat',
    help: HELP.scat,
    name: 'Scat',
    pitch: 'Three cards, one suit, as close to 31 as you dare.',
    category: 'cards',
    online: true,
    local: false, // hands are secret, and pass-and-play has no cover between two players' cards
    options: z.strictObject({ lives: z.number().int().min(1).max(5).default(3) }),
    build: ({ lives }) => scatDef(lives),
    version: 1,
  }),
  defineGame({
    id: 'bluff',
    help: HELP.bluff,
    name: 'Bluff',
    pitch: 'Lie with a straight face. Catch the liars.',
    category: 'cards',
    online: true,
    local: true,
    options: none,
    build: () => bluff,
    version: 1,
  }),
  defineGame({
    id: 'cabo',
    help: HELP.cabo,
    name: 'Cabo',
    pitch: 'Remember your cards. Swap high for low. Call Cabo!',
    category: 'cards',
    online: true,
    local: false, // face-down cards you peek at need one phone each
    options: z.strictObject({ cards: z.union([z.literal(4), z.literal(6)]).default(4), easy: z.boolean().default(false) }),
    build: (o) => caboDef(o),
    version: 1,
  }),
  defineGame({
    id: 'kaali-teeri',
    help: HELP.kaaliTeeri,
    name: 'Kaali Teeri',
    pitch: 'Bid, pick trump, find your secret partners.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({
      decks: z.union([z.literal(1), z.literal(2)]).default(1),
      rounds: z.number().int().min(1).max(50).default(5),
      /** Partner cards the bid winner calls; 0 = by player count. */
      partners: z.number().int().min(0).max(3).default(0),
    }),
    build: ({ decks, rounds, partners }) => kaaliTeeriDef({ decks, rounds, ...(partners ? { partners } : {}) }),
    legacyParams: (q) => params(q, { d: ['decks', Number], r: ['rounds', Number] }),
    legacyPrefs: (old) => ({ decks: old.decks, rounds: old.rounds, partners: old.partners ?? 0 }),
    version: 1,
  }),
  defineGame({
    id: 'elevens',
    help: HELP.elevens,
    name: 'Elevens',
    pitch: 'Make 11 and grab the cards. Jacks sweep the table.',
    category: 'cards',
    online: true,
    local: true, // the next hand shows only once its owner taps their name, as in the other card games
    options: z.strictObject({}),
    build: () => elevens,
    version: 1,
  }),
  defineGame({
    id: 'judgement',
    help: HELP.judgement,
    name: 'Judgement',
    pitch: 'Call your tricks exactly. Not one more.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({
      rounds: z.enum(['taash', 'down', 'downUp']).default('taash'),
      maxCards: z.number().int().min(3).max(13).default(7),
      scoring: z.enum(['taash', 'tenPlusBid']).default('taash'),
    }),
    build: (o) => judgementDef(o),
    legacyParams: (q) => params(q, { rounds: ['rounds', String], max: ['maxCards', Number], scoring: ['scoring', String] }),
    legacyPrefs: (old) => sub(old.jd),
    version: 1,
  }),
  defineGame({
    id: 'hearts',
    help: HELP.hearts,
    name: 'Hearts',
    pitch: 'Dodge the hearts. Never take the Queen of spades.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({ target: z.union([z.literal(50), z.literal(100)]).default(100) }),
    build: ({ target }) => heartsDef(target),
    version: 1,
  }),
  defineGame({
    id: 'spades',
    help: HELP.spades,
    name: 'Spades',
    pitch: 'Partners bid together. Spades always win.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({ target: z.union([z.literal(300), z.literal(500)]).default(500) }),
    build: ({ target }) => spadesDef(target),
    version: 1,
  }),
  defineGame({
    id: 'go-boom',
    help: HELP.goBoom,
    name: 'Go Boom',
    pitch: 'Match the first card. Empty your hand. Boom.',
    category: 'cards',
    online: true,
    local: true, // like the other card games: the phone shows only the hand of the player it was passed to
    options: z.strictObject({}),
    build: () => goBoom,
    version: 1,
  }),
  defineGame({
    id: 'german-whist',
    help: HELP.germanWhist,
    name: 'German Whist',
    pitch: 'Two players. Win the cards, then win with them.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({}),
    build: () => germanWhist,
    version: 1,
  }),
  defineGame({
    id: 'speed',
    help: HELP.speed,
    name: 'Speed',
    pitch: 'No turns. Race to play all your cards first.',
    category: 'cards',
    online: true,
    local: false, // hands are secret, and both play at once
    options: z.strictObject({}),
    build: () => speed,
    version: 1,
  }),
  defineGame({
    id: 'golf',
    help: HELP.golf,
    name: 'Golf',
    pitch: 'Six hidden cards. Swap them low. Lowest score wins.',
    category: 'cards',
    online: true,
    local: true, // nobody knows a face-down card, so one phone keeps no secrets
    options: z.strictObject({}),
    build: () => golf,
    version: 1,
  }),
  defineGame({
    id: 'ten-rush',
    help: HELP.tenRush,
    name: 'Ten Rush',
    pitch: 'No turns. Spot pairs that match or make 10. Fastest hands win.',
    category: 'cards',
    online: true,
    local: false, // both play at once, each on their own phone
    options: z.strictObject({}),
    build: () => tenRush,
    version: 1,
  }),
  defineGame({
    id: 'land-grab',
    help: HELP.landGrab,
    name: 'Land Grab',
    pitch: 'Collect streets, charge rent, steal sets. Three full sets win.',
    category: 'cards',
    online: true,
    local: false, // hands are secret, and anyone may have to answer on anyone's turn
    options: z.strictObject({}),
    build: () => landGrab,
    version: 1,
  }),
  defineGame({
    id: 'land-grab-cut-throat',
    help: HELP.landGrabCutThroat,
    name: 'Land Grab: Cut Throat',
    pitch: 'The mean one. Bank raids, evictions and IOUs.',
    category: 'cards',
    online: true,
    local: false,
    options: z.strictObject({}),
    build: () => landGrabCutThroat,
    version: 1,
  }),
  defineGame({
    id: 'four-in-a-row',
    help: HELP.four,
    name: 'Four in a Row',
    pitch: 'Drop your discs. Line up four first.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ wins: z.number().int().min(1).max(5).default(2) }),
    build: ({ wins }) => fourDef(wins),
    version: 1,
  }),
  defineGame({
    id: 'goose',
    help: HELP.goose,
    name: 'Goose',
    pitch: 'Two dice, 63 squares. Geese help, the well does not.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({}),
    build: () => gooseDef,
    version: 1,
  }),
  defineGame({
    id: 'bagh-chal',
    help: HELP.baghChal,
    name: 'Bagh Chal',
    pitch: '4 tigers hunt 20 goats. Eat five, or get trapped.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ games: z.number().int().min(1).max(2).default(2) }),
    build: ({ games }) => baghChalDef(games),
    version: 1,
  }),
  defineGame({
    id: 'reversi',
    help: HELP.reversi,
    name: 'Reversi',
    pitch: 'Catch a line of discs and they all change sides.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ start: z.enum(['standard', 'london']).default('standard') }),
    build: ({ start }) => reversiDef(start === 'london'),
    version: 1,
  }),
  defineGame({
    id: 'latrunculi',
    help: HELP.latrunculi,
    name: 'Latrunculi',
    pitch: 'A Roman war game. Trap their soldiers between yours.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ simple: z.boolean().default(false) }),
    build: ({ simple }) => latrunculiDef(simple),
    version: 1,
  }),
  defineGame({
    id: 'sea-battle',
    help: HELP.seaBattle,
    name: 'Sea Battle',
    pitch: 'Hide five ships. Find theirs first.',
    category: 'party',
    online: true,
    local: false, // the fleets are secret
    options: z.strictObject({ salvo: z.boolean().default(false) }),
    build: ({ salvo }) => seaBattleDef(salvo),
    version: 1,
  }),
  defineGame({
    id: 'kriegsspiel',
    help: HELP.kriegsspiel,
    name: 'Kriegsspiel',
    pitch: 'Command an army. The enemy is somewhere in the fog.',
    category: 'party',
    online: true,
    local: false, // the armies are secret
    options: z.strictObject({}),
    build: () => kriegsspielDef,
    version: 1,
  }),
  defineGame({
    id: 'who-is-it',
    help: HELP.whoIsIt,
    name: 'Who Is It?',
    pitch: 'One secret face each. Ask, rule out, name them.',
    category: 'party',
    online: true,
    local: false, // the faces are secret
    options: z.strictObject({ wins: z.number().int().min(1).max(5).default(1) }),
    build: ({ wins }) => whoIsItDef(wins),
    version: 1,
  }),
  defineGame({
    id: 'mansion-of-happiness',
    help: HELP.mansion,
    name: 'The Mansion of Happiness',
    pitch: 'Race for the Mansion. Mind your manners.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({}),
    build: () => mansionDef,
    version: 1,
  }),
  defineGame({
    id: 'same-same',
    help: HELP.sameSame,
    name: 'Same Same',
    pitch: 'Two cards, one matching picture. Tap it before they do.',
    category: 'party',
    online: true,
    local: false, // everyone taps at once
    options: z.strictObject({ length: z.enum(['short', 'full']).default('short') }),
    build: ({ length }) => sameSameDef(length),
    version: 1,
  }),
  defineGame({
    id: LAST_CARD,
    help: HELP.colourClassic,
    name: 'Last Card',
    pitch: 'Match colour or number. Empty your hand first.',
    category: 'cards',
    online: true,
    local: true,
    options: z.strictObject({ variant: z.enum(variantIds).default('classic') }),
    build: ({ variant }) => lastCardDef(variant),
    variants: LAST_CARD_VARIANTS,
    variantHelp: { classic: 'inherit', stack: HELP.colourStack, draw: HELP.colourDraw, 'seven-zero': HELP.colourSevenZero, liar: HELP.colourLiar, cards: HELP.lastCard },
    oldDefHelp: { 'last-card-stack': HELP.lastCardStack, 'last-card-draw': HELP.lastCardDraw },
    aliases: { 'last-card': { variant: 'cards' }, 'last-card-stack': { variant: 'stack' }, 'last-card-draw': { variant: 'draw' } },
    legacyParams: (q) => params(q, { v: ['variant', String] }),
    legacyPrefs: (old) => one('variant', old.lc),
    version: 1,
  }),
  defineGame({
    id: 'fill-blank',
    help: HELP.fillBlank,
    name: 'Fill the Blank',
    pitch: 'Fill in the blank. Funniest card wins.',
    category: 'party',
    online: true,
    local: false, // everyone holds a secret hand at once
    options: z.strictObject({
      pack: z.string().regex(/^[a-z0-9-]{1,64}$/).default('family'),
      target: z.number().int().min(1).max(50).default(7),
      vote: z.boolean().default(false),
      rando: z.boolean().default(false),
      answers: z.enum(['pack', 'shared', 'both']).default('pack'),
    }),
    build: ({ answers: _answers, ...o }, src) => fillBlankDef(o, src),
    packOf: (o) => o.pack,
    sharedAnswers: (o) => o.answers,
    legacyPrefs: (old) => sub(old.fb),
    packs: PACKS,
    version: 1,
  }),
  defineGame({
    id: 'truth-or-dare',
    help: HELP.truthOrDare,
    name: 'Truth or Dare',
    pitch: 'Spin the bottle. Truth or dare? Adults only.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ mode: z.enum(['couples', 'singles']).default('couples'), pack }),
    build: ({ mode }, src) => truthOrDareDef(mode, src),
    packOf: (o) => o.pack ?? `tod-${o.mode}`,
    legacyPrefs: (old) => one('mode', old.tod),
    packs: TOD_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'never-have-i-ever',
    help: HELP.neverHaveIEver,
    name: 'Never Have I Ever',
    pitch: 'I have or I have not? Everyone answers, then all is revealed.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ mode: z.enum(['mild', 'spicy']).default('mild'), pack }),
    build: ({ mode }, src) => neverHaveIEverDef(mode, src),
    packOf: (o) => o.pack ?? `nhie-${o.mode}`,
    legacyPrefs: (old) => one('mode', old.nhie),
    packs: NHIE_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'would-you-rather',
    help: HELP.wouldYouRather,
    name: 'Would You Rather',
    pitch: 'This or that? Everyone picks in secret, then the debate starts.',
    category: 'party',
    online: true,
    local: true,
    options: z.strictObject({ pack }),
    build: (_o, src) => wouldYouRatherDef(src),
    packOf: (o) => o.pack ?? 'wyr-party',
    packs: WYR_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'forehead',
    help: HELP.forehead,
    name: 'Forehead',
    pitch: 'Everyone sees the word but you. Guess it before time runs out.',
    category: 'party',
    online: true,
    local: false, // the word must stay off the guesser's phone
    options: z.strictObject({ rounds: z.number().int().min(1).max(5).default(2), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ rounds, timer }, src) => foreheadDef(rounds, FOREHEAD_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'forehead-mixed',
    packs: FOREHEAD_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'charades',
    help: HELP.charades,
    name: 'Charades',
    pitch: 'Two teams, no talking. Act it out before the clock runs out.',
    category: 'party',
    online: true,
    local: false, // the word must stay off the actor's teammates' phones
    options: z.strictObject({ rounds: z.number().int().min(1).max(5).default(1), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ rounds, timer }, src) => charadesDef(rounds, CHARADES_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'charades-mixed',
    packs: CHARADES_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'secret-word',
    help: HELP.secretWord,
    name: 'Secret Word',
    pitch: 'Describe the word. Don’t say the forbidden ones, or the other team buzzes.',
    category: 'party',
    online: true,
    local: false, // the card must stay off the describer's teammates' phones
    options: z.strictObject({ rounds: z.number().int().min(1).max(5).default(1), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ rounds, timer }, src) => secretWordDef(rounds, CHARADES_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'secret-word-mixed',
    packs: SECRET_WORD_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'fishbowl',
    help: HELP.fishbowl,
    name: 'Fishbowl',
    pitch: 'Same words, three rounds: describe, one word, then act.',
    category: 'party',
    online: true,
    local: false, // the word must stay off the player's teammates' phones
    options: z.strictObject({ words: z.number().int().min(2).max(8).default(4), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ words, timer }, src) => fishbowlDef(words, CHARADES_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'fishbowl-words',
    packs: { 'fishbowl-words': FOREHEAD_PACKS['forehead-mixed']! },
    version: 1,
  }),
  defineGame({
    id: 'draw-guess',
    help: HELP.drawGuess,
    name: 'Draw & Guess',
    pitch: 'Draw it on your phone. Everyone guesses live on theirs.',
    category: 'party',
    online: true,
    local: false, // the word stays on the drawer's phone; the drawing goes to everyone else's
    options: z.strictObject({ rounds: z.number().int().min(1).max(3).default(1), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ rounds, timer }, src) => drawGuessDef(rounds, DRAW_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'draw-words',
    packs: { 'draw-words': FOREHEAD_PACKS['forehead-mixed']! },
    version: 1,
  }),
  defineGame({
    id: 'name-place-animal-thing',
    help: HELP.nameplace,
    name: 'Name Place Animal Thing',
    pitch: 'One letter, four categories, one clock. Original answers score double.',
    category: 'party',
    online: true,
    local: false, // everyone writes at once, in secret
    options: z.strictObject({
      mode: z.enum(['classic', 'categories']).default('classic'),
      rounds: z.number().int().min(3).max(15).default(5),
      timer: z.enum(['short', 'normal', 'long']).default('normal'),
      pack,
    }),
    build: ({ mode, rounds, timer }, src) => nameplaceDef(mode, rounds, NPAT_SECONDS[timer], src),
    packOf: (o) => o.pack ?? `npat-${o.mode}`,
    packs: NPAT_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'hot-seat',
    help: HELP.hotSeat,
    name: 'Hot Seat',
    pitch: 'You pick in secret. Everyone guesses. Who knows you best?',
    category: 'party',
    online: true,
    local: false, // picks and guesses are secret
    options: z.strictObject({ rounds: z.number().int().min(1).max(5).default(2), pack }),
    build: ({ rounds }, src) => hotSeatDef(rounds, src),
    packOf: (o) => o.pack ?? 'hotseat-questions',
    packs: { 'hotseat-questions': WYR_PACKS['wyr-party']! },
    version: 1,
  }),
  defineGame({
    id: 'two-truths',
    help: HELP.twoTruths,
    name: 'Two Truths and a Lie',
    pitch: 'Two facts, one fib. Spot everyone’s lie, and hide yours.',
    category: 'party',
    online: true,
    local: false, // statements, lies and votes are secret
    options: z.strictObject({ timer: z.enum(['short', 'normal', 'long']).default('normal') }),
    build: ({ timer }) => twoTruthsDef(TWO_TRUTHS_SECONDS[timer]),
    packs: {},
    version: 1,
  }),
  defineGame({
    id: 'trivia',
    help: HELP.trivia,
    name: 'Team Trivia',
    pitch: 'Quiz night on your phones. Fastest fingers, sharpest minds.',
    category: 'party',
    online: true,
    local: false, // answers are secret until all are in
    options: z.strictObject({ rounds: z.number().int().min(5).max(30).default(10), timer: z.enum(['short', 'normal', 'long']).default('normal'), pack }),
    build: ({ rounds, timer }, src) => triviaDef(rounds, TRIVIA_SECONDS[timer], src),
    packOf: (o) => o.pack ?? 'trivia-general',
    packs: TRIVIA_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'most-likely-to',
    help: HELP.mostLikelyTo,
    name: 'Most Likely To',
    pitch: 'Who is most likely to…? Everyone votes in secret, then the truth comes out.',
    category: 'party',
    online: true,
    local: false, // secret votes need one phone each
    options: z.strictObject({ rounds: z.number().int().min(3).max(30).default(10), pack }),
    build: ({ rounds }, src) => mostLikelyToDef(rounds, src),
    packOf: (o) => o.pack ?? 'mlt-party',
    packs: MLT_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'imposter',
    help: HELP.imposter,
    name: 'Imposter',
    pitch: 'Everyone gets the word. Almost everyone. Find who’s faking it.',
    category: 'party',
    online: true,
    local: true, // one phone works: it is passed round, and each word stays covered until its owner looks
    options: z.strictObject({
      imposters: z.number().int().min(0).max(6).default(1),
      white: z.number().int().min(0).max(3).default(0),
      rounds: z.number().int().min(1).max(10).default(5),
      seconds: z.union([z.literal(90), z.literal(180), z.literal(360)]).default(180),
      hints: z.boolean().default(true),
      pack,
    }),
    // Before the packs have loaded from the server (offline), the picked one is still the one that plays.
    build: ({ pack: id = '', ...o }, src) => imposterDef(o, src ?? (IMPOSTER_PACKS[id] && { id, pack: IMPOSTER_PACKS[id] })),
    packOf: (o) => o.pack ?? 'imposter-mixed',
    packs: IMPOSTER_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'the-lobbyist',
    help: HELP.theLobbyist,
    name: 'The Lobbyist',
    pitch: 'Yes or no? Now argue about it. One of you is faking their side.',
    category: 'party',
    online: true,
    local: false, // secret answers, sides and votes need one phone each
    options: z.strictObject({ rounds: z.number().int().min(1).max(20).default(5), minutes: z.number().int().min(1).max(5).default(2), pack }),
    build: ({ rounds, minutes }, src) => lobbyistDef(rounds, minutes, src),
    packOf: (o) => o.pack ?? 'lobbyist-questions',
    packs: LOBBYIST_PACKS,
    version: 1,
  }),
  defineGame({
    id: 'mafia',
    help: HELP.mafia,
    name: 'Mafia',
    pitch: 'Secret roles. Kill by night, vote by day. Find the mafia.',
    category: 'party',
    online: true,
    local: false, // secret roles need one phone each
    options: z.strictObject({
      mafia: z.number().int().min(1).max(6).default(1),
      police: z.number().int().min(0).max(4).default(1),
      doctor: z.number().int().min(0).max(4).default(1),
    }),
    build: (o) => mafiaDef(o),
    legacyPrefs: (old) => sub(old.mafia),
    version: 1,
  }),
  defineGame({
    id: 'housie',
    help: HELP.housie,
    name: 'Housie',
    pitch: 'Tambola: the host calls, you mark your ticket. Shout when you win!',
    category: 'party',
    online: true,
    local: false, // each ticket stays on its own phone
    options: z.strictObject({ variant: z.enum(['housie', 'bingo']).default('housie') }),
    build: ({ variant }) => (variant === 'bingo' ? bingo : housie),
    version: 1,
  }),
  defineGame({
    id: 'klondike',
    help: HELP.solitaire,
    name: 'Solitaire',
    pitch: 'Classic patience: just you and the deck.',
    category: 'solo',
    online: false, // one player: nothing to share
    local: true,
    options: z.strictObject({ level: z.enum(['easy', 'medium', 'hard']).default('easy') }),
    build: ({ level }) => klondikeDef(level),
    version: 2,
  }),
] as const;

export type AnyGame = (typeof GAMES)[number];
export type GameId = AnyGame['id'];
/** The options type of game `Id`. */
export type OptionsOf<Id extends GameId> = Extract<AnyGame, { id: Id }>['defaults'];
/** Every game as the erased type, for lists and lookups. */
export const ALL_GAMES: readonly Game<GameId>[] = GAMES;

/** A game by its id or one of its old ids (aliases), with the options an alias stands for. */
export function findGame(id: string): { game: Game<GameId>; aliasOptions: Record<string, unknown> } | null {
  const game = ALL_GAMES.find((g) => g.id === id) ?? ALL_GAMES.find((g) => g.aliases.includes(id));
  return game ? { game, aliasOptions: game.id === id ? {} : game.aliasOptions(id) } : null;
}

/** Games taken out. Phones and accounts still hold results of them: those keep counting and keep their names. */
const RETIRED = new Map([['teen-patti', 'Teen Patti'], ['rummy-13', '13-card Rummy']]);
/** A game's name for a stored result, a game taken out included. Null = never a game. */
export const nameOfGame = (id: string): string | null => findGame(id)?.game.name ?? RETIRED.get(id) ?? null;

/** The game a definition belongs to (by its id: the game's own, a variation's, or an old one). Null = not a registered game. */
export const gameOfDef = (defId: string): Game<GameId> | null => ALL_GAMES.find((g) => g.defIds.includes(defId) || g.id === defId || g.aliases.includes(defId)) ?? null;

export type Resolution = Result<{ game: Game<GameId>; options: unknown; def: GameDef; sharedAnswers: AnswerMode | null }>;

/**
 * The one way to turn a game id plus options into a definition (room creation on the server, Create, pass-and-play,
 * shared links, saved preferences). Unknown ids, games not playable in `mode`, and invalid options are errors: nothing
 * falls back to another game.
 */
export function resolveGame(id: string, input: unknown, mode: PlayMode, content?: Content): Resolution {
  const found = findGame(id);
  if (!found) return { ok: false, error: `Unknown game "${id}".` };
  const { game, aliasOptions } = found;
  if (mode === 'online' && !game.online) return { ok: false, error: `${game.name} can't be played online.` };
  if (mode === 'local' && !game.local) return { ok: false, error: `${game.name} needs everyone on their own phone.` };
  if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) return { ok: false, error: `Invalid ${game.name} options.` };
  const r = game.resolve({ ...aliasOptions, ...input }, content);
  return r.ok ? { ok: true, game, options: r.options, def: r.def, sharedAnswers: r.sharedAnswers } : r;
}

/** Options as a shared-link parameter (`o=`). */
export const optionsParam = (options: unknown) => JSON.stringify(options);

/** The options a shared link carries: `o=` JSON, else the game's old parameters, else none (defaults). */
export function linkOptions(game: Game, q: LinkParams): Result<{ input: Record<string, unknown> }> {
  const raw = q.get('o');
  if (raw === null) return { ok: true, input: game.legacyParams(q) };
  try {
    const input: unknown = JSON.parse(raw);
    if (typeof input === 'object' && input !== null && !Array.isArray(input)) return { ok: true, input: { ...input } };
  } catch {}
  return { ok: false, error: `This link's ${game.name} options are unreadable.` };
}

/**
 * Help for a definition: a registered game's (its variation's own text when it has one); for a custom definition, a
 * minimal sheet from its own notes, or null.
 */
export function rulesFor(def: Pick<GameDef, 'id' | 'notes'>): HowToPlay | null {
  const game = gameOfDef(def.id);
  if (game) return game.help(def.id);
  if (!def.notes?.length) return null;
  return { summary: def.notes[0]!, goal: '', onScreen: [], onYourTurn: def.notes, winning: [], appChecks: 'The app does not check the rules. Play the way your group agrees.', variations: [], zones: {} };
}

/** The text pack a definition's deck names, from its game's declared packs. Null = not a text deck, or the pack is not registered. */
export function packFor(def: GameDef): Pack | null {
  if (def.deck.base !== 'text') return null;
  return gameOfDef(def.id)?.packs[def.deck.pack] ?? null;
}

/** A registered game's definition by id: its default one or a variation's. Null for custom definitions. */
export const knownDef = (defId: string): GameDef | null => ALL_GAMES.flatMap((g) => g.defs).find((d) => d.id === defId) ?? null;

/** Built-in definitions with default options, in picker order. */
export const templates: GameDef[] = ALL_GAMES.map((g) => g.def);

/** A game with its own options type, by id (for code written per game, such as each game's options UI). */
export const gameById = <Id extends GameId>(id: Id) => GAMES.find((g): g is Extract<AnyGame, { id: Id }> => g.id === id)!;
