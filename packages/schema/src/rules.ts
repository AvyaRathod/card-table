import { z } from 'zod';
import { CardId, ColourRank, Rank, Suit } from './cards';

// Rule-block vocabulary v1: docs/rule-library/README.md "Vocabulary decision". Evaluated by packages/rules.
// Lives here (not in packages/rules) because rules depends on schema; defining it there would be a cycle.

const id = z.string().min(1);
const oneOrMany = <T extends z.ZodType>(t: T) => z.union([t, z.array(t).min(1)]);

/** A rank in rule text; "JOKER" names a joker; colour-deck symbols ("skip", "wild4", "0") name colour cards. */
export const RuleRank = z.union([Rank, z.literal('JOKER'), ColourRank]);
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
  /** Add n to a draw penalty for the next player: they stack the same rank on it (passing the total on) or draw it all and lose the turn. */
  z.strictObject({
    drawStack: z.number().int().positive(),
    /**
     * Wild Draw Four: no stacking; the next player may challenge instead of drawing. If the player held a card of the
     * colour in play they draw it; otherwise the challenger draws it + 2 and misses the turn.
     */
    challenge: z.literal(true).optional(),
  }),
  /** Seven-Zero 7: the player picks someone to swap hands with (prompt `swapHands`). */
  z.strictObject({ swapHands: z.literal(true) }),
  /** Seven-Zero 0: every hand moves one seat on in the direction of play. */
  z.strictObject({ passHands: z.literal(true) }),
  /** noLegalPlay: draw until a card can be played, then play it (the turn stays). */
  z.strictObject({ drawUntilPlayable: z.literal(true) }),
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

export const TurnPatternName = z.enum(['free', 'draw-discard', 'play-or-draw', 'play-and-claim', 'trick', 'bet-round', 'judge', 'spin', 'nhie', 'mafia', 'housie']);
export type TurnPatternName = z.infer<typeof TurnPatternName>;

/** Top-level `turn`: a pattern name, or `{ pattern, ...params }`. Param defaults live in packages/rules. */
export const TurnDef = z.union([
  TurnPatternName,
  z.discriminatedUnion('pattern', [
    z.strictObject({ pattern: z.literal('free') }),
    z.strictObject({ pattern: z.literal('draw-discard'), drawFrom: z.array(id).min(1).optional(), discardTo: z.array(id).min(1).optional() }),
    /**
     * `liar`: cards go down face down as "it matches"; anyone may call it (challenge window). Caught lying: the card
     * goes back and the player draws 2. Wrong call: the caller draws 2. Uncalled cards turn up and count as played.
     */
    z.strictObject({ pattern: z.literal('play-or-draw'), playTo: id.optional(), drawFrom: id.optional(), liar: z.boolean().optional() }),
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
      /**
       * Auction before play (Kaali Teeri): bid from `opening` up in `step`s (max = the deck's card points), the winner
       * picks trump and calls `partners` cards (default by player count: 4 → 1, 5–7 → 2, 8 → 3) and leads.
       */
      auction: z
        .strictObject({ opening: z.number().int().positive(), step: z.number().int().positive(), partners: z.number().int().positive().optional() })
        .optional(),
      /**
       * Exact trick bids before play (Judgement / Kachuful): from the seat after the dealer, each bids 0…cards, the dealer
       * last may not make the total equal the cards. Made exactly: `taash` 10 for 0 or 1, else 10 × bid; `tenPlusBid`
       * 10 + bid. Missed: 0. Added to the `score` counter; the game ends after the deal's `byRound` list.
       * `blindLast`: nobody sees their card until every bid is in, in the last round.
       */
      bids: z.strictObject({ scoring: z.enum(['taash', 'tenPlusBid']).optional(), blindLast: z.boolean().optional() }).optional(),
    }),
    /**
     * Fill-in-the-blank party game (text deck): a rotating judge shows a prompt, everyone else secretly submits answer
     * cards, the judge picks the best (anonymous) one and its owner scores. Fixed zones: answers, prompts, prompt,
     * submitted, usedAnswers, usedPrompts, hand. `vote`: no judge, everyone submits and votes (not for their own).
     * `rando`: a pretend player who submits random cards. First to `target` points wins.
     */
    z.strictObject({
      pattern: z.literal('judge'),
      target: z.number().int().min(1).max(50).optional(),
      vote: z.boolean().optional(),
      rando: z.boolean().optional(),
    }),
    /**
     * Spin the bottle (Truth or Dare, text deck: prompts = truths, answers = dares). The bottle's neck picks the asker,
     * its base the answerer; the answerer picks truth or dare, the asker secretly gets 5 options (their hand) and picks
     * one for everyone to see, then taps done. Fixed zones: dares, truths, usedDares, usedTruths, prompt, hand.
     */
    z.strictObject({ pattern: z.literal('spin') }),
    /**
     * Never Have I Ever (text deck: prompts = statements). Turns go round; the player whose turn it is secretly gets 5
     * options (their hand) and asks one; everyone answers I have / I have not; answers show once all are in.
     * Fixed zones: box, questions, used, prompt, hand.
     */
    z.strictObject({ pattern: z.literal('nhie') }),
    /**
     * Housie (tambola), on a text deck of 90 numbers (answer n = number n + 1) in fixed zones `bag` and `called`. The
     * app does the host's chores: random tickets, drawing numbers (shown only to the host, who calls them out) and
     * checking claims; players mark their own tickets by hand.
     */
    z.strictObject({ pattern: z.literal('housie') }),
    /** Mafia: the app deals secret roles (these counts, the rest civilians) and runs night (kill, suspect, save) and day (vote out) until a side wins. */
    z.strictObject({ pattern: z.literal('mafia'), mafia: z.number().int().min(1).max(6), police: z.number().int().min(0).max(4), doctor: z.number().int().min(0).max(4) }),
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

const seat = z.string().min(1);
/** Housie prizes. `full` = the next open full house (1st, 2nd, 3rd). */
export const HousiePrize = z.enum(['line1', 'line2', 'line3', 'corners', 'full']);
export type HousiePrize = z.infer<typeof HousiePrize>;

/**
 * Turn-pattern answers the engine has no intent for, sent as a ClientMsg `intent` like any other.
 * Valid only when the room's rules ask for them (packages/rules `allowedIntents`); otherwise rejected.
 */
export const RulesIntent = z.discriminatedUnion('type', [
  /** After an 8 (or any `chooseSuit` effect): the suit the next play must match. */
  z.strictObject({ type: z.literal('chooseSuit'), suit: Suit }),
  z.strictObject({ type: z.literal('chooseTrump'), suit: Suit }),
  /** play-and-claim: play these hand cards face down, claiming they are all `rank`. Liar's Last Card: one card, no rank ("it matches"). */
  z.strictObject({ type: z.literal('claim'), cards: z.array(CardId).min(1), rank: Rank.optional() }),
  /** Seven-Zero: swap hands with this seat. */
  z.strictObject({ type: z.literal('swapHands'), seat: z.string().min(1) }),
  /** Call the last claim a lie: the claimed cards are flipped face up for everyone, then the rules move the stack. */
  z.strictObject({ type: z.literal('challenge') }),
  /** Let the last claim stand (challenge window), or pass your turn (play-and-claim). */
  z.strictObject({ type: z.literal('pass') }),
  /** Auction: bid this many points (pass = drop out of the auction). Exact bids: this many tricks (0 allowed). */
  z.strictObject({ type: z.literal('bid'), amount: z.number().int().nonnegative() }),
  /** Auction winner: the cards whose holders secretly join their team. */
  z.strictObject({ type: z.literal('callPartners'), cards: z.array(CardCode).min(1).max(8) }),
  /** GM, between rounds (`rounds` games): deal the next round now instead of waiting out the pause. */
  z.strictObject({ type: z.literal('nextRound') }),
  /** judge pattern: secretly submit answer cards from your hand, one per blank, in blank order. */
  z.strictObject({ type: z.literal('submit'), cards: z.array(CardId).min(1).max(2) }),
  /** judge pattern: the judge picks (or, voting, a player votes for) revealed submission `group` (index in RulesView.judge.groups). */
  z.strictObject({ type: z.literal('pick'), group: z.number().int().nonnegative() }),
  /** spin pattern: spin the bottle (the last asker, or the GM). */
  z.strictObject({ type: z.literal('spin') }),
  /** spin pattern: the answerer picks dare (true) or truth (false). */
  z.strictObject({ type: z.literal('choose'), dare: z.boolean() }),
  /** spin pattern: the asker swaps the 5 options for 5 new ones (twice a round). */
  z.strictObject({ type: z.literal('redraw') }),
  /** spin pattern: the asker puts this option (a card in their hand) up for everyone. */
  z.strictObject({ type: z.literal('ask'), card: CardId }),
  /** spin pattern: the asker says the truth/dare was done; next spin. (`pass`: the answerer, or asker, logs a pass.) */
  z.strictObject({ type: z.literal('done') }),
  /** nhie pattern: I have (true) or I have not (false). Secret until everyone has answered. */
  z.strictObject({ type: z.literal('answer'), yes: z.boolean() }),
  /** mafia pattern: at night, your role's pick (kill / suspect / save); by day, your vote to eliminate. Secret. */
  z.strictObject({ type: z.literal('target'), seat }),
  /** housie pattern: the host draws the next number. */
  z.strictObject({ type: z.literal('call') }),
  /** housie pattern: mark (or unmark) number `n` on your own ticket. Secret. */
  z.strictObject({ type: z.literal('mark'), n: z.number().int().min(1).max(90) }),
  /** housie pattern: the host checks `seat`'s ticket for `prize` (a full house goes to the next one still open). */
  z.strictObject({ type: z.literal('check'), seat, prize: HousiePrize }),
  /** GM, after the last round: play this many more rounds. */
  z.strictObject({ type: z.literal('continueGame'), extraRounds: z.number().int().min(1).max(50) }),
  /** GM, between rounds: end the game now; the highest total wins. */
  z.strictObject({ type: z.literal('endGame') }),
]);
export type RulesIntent = z.infer<typeof RulesIntent>;

/** A RulesIntent as everyone may see it: a claim shows its card count, never the ids. */
export const RulesAction = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('chooseSuit'), suit: Suit }),
  z.strictObject({ type: z.literal('chooseTrump'), suit: Suit }),
  z.strictObject({ type: z.literal('claim'), count: z.number().int().positive(), rank: Rank.optional() }),
  z.strictObject({ type: z.literal('swapHands'), seat: z.string().min(1) }),
  z.strictObject({ type: z.literal('challenge') }),
  z.strictObject({ type: z.literal('pass') }),
  z.strictObject({ type: z.literal('bid'), amount: z.number().int().nonnegative() }),
  z.strictObject({ type: z.literal('callPartners'), cards: z.array(CardCode).min(1).max(8) }),
  z.strictObject({ type: z.literal('nextRound') }),
  z.strictObject({ type: z.literal('continueGame'), extraRounds: z.number().int().min(1).max(50) }),
  z.strictObject({ type: z.literal('endGame') }),
  z.strictObject({ type: z.literal('spin') }),
  z.strictObject({ type: z.literal('choose'), dare: z.boolean() }),
  z.strictObject({ type: z.literal('redraw') }),
  z.strictObject({ type: z.literal('ask'), card: CardId }),
  z.strictObject({ type: z.literal('done') }),
  z.strictObject({ type: z.literal('call') }),
  z.strictObject({ type: z.literal('check'), seat, prize: HousiePrize }),
  /** An answer shows only that it happened. (A mafia `target` has no public action at all.) */
  z.strictObject({ type: z.literal('answer') }),
  /** A submission shows only that it happened; a vote shows nothing of whom it was for. */
  z.strictObject({ type: z.literal('submit'), count: z.number().int().positive() }),
  z.strictObject({ type: z.literal('pick'), group: z.number().int().nonnegative().optional() }),
]);
export type RulesAction = z.infer<typeof RulesAction>;

/** One scored round of a multi-round game: each seat's points (and, in exact-bid games, its bid and tricks won). */
export const RoundResult = z.strictObject({
  round: z.number().int().positive(),
  trump: Suit.nullable(),
  /** Cards per hand that round (exact-bid games). */
  cards: z.number().int().nonnegative().optional(),
  results: z.array(
    z.strictObject({ seat, points: z.number().int(), bid: z.number().int().nonnegative().optional(), won: z.number().int().nonnegative().optional() }),
  ),
});
export type RoundResult = z.infer<typeof RoundResult>;

/** A housie ticket: 3 rows of 9 columns, 0 = blank; 5 numbers a row, column c holds 10c…10c+9 (1–9 and 80–90 at the ends). */
const HousieTicket = z.array(z.array(z.number().int().min(0).max(90)).length(9)).length(3);

export const MafiaRole = z.enum(['mafia', 'police', 'doctor', 'civilian']);
export type MafiaRole = z.infer<typeof MafiaRole>;

/** The public part of the rules state (packages/rules RulesState), carried by `rules` events and Snapshot.rules. */
export const RulesView = z.strictObject({
  /** `summary` = a round of a `rounds` game is over: the scores show until the next deal (or the GM's continue/end). */
  phase: z.enum(['idle', 'draw', 'discard', 'play', 'window', 'chooseTrump', 'dealing', 'over', 'bid', 'summary']),
  round: z.number().int().positive(),
  dealer: seat.nullable(),
  /** 1 = engine turn order, -1 = reversed. */
  dir: z.union([z.literal(1), z.literal(-1)]),
  trump: Suit.nullable(),
  /** Suit named by chooseSuit; the next play matches it instead of the top card's suit. */
  chosenSuit: Suit.nullable(),
  /** Stacked draw penalty (`drawStack`): the player to move stacks the same rank or draws this many. */
  drawStack: z.number().int().positive().optional(),
  /** The draw is a Wild Draw Four the player to move may challenge (`challenge`) or accept (`pass`). */
  stackChallenge: z.literal(true).optional(),
  /** The last challenge (Wild Draw Four or Liar's) until the next play: who called on whom, the outcome, the card if it was shown. */
  called: z.strictObject({ caller: seat, claimer: seat, lied: z.boolean(), drew: z.number().int().nonnegative(), card: CardId.optional() }).optional(),
  /** `seat` must send this RulesIntent before play goes on. */
  prompt: z.strictObject({ kind: z.enum(['chooseSuit', 'chooseTrump', 'callPartners', 'swapHands']), seat }).nullable(),
  /** play-and-claim: the last claim (who, which rank, how many face-down cards). */
  claim: z.strictObject({ seat, rank: Rank.nullable(), count: z.number().int().nonnegative() }).nullable(),
  /** Seats that let the current claim stand. */
  passes: z.array(seat),
  winners: z.array(seat),
  /**
   * Auction games only. `high`/`bidder` = the highest bid so far and who made it (the bid winner once play starts).
   * `partners` = seats revealed by playing a called card; holders who have not played theirs stay secret.
   */
  auction: z
    .strictObject({
      opening: z.number().int(),
      step: z.number().int().positive(),
      max: z.number().int().positive(),
      high: z.number().int().nullable(),
      bidder: seat.nullable(),
      passed: z.array(seat),
      partnerCount: z.number().int().positive(),
      partnerCards: z.array(CardCode),
      partners: z.array(seat),
      /** Called cards whose first copy has been played. With two decks only that copy reveals a partner. */
      spent: z.array(CardCode).optional(),
    })
    .optional(),
  /**
   * Multi-round games: rounds in the game and every scored round so far (the score sheet). The last round ends the
   * game, except with GameDef.rounds: then the GM may add more (`continueGame`), so the count can grow.
   */
  rounds: z.number().int().positive().optional(),
  history: z.array(RoundResult).optional(),
  /** Exact-bid games only (trick `bids`): this round's cards per hand, and bids and tricks won by seat. */
  bids: z
    .strictObject({
      cards: z.number().int().nonnegative(),
      blind: z.boolean(),
      bids: z.record(seat, z.number().int().nonnegative()),
      won: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * judge pattern. `submitted`/`voted` = who is done (never what). `groups` = the submissions, anonymous and shuffled,
   * once all are in (phase `window`). `last` = the previous round's prompt and winning submission(s) with their owners.
   * Seat ids include "rando" when the pretend player is on.
   */
  judge: z
    .strictObject({
      vote: z.boolean(),
      target: z.number().int().positive(),
      judge: seat.nullable(),
      prompt: CardId.nullable(),
      blanks: z.number().int().min(1).max(2),
      submitted: z.array(seat),
      voted: z.array(seat),
      groups: z.array(z.array(CardId)).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
      last: z.strictObject({ prompt: CardId, winners: z.array(z.strictObject({ seat, cards: z.array(CardId) })) }).nullable(),
    })
    .optional(),
  /**
   * spin pattern. `step`: spin → spinning (waiting for the server's random) → choose (answerer) → pick (asker, options
   * in their hand) → perform. `angle` = where the neck points, degrees clockwise from the first seat at the top, seats
   * evenly spaced in turn order; `spins` counts spins (animate when it changes). `passes` per seat.
   */
  spin: z
    .strictObject({
      step: z.enum(['spin', 'spinning', 'choose', 'pick', 'perform']),
      asker: seat.nullable(),
      answerer: seat.nullable(),
      angle: z.number(),
      spins: z.number().int().nonnegative(),
      dare: z.boolean().nullable(),
      prompt: CardId.nullable(),
      redraws: z.number().int().nonnegative(),
      passes: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * nhie pattern. `step`: pick (the asker, options in their hand) → answer. `answered` = who is done (never what);
   * `last` = the previous statement with everyone's answers; `haves` = each seat's "I have" count.
   */
  nhie: z
    .strictObject({
      step: z.enum(['pick', 'answer']),
      asker: seat.nullable(),
      prompt: CardId.nullable(),
      answered: z.array(seat),
      last: z.strictObject({ asker: seat, prompt: CardId, answers: z.record(seat, z.boolean()) }).nullable(),
      haves: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * mafia pattern, public part. `night` counts nights. Night picks stay secret (no "who is done": it would show the
   * roles); by day `voted` = who has voted. `lastNight` = who the mafia attacked and whether a doctor saved them, and
   * whether the police's suspect was mafia (never whom; null: no police). `lastVote` = the day's votes and who went out
   * (null: a tie, and the day votes again).
   * `dead` shows each player out with their role. `roles` and `winner` only once the game is over.
   */
  mafia: z
    .strictObject({
      step: z.enum(['night', 'day', 'over']),
      night: z.number().int().positive(),
      alive: z.array(seat),
      counts: z.strictObject({ mafia: z.number().int(), police: z.number().int(), doctor: z.number().int(), civilian: z.number().int() }),
      voted: z.array(seat),
      lastNight: z.strictObject({ attacked: seat.nullable(), saved: z.boolean(), policeRight: z.boolean().nullable() }).nullable(),
      lastVote: z.strictObject({ out: seat.nullable(), votes: z.record(seat, seat) }).nullable(),
      dead: z.array(z.strictObject({ seat, role: MafiaRole, how: z.enum(['killed', 'voted', 'left']) })),
      winner: z.enum(['mafia', 'town']).nullable(),
      roles: z.record(seat, MafiaRole).nullable(),
    })
    .optional(),
  /**
   * housie pattern, public part. `count` = how many numbers have been called (never which: the host calls them out).
   * `prizes` in order with their winners (null = still open). `check` = the host's last check: the ticket and the
   * numbers the prize needs (which of them were called is for the host only: players never learn the called numbers).
   */
  housie: z
    .strictObject({
      host: seat.nullable(),
      count: z.number().int().min(0).max(90),
      prizes: z.array(z.strictObject({ prize: z.enum(['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3']), winner: seat.nullable() })),
      check: z.strictObject({ seat, prize: z.enum(['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3']), ok: z.boolean(), ticket: HousieTicket, need: z.array(z.number().int()) }).nullable(),
      over: z.boolean(),
    })
    .optional(),
  /** housie: each seat's own ticket and marks, and for the host the numbers called (newest last). Redacted like `secret`. */
  tickets: z.record(seat, z.strictObject({ ticket: HousieTicket.nullable(), marks: z.array(z.number().int()), called: z.array(z.number().int()).optional() })).optional(),
  /**
   * Per-seat secrets (mafia: your role, your teammates and their picks, police results). The engine's redaction keeps
   * only the viewer's own entry, so no other phone ever receives it.
   */
  secret: z.record(seat, z.strictObject({ role: MafiaRole, team: z.array(seat), picks: z.record(seat, seat), checks: z.array(z.strictObject({ seat, mafia: z.boolean() })), revote: z.boolean() })).optional(),
});
export type RulesView = z.infer<typeof RulesView>;
