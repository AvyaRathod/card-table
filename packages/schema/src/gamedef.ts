import { z } from 'zod';
import { Rank } from './cards';
import { CardOrder, Rule, SeatRef, TurnDef } from './rules';

/** Who may perform an action on a zone. `any` = any seat; `owner` = the seat owning an `each` zone (nobody for table zones); `gm` = the GM only. An omitted perm means `gm`. */
export const PermWho = z.enum(['any', 'owner', 'gm']);
export type PermWho = z.infer<typeof PermWho>;

/** Like PermWho, plus `top` = any seat, but only the top card. Used for `take`. */
export const TakeWho = z.enum(['any', 'top', 'owner', 'gm']);
export type TakeWho = z.infer<typeof TakeWho>;

/** Table rules for one zone (PRD "Permissions"). The GM passes every perm check; visibility still applies to the GM. */
export const ZonePerms = z.strictObject({
  take: TakeWho.optional(),
  put: PermWho.optional(),
  look: PermWho.optional(),
  shuffle: PermWho.optional(),
  reorder: PermWho.optional(),
});
export type ZonePerms = z.infer<typeof ZonePerms>;

/** Who sees card faces in a zone: nobody, the owning seat, everyone, or `top` (discard-style: only face-up cards are seen; cards moved in land face up unless the move says `faceUp: false`, so covered discards stay face up). A face-up card is seen by all regardless. */
export const Visibility = z.enum(['none', 'owner', 'all', 'top']);
export type Visibility = z.infer<typeof Visibility>;

/** A named pile. `owner: 'each'` means one instance per playing seat (addressed as `{zone, seat}`). */
export const ZoneDef = z.strictObject({
  /** No '@': zone instance keys are "<id>@<seat>". */
  id: z.string().min(1).regex(/^[^@]+$/, "zone id must not contain '@'"),
  owner: z.enum(['table', 'each']),
  layout: z.enum(['stack', 'fan', 'spread', 'grid']),
  visibility: Visibility,
  perms: ZonePerms,
  /** N identical piles: parsing expands this zone into ids `<id>1`…`<id>N` (rules may select them all as `<id>*`). */
  copies: z.number().int().positive().optional(),
});
export type ZoneDef = z.infer<typeof ZoneDef>;

/** Cards for setup steps. `faceUp` defaults to false. */
const Transfer = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  count: z.number().int().positive(),
  faceUp: z.boolean().optional(),
});

/** Deal count in `count` that means "until the deck runs out" (what `count: "all"` parses to). */
export const DEAL_ALL = Number.MAX_SAFE_INTEGER;

/**
 * Deal transfer. Input `count` may be a number, `"all"` or `{ byRound: number[] }`; it parses to a number
 * (round 1's count, or DEAL_ALL) plus `byRound`, so consumers that only know numeric counts keep working.
 */
const DealTransfer = Transfer.extend({
  count: z.union([z.number().int().positive(), z.literal('all'), z.strictObject({ byRound: z.array(z.number().int().positive()).min(1) })]),
  /** Cards per seat in round r = byRound[(r - 1) % length]. */
  byRound: z.array(z.number().int().positive()).min(1).optional(),
}).transform(({ count, ...t }) =>
  count === 'all' ? { ...t, count: DEAL_ALL } : typeof count === 'object' ? { ...t, count: count.byRound[0]!, byRound: count.byRound } : { ...t, count },
);

/** After this step, setup pauses until the given seat names trump (input form: a separate `{ chooseTrump }` step, hoisted onto the step before it). */
const pause = { chooseTrump: SeatRef.optional() };

/** One automatic step run at game start, in order. `deal` gives `count` cards round-robin to every playing seat's `to` zone; `move` moves `count` cards from the top of one table zone to another. */
export const SetupStep = z.union([
  z.strictObject({ shuffle: z.string().min(1), ...pause }),
  z.strictObject({ deal: DealTransfer, ...pause }),
  z.strictObject({ move: Transfer, ...pause }),
]);
export type SetupStep = z.infer<typeof SetupStep>;

const ChooseTrumpStep = z.strictObject({ chooseTrump: SeatRef });

/** Setup list; a standalone `{ chooseTrump }` step becomes the `chooseTrump` field of the step before it. */
const Setup = z.array(z.union([SetupStep, ChooseTrumpStep])).transform((steps, ctx) => {
  const out: SetupStep[] = [];
  steps.forEach((s, i) => {
    if ('shuffle' in s || 'deal' in s || 'move' in s) return void out.push(s);
    const prev = out[out.length - 1];
    if (!prev) ctx.issues.push({ code: 'custom', message: 'chooseTrump must follow another setup step', input: s, path: [i] });
    else out[out.length - 1] = { ...prev, chooseTrump: s.chooseTrump };
  });
  return out;
});

/** Expand `copies` into numbered zones. */
const Zones = z
  .array(ZoneDef)
  .min(1)
  .transform((zs) => zs.flatMap(({ copies, ...z }) => (copies ? Array.from({ length: copies }, (_, i) => ({ ...z, id: `${z.id}${i + 1}` })) : [z])));

/** A number on the table (chips, score, pot), shared (`table`) or one per playing seat (`each`). */
export const CounterDef = z.strictObject({
  id: z.string().min(1),
  /** `team` = one per team (needs GameDef.teams). */
  owner: z.enum(['table', 'each', 'team']),
  initial: z.number().int(),
});
export type CounterDef = z.infer<typeof CounterDef>;

/** The deck in play. `copies` = number of standard 52 sets; `jokers` = total jokers (not per copy). All cards start face down in the first `table` zone listed. */
const Standard52 = z.strictObject({
  base: z.literal('standard52'),
  copies: z.number().int().positive().default(1),
  jokers: z.number().int().nonnegative().default(0),
  removeRanks: z.array(Rank).optional(),
  /** Drop the lowest cards (2♣ 2♦ 2♥ 2♠, then 3s…) so the deck splits evenly among the players (Kaali Teeri with 5–8 players). */
  dealEvenly: z.boolean().optional(),
});

/** Limits on the host's own answer cards (TextDeck.customAnswers). */
export const MAX_CUSTOM_LEN = 150;
export const MAX_CUSTOM_CARDS = 1000;
/** One custom answer card's text (plain text, rendered escaped). */
export const CardText = z.string().trim().min(1).max(MAX_CUSTOM_LEN);
/** No two cards the same, ignoring case. */
export const uniqueCards = (a: string[]) => new Set(a.map((t) => t.toLowerCase())).size === a.length;
/** Server /cards bodies: POST one card or many, PATCH one card's text. */
export const AddCards = z.union([z.strictObject({ text: CardText }), z.strictObject({ texts: z.array(CardText).min(1).max(MAX_CUSTOM_CARDS) })]);
export const EditCard = z.strictObject({ text: CardText });

/**
 * Text cards for fill-in-the-blank games: answers A0…A(answers-1) at the bottom, then prompts P0…, on top (so a setup
 * `move` of `prompts.length` cards splits them off). `prompts[i]` = blanks on prompt i (1 or 2). Card text lives in
 * the named pack (packages/templates), or in `text` when the game was built from the database's copy of the pack
 * (prompt n = text.prompts[n], answer n = text.answers[n]); `customAnswers`: the shared answer cards (snapshotted at
 * room creation), which are the last `customAnswers.length` answers (the ids before them are the pack's).
 */
const TextDeck = z.strictObject({
  base: z.literal('text'),
  pack: z.string().min(1),
  prompts: z.array(z.number().int().min(1).max(2)).min(1),
  answers: z.number().int().positive(),
  customAnswers: z.array(CardText).max(MAX_CUSTOM_CARDS).refine(uniqueCards, 'duplicate custom answer').optional(),
  text: z.strictObject({ prompts: z.array(z.string().max(300)), answers: z.array(z.string().max(300)) }).optional(),
});

/**
 * Colour cards for the Last Card family (an original deck): 4 colours (Teal, Rose, Saffron, Plum) × two each of 0–9,
 * Skip, Reverse and Draw Two, plus 4 Wild and 4 Wild Draw Four: 112 cards. Ids in schema/cards.ts.
 */
const ColourDeck = z.strictObject({ base: z.literal('colour') });

/** The Land Grab decks (./land): 106 cards, or 115 for Cut Throat. */
const LandDeck = z.strictObject({ base: z.literal('land'), edition: z.enum(['classic', 'cutthroat']) });

/** The 57 Same Same cards, `S0#0`…`S56#0` (their symbols: packages/rules sameSymbols). */
const SameDeck = z.strictObject({ base: z.literal('same') });

export const DeckDef = z.discriminatedUnion('base', [Standard52, TextDeck, ColourDeck, LandDeck, SameDeck]);
export type DeckDef = z.infer<typeof DeckDef>;

/** A whole game, version 1 (PRD "Game definition format"). Cross-references are checked in superRefine. */
export const GameDef = z
  .strictObject({
    schema: z.literal(1),
    id: z.string().min(1),
    name: z.string().min(1),
    players: z.strictObject({ min: z.number().int().positive(), max: z.number().int().positive() }),
    deck: DeckDef,
    zones: Zones,
    setup: Setup,
    turns: z.strictObject({ order: z.enum(['clockwise', 'counterclockwise']), enforce: z.boolean() }),
    /** Turn pattern: a name ("free", "draw-discard", ...) or `{ pattern, ...params }`; run by packages/rules. */
    turn: TurnDef.optional(),
    /** Partnerships: `opposite` = seats alternate teams in turn order (team1 = 1st, 3rd, ... playing seat). */
    teams: z.literal('opposite').optional(),
    counters: z.array(CounterDef),
    cardOrder: CardOrder.optional(),
    /** Rule blocks (vocabulary in ./rules), evaluated by packages/rules. */
    rules: z.array(Rule).optional(),
    /** Player-enforced rules the block library can't express, shown to everyone. */
    notes: z.array(z.string()).optional(),
    /**
     * Rules games: play this many rounds, scores adding up on the `score` counter (packages/rules recordRound). After
     * each round the scores show (phase `summary`) until the next deal; after the last the GM ends the game or plays
     * more. The create screen lets the GM change it.
     */
    rounds: z.number().int().positive().max(50).optional(),
  })
  .superRefine((def, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
    if (def.players.max < def.players.min) issue('players.max < players.min', ['players']);
    if (def.deck.base === 'text' && (def.deck.customAnswers?.length ?? 0) > def.deck.answers) issue('more custom answers than answers', ['deck', 'customAnswers']);
    const text = def.deck.base === 'text' ? def.deck.text : undefined;
    if (def.deck.base === 'text' && text && (text.prompts.length !== def.deck.prompts.length || text.answers.length !== def.deck.answers - (def.deck.customAnswers?.length ?? 0)))
      issue('text does not match the deck', ['deck', 'text']);

    const zones = new Map<string, ZoneDef>();
    def.zones.forEach((z, i) => {
      if (zones.has(z.id)) issue(`duplicate zone id "${z.id}"`, ['zones', i, 'id']);
      zones.set(z.id, z);
    });
    if (!def.zones.some((z) => z.owner === 'table')) issue('need at least one table zone (the deck starts there)', ['zones']);

    const ids = new Set<string>();
    def.counters.forEach((c, i) => {
      if (ids.has(c.id)) issue(`duplicate counter id "${c.id}"`, ['counters', i, 'id']);
      ids.add(c.id);
      if (c.owner === 'team' && !def.teams) issue(`counter "${c.id}" is owned by team but the game has no teams`, ['counters', i, 'owner']);
    });

    const ref = (id: string, owner: 'table' | 'each', path: (string | number)[]) => {
      const z = zones.get(id);
      if (!z) issue(`unknown zone "${id}"`, path);
      else if (z.owner !== owner) issue(`zone "${id}" must be a ${owner} zone`, path);
    };
    def.setup.forEach((s, i) => {
      if ('shuffle' in s) ref(s.shuffle, 'table', ['setup', i, 'shuffle']);
      else if ('deal' in s) {
        ref(s.deal.from, 'table', ['setup', i, 'deal', 'from']);
        ref(s.deal.to, 'each', ['setup', i, 'deal', 'to']);
      } else {
        ref(s.move.from, 'table', ['setup', i, 'move', 'from']);
        ref(s.move.to, 'table', ['setup', i, 'move', 'to']);
      }
    });
  });
export type GameDef = z.infer<typeof GameDef>;
