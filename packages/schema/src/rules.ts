import { z } from 'zod';
import { Rank, Suit } from './cards';

// Rule-block vocabulary v1: docs/rule-library/README.md "Vocabulary decision". Evaluated by packages/rules.
// Lives here (not in packages/rules) because rules depends on schema; defining it there would be a cycle.

const id = z.string().min(1);
const oneOrMany = <T extends z.ZodType>(t: T) => z.union([t, z.array(t).min(1)]);

/** A rank in rule text; "JOKER" names a joker. */
export const RuleRank = z.union([Rank, z.literal('JOKER')]);
export type RuleRank = z.infer<typeof RuleRank>;

export const Colour = z.enum(['red', 'black']);
export type Colour = z.infer<typeof Colour>;

/** Rank + suit without the copy suffix, e.g. "2C", "10H". */
export const CardCode = z.string().regex(/^(A|[2-9]|10|J|Q|K)[SHDC]$/, 'bad card code');

export const CardFilter = z.strictObject({
  rank: oneOrMany(RuleRank).optional(),
  suit: oneOrMany(Suit).optional(),
  colour: Colour.optional(),
});
export type CardFilter = z.infer<typeof CardFilter>;

/** Zone id(s); "x*" = every copy of a zone declared with `copies`. */
export const ZoneSel = oneOrMany(id);
export type ZoneSel = z.infer<typeof ZoneSel>;

const CounterSel = oneOrMany(id);

export const PlayerRef = z.union([
  z.enum(['self', 'owner', 'next', 'prev', 'others', 'opponents', 'trickWinner', 'claimer', 'challenger']),
  z.strictObject({ most: CounterSel }),
  z.strictObject({ least: CounterSel }),
  z.strictObject({ bestHand: z.strictObject({ zone: id, order: z.enum(['teenPatti', 'poker']) }) }),
]);
export type PlayerRef = z.infer<typeof PlayerRef>;

/** A zone in rule text: an id (an `each` zone means self's), "target", "played", or `{ zone, of }`. */
export const RuleZoneRef = z.union([id, z.strictObject({ zone: id, of: z.union([PlayerRef, z.literal('all')]) })]);
export type RuleZoneRef = z.infer<typeof RuleZoneRef>;

export const Op = z.enum(['eq', 'ne', 'lt', 'lte', 'gt', 'gte']);
export type Op = z.infer<typeof Op>;

/** Modifiers apply as min(value × times + plus, max). */
const mods = { times: z.number().optional(), plus: z.number().optional(), max: z.number().optional() };
export const Amount = z.union([
  z.number(),
  z.literal('round'),
  z.strictObject({ count: RuleZoneRef, where: CardFilter.optional(), ...mods }),
  z.strictObject({ sum: RuleZoneRef, where: CardFilter.optional(), ...mods }),
  z.strictObject({ deadwood: RuleZoneRef, ...mods }),
  z.strictObject({ counter: id, of: PlayerRef.optional(), ...mods }),
]);
export type Amount = z.infer<typeof Amount>;

export type MatchAttr = 'suit' | 'rank' | 'colour';
export type Cond =
  | { any: Cond[] }
  | { all: Cond[] }
  | { not: Cond }
  | { matchesTop: MatchAttr[]; zone?: RuleZoneRef }
  | { rank: RuleRank | RuleRank[] }
  | { suit: Suit | Suit[] }
  | { colour: Colour }
  | { rankVs: { cmp: 'higher' | 'lower' | 'next' | 'prev'; card?: 'top' | 'led'; zone?: RuleZoneRef } }
  | { followsSuit: true }
  | {
      forms: {
        of?: RuleZoneRef;
        groups: 'set' | 'run' | 'setOrRun';
        size?: number;
        minRuns?: number;
        minPureRuns?: number;
        maxDeadwood?: number;
      };
    }
  | { matchesClaim: true }
  | { cmp: [Amount, Op, Amount] };

const nonneg = z.number().int().nonnegative();
export const Cond: z.ZodType<Cond> = z.lazy(() =>
  z.union([
    z.strictObject({ any: z.array(Cond).min(1) }),
    z.strictObject({ all: z.array(Cond).min(1) }),
    z.strictObject({ not: Cond }),
    z.strictObject({ matchesTop: z.array(z.enum(['suit', 'rank', 'colour'])).min(1), zone: RuleZoneRef.optional() }),
    z.strictObject({ rank: oneOrMany(RuleRank) }),
    z.strictObject({ suit: oneOrMany(Suit) }),
    z.strictObject({ colour: Colour }),
    z.strictObject({
      rankVs: z.strictObject({
        cmp: z.enum(['higher', 'lower', 'next', 'prev']),
        card: z.enum(['top', 'led']).optional(),
        zone: RuleZoneRef.optional(),
      }),
    }),
    z.strictObject({ followsSuit: z.literal(true) }),
    z.strictObject({
      forms: z.strictObject({
        of: RuleZoneRef.optional(),
        groups: z.enum(['set', 'run', 'setOrRun']),
        size: z.number().int().min(2).optional(),
        minRuns: nonneg.optional(),
        minPureRuns: nonneg.optional(),
        maxDeadwood: z.number().nonnegative().optional(),
      }),
    }),
    z.strictObject({ matchesClaim: z.literal(true) }),
    z.strictObject({ cmp: z.tuple([Amount, Op, Amount]) }),
  ]),
);

export const Effect = z.union([
  z.strictObject({ skip: z.number().int().positive() }),
  z.strictObject({ reverse: z.literal(true) }),
  z.strictObject({ draw: z.number().int().positive(), who: PlayerRef.optional() }),
  z.strictObject({ chooseSuit: z.literal(true) }),
  z.strictObject({
    move: z.strictObject({
      from: RuleZoneRef,
      to: RuleZoneRef,
      count: z.union([z.number().int().positive(), z.literal('all')]),
      faceUp: z.boolean().optional(),
    }),
  }),
  z.strictObject({ points: z.strictObject({ who: PlayerRef, counter: id.optional(), add: Amount }) }),
  z.strictObject({ endRound: z.literal(true) }),
  z.strictObject({ win: PlayerRef }),
  z.strictObject({ endGame: PlayerRef }),
  z.strictObject({ endTrick: z.literal(true) }),
]);
export type Effect = z.infer<typeof Effect>;

/** `turnEnd` was dropped by F2 (no game used it). */
export const Trigger = z.enum(['played', 'turnStart', 'zoneEmpty', 'trickComplete', 'roundEnd', 'noLegalPlay', 'challenge']);
export type Trigger = z.infer<typeof Trigger>;

/** Block rejects the move, Warn allows and flags it (default), Note only displays. */
export const RuleMode = z.enum(['block', 'warn', 'note']);
export type RuleMode = z.infer<typeof RuleMode>;

const envelope = { id: id.optional(), mode: RuleMode.optional() };
/** One rule block: a legal-move check, a When/If/Then, or a Note players enforce. */
export const Rule = z.union([
  z.strictObject({ ...envelope, legal: Cond, zone: ZoneSel.optional() }),
  z.strictObject({
    ...envelope,
    when: Trigger,
    zone: ZoneSel.optional(),
    each: z.literal(true).optional(),
    if: Cond.optional(),
    then: z.union([Effect, z.array(Effect).min(1)]),
  }),
  z.strictObject({ ...envelope, note: z.string().min(1) }),
]);
export type Rule = z.infer<typeof Rule>;

/** Who picks trump in setup. */
export const SeatRef = z.union([z.enum(['dealer', 'afterDealer']), z.strictObject({ most: id })]);
export type SeatRef = z.infer<typeof SeatRef>;

/** Top-level card order: ace, custom ranks (high → low), trump, card values (first match wins), wild cards. */
export const CardOrder = z.strictObject({
  ace: z.enum(['high', 'low', 'both']).optional(),
  ranks: z.array(RuleRank).min(2).optional(),
  trump: z
    .union([
      Suit,
      z.literal('none'),
      z.literal('firstOffSuit'),
      z.strictObject({ rotate: z.array(z.union([Suit, z.literal('none')])).min(1) }),
      z.strictObject({ choose: SeatRef }),
    ])
    .optional(),
  values: z
    .strictObject({
      default: z.union([z.literal('face'), z.number()]).optional(),
      cards: z.array(CardFilter.extend({ value: z.number() })).optional(),
    })
    .optional(),
  wild: z.strictObject({ jokers: z.boolean().optional(), rankOf: id.optional() }).optional(),
});
export type CardOrder = z.infer<typeof CardOrder>;

export const TurnPatternName = z.enum(['free', 'draw-discard', 'play-or-draw', 'play-and-claim', 'trick', 'bet-round']);
export type TurnPatternName = z.infer<typeof TurnPatternName>;

/** Top-level `turn`: a pattern name, or `{ pattern, ...params }`. Param defaults live in packages/rules. */
export const TurnDef = z.union([
  TurnPatternName,
  z.discriminatedUnion('pattern', [
    z.strictObject({ pattern: z.literal('free') }),
    z.strictObject({ pattern: z.literal('draw-discard'), drawFrom: z.array(id).min(1).optional(), discardTo: z.array(id).min(1).optional() }),
    z.strictObject({ pattern: z.literal('play-or-draw'), playTo: id.optional(), drawFrom: id.optional() }),
    z.strictObject({
      pattern: z.literal('play-and-claim'),
      playTo: id.optional(),
      claim: z.literal('rank').optional(),
      maxCards: z.number().int().positive().optional(),
      sameClaim: z.boolean().optional(),
      clearTo: id.optional(),
    }),
    z.strictObject({
      pattern: z.literal('trick'),
      trickZone: id.optional(),
      wonZone: id.optional(),
      firstLead: z.union([z.literal('afterDealer'), z.strictObject({ holds: CardCode })]).optional(),
    }),
    z.strictObject({
      pattern: z.literal('bet-round'),
      pot: id.optional(),
      chips: id.optional(),
      boot: z.number().int().nonnegative().optional(),
      showAt: z.number().int().positive().optional(),
    }),
  ]),
]);
export type TurnDef = z.infer<typeof TurnDef>;
