import { z } from 'zod';
import { Rank } from './cards';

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
});
export type ZoneDef = z.infer<typeof ZoneDef>;

/** Cards for setup steps. `faceUp` defaults to false. */
const Transfer = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  count: z.number().int().positive(),
  faceUp: z.boolean().optional(),
});

/** One automatic step run at game start, in order. `deal` gives `count` cards round-robin to every playing seat's `to` zone; `move` moves `count` cards from the top of one table zone to another. */
export const SetupStep = z.union([
  z.strictObject({ shuffle: z.string().min(1) }),
  z.strictObject({ deal: Transfer }),
  z.strictObject({ move: Transfer }),
]);
export type SetupStep = z.infer<typeof SetupStep>;

/** A number on the table (chips, score, pot), shared (`table`) or one per playing seat (`each`). */
export const CounterDef = z.strictObject({
  id: z.string().min(1),
  owner: z.enum(['table', 'each']),
  initial: z.number().int(),
});
export type CounterDef = z.infer<typeof CounterDef>;

/** The deck in play. `copies` = number of standard 52 sets; `jokers` = total jokers (not per copy). All cards start face down in the first `table` zone listed. */
export const DeckDef = z.strictObject({
  base: z.literal('standard52'),
  copies: z.number().int().positive(),
  jokers: z.number().int().nonnegative(),
  removeRanks: z.array(Rank).optional(),
});
export type DeckDef = z.infer<typeof DeckDef>;

/** A whole game, version 1 (PRD "Game definition format"). Cross-references are checked in superRefine. */
export const GameDef = z
  .strictObject({
    schema: z.literal(1),
    id: z.string().min(1),
    name: z.string().min(1),
    players: z.strictObject({ min: z.number().int().positive(), max: z.number().int().positive() }),
    deck: DeckDef,
    zones: z.array(ZoneDef).min(1),
    setup: z.array(SetupStep),
    turns: z.strictObject({ order: z.enum(['clockwise', 'counterclockwise']), enforce: z.boolean() }),
    /** Turn pattern id, e.g. "free", "draw-discard", "play-or-draw" (vocabulary owned by packages/rules). */
    turn: z.string().min(1).optional(),
    counters: z.array(CounterDef),
    /** Rule blocks; opaque until packages/rules defines the vocabulary. */
    rules: z.array(z.unknown()).optional(),
    /** Player-enforced rules the block library can't express, shown to everyone. */
    notes: z.array(z.string()).optional(),
  })
  .superRefine((def, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
    if (def.players.max < def.players.min) issue('players.max < players.min', ['players']);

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
