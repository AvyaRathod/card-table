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

export const TurnPatternName = z.enum(['free', 'draw-discard', 'play-or-draw', 'play-and-claim', 'trick', 'bet-round', 'judge', 'spin', 'nhie', 'mafia', 'housie', 'mlt', 'guess', 'npat', 'hotseat', 'twotruths', 'trivia', 'draw', 'klondike', 'cabo']);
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
      bids: z
        .strictObject({
          scoring: z.enum(['taash', 'tenPlusBid']).optional(),
          blindLast: z.boolean().optional(),
          /**
           * Spades: partners sit opposite (1st + 3rd seat, 2nd + 4th), no hook rule, a team's bids add up. Made: 10 × the
           * team's bid + 1 a trick over (a bag); set: -10 × the bid. Bid 0 = nil: +100 if that player wins no trick, else
           * -100. Every 10 bags: -100. The game ends after the round a team reaches `target`; the higher total wins.
           */
          spades: z.strictObject({ target: z.number().int().min(100).max(1000) }).optional(),
        })
        .optional(),
      /**
       * Hearts: before play each passes 3 cards (left, right, across, then a round without passing, repeating). Points
       * are scored negative: each heart taken -1, the Q♠ -13; all 26 (shooting the moon) = -26 to everyone else.
       * The game ends after the round someone reaches -`target`; the highest (least negative) total wins.
       */
      hearts: z.strictObject({ target: z.number().int().min(10).max(200) }).optional(),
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
     * Most Likely To (text deck: prompts = "Who is most likely to …"). Each round a prompt goes up; everyone votes for
     * one other player (secret until all have voted, or the clock runs out); most votes scores a point (ties share).
     * After `rounds` rounds the most points wins. Fixed zones: box, questions, used, prompt.
     */
    z.strictObject({ pattern: z.literal('mlt'), rounds: z.number().int().min(1).max(50) }),
    /**
     * Guess the word (Forehead; text deck: prompts = words). Turns go round: the guesser taps Start, then for `seconds`
     * everyone else sees a word (never the guesser) and gives clues; they tap Got it when it's guessed (a point to the
     * guesser), or anyone passes it; next word. Each player guesses `rounds` times; the most points wins.
     * `teams` (Charades): players split into two teams round the circle; the player up acts the word, which only they
     * and the other team see; their teammates guess. The actor or the other team taps Got it; the other team's no is a
     * buzz (a foul: a point to the buzzer's team); the team with more wins.
     * `bowl` (Fishbowl, with teams): `bowl` words a player go in a bowl; three stages on the same words (describe, one
     * word, act), each until the bowl is empty; passed words go back in. Turns run until stage 3 empties (`rounds` unused).
     * Fixed zones: box, words, current, used.
     */
    z.strictObject({ pattern: z.literal('guess'), rounds: z.number().int().min(1).max(10), seconds: z.number().int().min(15).max(300), teams: z.literal(true).optional(), bowl: z.number().int().min(1).max(10).optional() }),
    /**
     * Name Place Animal Thing / Categories (text deck: prompts = letters, answers = categories). Each round a letter
     * and `pick` categories go up; everyone types an answer per category, secretly, for `seconds` (or until all are
     * done); then all answers show: a valid unique answer scores 10, one someone else also wrote 5; players can flag
     * a bad answer (most of the others agreeing makes it 0). The host moves on; after `rounds` rounds the most points
     * wins. `letters`: prompt card n is letter n. Fixed zones: letters, usedLetters, letter, cats, usedCats, round.
     */
    /**
     * Hot Seat (text deck: prompts = "first|second" choices). Players take turns in the hot seat: a question goes up,
     * the hot-seat player secretly picks one side and everyone else predicts their pick (all secret until all are in,
     * or the clock runs out); each right prediction scores a point. `rounds` turns each; the most points wins.
     * Fixed zones: box, questions, used, prompt.
     */
    /**
     * Two Truths and a Lie (no cards). Everyone types three statements about themselves and marks which is the lie
     * (secret; `seconds` to write). Then player by player: their three show, everyone else votes in secret on the lie,
     * the reveal: a point per right vote, and a point to the writer per player fooled. The most points wins.
     */
    /**
     * Trivia (text deck: prompts = "question|right|wrong|wrong|wrong"). A question goes up; everyone picks one of the
     * four answers in secret (shown rotated: see triviaRight); once all are in, or after `seconds`, the answer shows
     * and each right pick scores. The host moves on; after `rounds` questions the most points wins.
     */
    /**
     * Draw & Guess (text deck: prompts = words). Turns go round: the drawer taps Start and draws their word (only they
     * see it; the strokes go over the room's drawing channel, not the rules); everyone else types guesses, shown to all.
     * The drawer taps the right guess: a point to the guesser and the drawer, next turn. `seconds` a turn; each player
     * draws `rounds` times; the most points wins.
     */
    z.strictObject({ pattern: z.literal('draw'), rounds: z.number().int().min(1).max(10), seconds: z.number().int().min(30).max(300) }),
    /**
     * Solitaire (Klondike), one player: build the four foundations A→K by suit. Fixed zones stock, waste, f1–f4, t1–t7.
     * Moves are rules intents (`stock`, `place`, `autoStep`); the pattern checks them and moves the cards. `draw` = cards
     * turned from the stock at a time. `winnable`: the app deals only shuffles its hints can win (Easy).
     */
    z.strictObject({ pattern: z.literal('klondike'), draw: z.union([z.literal(1), z.literal(3)]), winnable: z.boolean().optional() }),
    /**
     * Cabo (standard deck; points A 1, 2–10, J 11, Q 12, red K 0, black K 13). Everyone gets `cards` face down and looks
     * at half. A turn: draw (keep it in place of one or more matching cards, or discard it, using a 7–8 peek, 9–10 spy or
     * J–Q swap), take the discard (keep it), or call Cabo (everyone else gets one more turn). Lowest hand scores 0; a
     * caller who isn't lowest takes +5; Q Q K♠ K♣ (kamikaze) gives everyone else 50. Exactly `target` drops to half; past
     * it the game ends and the lowest total wins. `easy`: the app keeps showing the cards you know. Fixed zone: deck.
     */
    z.strictObject({ pattern: z.literal('cabo'), cards: z.union([z.literal(4), z.literal(6)]).optional(), easy: z.boolean().optional(), target: z.number().int().min(50).max(300).optional() }),
    z.strictObject({ pattern: z.literal('trivia'), rounds: z.number().int().min(1).max(50), seconds: z.number().int().min(5).max(120) }),
    z.strictObject({ pattern: z.literal('twotruths'), seconds: z.number().int().min(60).max(900) }),
    z.strictObject({ pattern: z.literal('hotseat'), rounds: z.number().int().min(1).max(10) }),
    z.strictObject({ pattern: z.literal('npat'), rounds: z.number().int().min(1).max(30), seconds: z.number().int().min(15).max(600), pick: z.number().int().min(1).max(8), letters: z.string().regex(/^[A-Z]{1,26}$/) }),
    /**
     * Housie (tambola), on a text deck of 90 numbers (answer n = number n + 1) in fixed zones `bag` and `called`. The
     * app does the host's chores: random tickets, drawing numbers (shown only to the host, who calls them out) and
     * checking claims; players mark their own tickets by hand.
     */
    /** Housie; `bingo`: 75-ball Bingo instead, 5×5 cards with a free centre, prizes 1st and 2nd line then a full house. */
    z.strictObject({ pattern: z.literal('housie'), bingo: z.literal(true).optional() }),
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
export const HousiePrize = z.enum(['line1', 'line2', 'line3', 'corners', 'full', 'bingo']);
export type HousiePrize = z.infer<typeof HousiePrize>;

/**
 * Turn-pattern answers the engine has no intent for, sent as a ClientMsg `intent` like any other.
 * Valid only when the room's rules ask for them (packages/rules `allowedIntents`); otherwise rejected.
 */
/** npat pattern: the longest answer a player can type. */
export const NPAT_ANSWER_MAX = 40;
/** Longest typed text a `write` intent carries per box (a Two Truths and a Lie statement). */
export const WRITE_MAX = 120;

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
  /** Hearts: the 3 cards you pass this round (all at once, in secret). */
  z.strictObject({ type: z.literal('passCards'), cards: z.array(CardId).length(3) }),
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
  /** spin pattern: the asker says the truth/dare was done; next spin. (`pass`: the answerer, or asker, logs a pass.) mlt pattern: the host moves on to the next prompt. guess pattern: the guesser (or host) starts the turn's clock. */
  z.strictObject({ type: z.literal('done') }),
  /** nhie pattern: I have (true) or I have not (false). Secret until everyone has answered. guess pattern: Got it (true) or Pass (false) on the word up now (teams: the other team's false is a buzz). hotseat pattern: the first choice (true) or the second (false): the hot seat's pick, or your prediction of it. Secret. */
  z.strictObject({ type: z.literal('answer'), yes: z.boolean() }),
  /** mafia pattern: at night, your role's pick (kill / suspect / save); by day, your vote to eliminate. mlt pattern: your vote (another player). Secret. */
  z.strictObject({ type: z.literal('target'), seat }),
  /** housie pattern: the host draws the next number. */
  z.strictObject({ type: z.literal('call') }),
  /** housie pattern: mark (or unmark) number `n` on your own ticket. Secret. */
  z.strictObject({ type: z.literal('mark'), n: z.number().int().min(1).max(90) }),
  /** housie pattern: the host checks `seat`'s ticket for `prize` (a full house goes to the next one still open). */
  z.strictObject({ type: z.literal('check'), seat, prize: HousiePrize }),
  /** npat pattern: your answers so far, one per category in order (saved as you type; secret until the round ends). */
  z.strictObject({ type: z.literal('write'), answers: z.array(z.string().max(WRITE_MAX)).max(8), lie: z.number().int().min(0).max(7).optional() }),
  /** npat pattern, after the round: flag (or unflag) `seat`'s answer to category `item` as not valid. */
  z.strictObject({ type: z.literal('flag'), seat, item: z.number().int().min(0).max(7) }),
  /** klondike pattern: turn cards from the stock onto the waste (an empty stock takes the waste back). */
  z.strictObject({ type: z.literal('stock') }),
  /** klondike pattern: move zone `from`'s card at position `at` (a column: it and every card on it) to `to`; no `to` = the best place it fits. */
  z.strictObject({ type: z.literal('place'), from: z.string().min(1).max(8), at: z.number().int().nonnegative().max(60), to: z.string().min(1).max(8).optional() }),
  /** klondike pattern: make the hinted move (Auto-finish steps through these). */
  z.strictObject({ type: z.literal('autoStep') }),
  /**
   * cabo pattern. `look` a card (`seat`, `slot`): one of your own at the start, or a peek / spy action. `ready`: done
   * looking. `draw` / `take` (the discard). `keep` the drawn card in `slots` (1 = replace, more = a match). `discard` it,
   * or `use` its action; `swap` your `slot` with `seat`'s `other`; `skip` the action. `call` Cabo. `next`: host, next round.
   */
  z.strictObject({
    type: z.literal('cabo'),
    act: z.enum(['look', 'ready', 'draw', 'take', 'keep', 'discard', 'use', 'swap', 'skip', 'call', 'next']),
    seat: seat.optional(),
    slot: z.number().int().min(0).max(7).optional(),
    other: z.number().int().min(0).max(7).optional(),
    slots: z.array(z.number().int().min(0).max(7)).min(1).max(6).optional(),
  }),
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
  z.strictObject({ type: z.literal('stock') }),
  z.strictObject({ type: z.literal('place'), from: z.string().min(1).max(8), at: z.number().int().nonnegative().max(60), to: z.string().min(1).max(8).optional() }),
  z.strictObject({ type: z.literal('autoStep') }),
  z.strictObject({ type: z.literal('flag'), seat, item: z.number().int().min(0).max(7) }),
  z.strictObject({
    type: z.literal('cabo'),
    act: z.enum(['look', 'ready', 'draw', 'take', 'keep', 'discard', 'use', 'swap', 'skip', 'call', 'next']),
    seat: seat.optional(),
    slot: z.number().int().min(0).max(7).optional(),
    other: z.number().int().min(0).max(7).optional(),
    slots: z.array(z.number().int().min(0).max(7)).min(1).max(6).optional(),
  }),
  /** An answer shows only that it happened. (A mafia `target` has no public action at all.) */
  z.strictObject({ type: z.literal('answer') }),
  /** A submission shows only that it happened; a vote shows nothing of whom it was for. */
  z.strictObject({ type: z.literal('submit'), count: z.number().int().positive() }),
  z.strictObject({ type: z.literal('passCards') }),
  z.strictObject({ type: z.literal('pick'), group: z.number().int().nonnegative().optional() }),
]);
export type RulesAction = z.infer<typeof RulesAction>;

/** Every RulesIntent type, read from the union (the room routes rules intents by it). */
export const RULES_INTENT_TYPES: ReadonlySet<string> = new Set(RulesIntent.options.map((o) => o.shape.type.value));

type IntentOf<K extends RulesIntent['type']> = Extract<RulesIntent, { type: K }>;
type ActionMeta = {
  [K in RulesIntent['type']]: {
    /** What everyone sees of it: the action, a reduced action, or undefined = nothing at all, not even who acted. */
    show: (ri: IntentOf<K>) => RulesAction | undefined;
    /** Whether the table log writes a line for it (some actions show on the game screen instead). */
    log: boolean;
  };
};
const as = <T extends RulesAction>(ri: T) => ri;
const secret = () => undefined;

/**
 * One entry per rules intent (a new intent does not compile until it has one): how much of it is public and whether
 * it gets a log line. Used by the room (the `rules` event's action and actor), the log and replays.
 */
export const RULES_ACTIONS: ActionMeta = {
  chooseSuit: { show: as, log: true },
  chooseTrump: { show: as, log: true },
  claim: { show: (ri) => ({ type: 'claim', rank: ri.rank, count: ri.cards.length }), log: true }, // never the card ids
  swapHands: { show: as, log: true },
  challenge: { show: as, log: true },
  pass: { show: as, log: true },
  bid: { show: as, log: true },
  callPartners: { show: as, log: true },
  nextRound: { show: as, log: true },
  submit: { show: (ri) => ({ type: 'submit', count: ri.cards.length }), log: true }, // never which cards
  passCards: { show: () => ({ type: 'passCards' }), log: false }, // never which cards
  pick: { show: () => ({ type: 'pick' }), log: false }, // a vote stays secret (twotruths: group = the statement voted the lie; trivia: the answer picked); the result shows in `last`
  spin: { show: as, log: false },
  choose: { show: as, log: false },
  redraw: { show: as, log: false },
  ask: { show: as, log: false },
  done: { show: as, log: false },
  answer: { show: () => ({ type: 'answer' }), log: false }, // secret until everyone has answered
  target: { show: secret, log: false }, // a night pick would give the role away
  call: { show: as, log: false },
  mark: { show: secret, log: false }, // would tell others which numbers were called
  check: { show: as, log: false },
  continueGame: { show: as, log: true },
  endGame: { show: as, log: true },
  write: { show: secret, log: false }, // answers stay private until the round ends
  flag: { show: as, log: false },
  stock: { show: as, log: false },
  place: { show: as, log: false },
  autoStep: { show: as, log: false },
  cabo: { show: as, log: false }, // which slot is public (everyone sees the hand move); the cards never are
};

/** A rules intent as everyone may see it; undefined = no public action and no actor. */
export const actionOf = <K extends RulesIntent['type']>(ri: IntentOf<K>): RulesAction | undefined => RULES_ACTIONS[ri.type].show(ri);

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

/**
 * A housie ticket: 3 rows of 9 columns, 0 = blank; 5 numbers a row, column c holds 10c…10c+9 (1–9 and 80–90 at the
 * ends). Or a Bingo card: 5×5, column c holds 15c+1…15c+15, 0 = the free centre.
 */
const HousieTicket = z.union([
  z.array(z.array(z.number().int().min(0).max(90)).length(9)).length(3),
  z.array(z.array(z.number().int().min(0).max(75)).length(5)).length(5),
]);

export const MafiaRole = z.enum(['mafia', 'police', 'doctor', 'civilian']);
export type MafiaRole = z.infer<typeof MafiaRole>;

/**
 * Who may see a RulesView field. Every field is public unless declared otherwise here. `perSeat` marks a record
 * (seat → data) of which each viewer receives only their own entry; redactRulesView enforces it for every send
 * (snapshots, reconnects, `rules` events). Server-only data never enters RulesView (it stays in RulesState).
 */
export const visibility = z.registry<{ visibility: 'seat' }>();
export function perSeat<T extends z.ZodType>(schema: T): T {
  visibility.add(schema, { visibility: 'seat' });
  return schema;
}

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
      /** Spades: the game's target and the two partnerships. */
      spades: z.strictObject({ target: z.number().int().positive(), teams: z.array(z.array(seat)) }).optional(),
    })
    .optional(),
  /**
   * Hearts (trick `hearts`). `pass`: where this round's 3 cards go (`none` = no passing); `passed` = who has chosen
   * (phase `bid` until all have).
   */
  hearts: z
    .strictObject({
      target: z.number().int().positive(),
      pass: z.enum(['left', 'right', 'across', 'none']),
      passed: z.array(seat),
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
      prizes: z.array(z.strictObject({ prize: z.enum(['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3', 'bingo1', 'bingo2']), winner: seat.nullable() })),
      check: z.strictObject({ seat, prize: z.enum(['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3', 'bingo1', 'bingo2']), ok: z.boolean(), ticket: HousieTicket, need: z.array(z.number().int()) }).nullable(),
      over: z.boolean(),
    })
    .optional(),
  /** housie: each seat's own ticket and marks, and for the host the numbers called (newest last). Redacted like `secret`. */
  /**
   * mlt pattern. `step`: vote → reveal (the host moves on) → … → over after `rounds` rounds. `voted` = who has voted
   * (never for whom: that is `ballots`, each phone its own, until the reveal); `last` = the previous prompt with every
   * vote and its winners (most votes; ties share); `scores` = rounds won.
   */
  mlt: z
    .strictObject({
      step: z.enum(['vote', 'reveal', 'over']),
      rounds: z.number().int().positive(),
      prompt: CardId.nullable(),
      voted: z.array(seat),
      last: z.strictObject({ prompt: CardId, votes: z.record(seat, seat), winners: z.array(seat) }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * guess pattern. `step`: ready (the guesser taps Start) → play (the clock runs) → ready (next guesser) … → over.
   * `turn` counts turns from 1; `taken` = turns each seat has guessed; `got`/`passed` = this turn's words so far (the
   * word up now is in `words`, never here); `last` = the previous turn; `scores` = words guessed (teams: words acted plus buzzes).
   * `teams`: Charades, each seat's team (0 or 1, fixed at the start); null = Forehead, everyone for themselves.
   */
  guess: z
    .strictObject({
      step: z.enum(['ready', 'play', 'over']),
      rounds: z.number().int().positive(),
      seconds: z.number().int().positive(),
      turn: z.number().int().nonnegative(),
      guesser: seat.nullable(),
      taken: z.record(seat, z.number().int().nonnegative()),
      got: z.array(CardId),
      passed: z.array(CardId),
      last: z.strictObject({ guesser: seat, got: z.array(CardId), passed: z.array(CardId) }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
      teams: z.record(seat, z.union([z.literal(0), z.literal(1)])).nullable(),
      /** Fishbowl: the stage (1 describe, 2 one word, 3 act) and words still in the bowl (not counting the one up). */
      bowl: z.strictObject({ stage: z.number().int().min(1).max(3), left: z.number().int().nonnegative() }).nullable(),
    })
    .optional(),
  /**
   * npat pattern. `step`: write (letter and categories up; `done` = who has finished, never what they wrote) →
   * review (`last`: every answer, its points and who flagged it; the host moves on) → … → over after `rounds` rounds.
   * `scores` = points from finished rounds.
   */
  npat: z
    .strictObject({
      step: z.enum(['write', 'review', 'over']),
      rounds: z.number().int().positive(),
      seconds: z.number().int().positive(),
      letter: CardId.nullable(),
      cats: z.array(CardId),
      done: z.array(seat),
      last: z
        .strictObject({
          letter: CardId,
          cats: z.array(CardId),
          answers: z.record(seat, z.array(z.string())),
          points: z.record(seat, z.array(z.number().int().nonnegative())),
          flags: z.record(seat, z.array(z.array(seat))),
        })
        .nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * hotseat pattern. `step`: answer (the hot seat picks, everyone else predicts; `answered` = who is in, never what) →
   * reveal (`last`: the pick, every prediction, who was right; the hot seat or host moves on) → … → over.
   * `taken` = turns each seat has had in the hot seat; `scores` = right predictions.
   */
  hotseat: z
    .strictObject({
      step: z.enum(['answer', 'reveal', 'over']),
      rounds: z.number().int().positive(),
      turn: z.number().int().nonnegative(),
      seat: seat.nullable(),
      taken: z.record(seat, z.number().int().nonnegative()),
      prompt: CardId.nullable(),
      answered: z.array(seat),
      last: z.strictObject({ seat, prompt: CardId, pick: z.boolean().nullable(), guesses: z.record(seat, z.boolean()), right: z.array(seat) }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * twotruths pattern. `step`: write (`done` = who has finished, never what) → vote (`subject`'s `statements` up;
   * `voted` = who has voted, never for which) → reveal (`last`: the lie and every vote; the subject or host moves on) →
   * vote (next in `queue`) … → over. `turn` counts subjects from 1; `scores` = right votes plus players fooled.
   */
  twotruths: z
    .strictObject({
      step: z.enum(['write', 'vote', 'reveal', 'over']),
      seconds: z.number().int().positive(),
      turn: z.number().int().nonnegative(),
      subject: seat.nullable(),
      statements: z.array(z.string()),
      queue: z.array(seat),
      done: z.array(seat),
      voted: z.array(seat),
      last: z.strictObject({ seat, statements: z.array(z.string()), lie: z.number().int().nonnegative(), votes: z.record(seat, z.number().int().nonnegative()) }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * draw pattern. `step`: ready (the drawer taps Start) → draw (the clock runs; `guesses` = this turn's typed guesses,
   * oldest first) → ready (next drawer) … → over. `last` = the previous turn: its word (shown once over) and who got it.
   */
  draw: z
    .strictObject({
      step: z.enum(['ready', 'draw', 'over']),
      rounds: z.number().int().positive(),
      seconds: z.number().int().positive(),
      turn: z.number().int().nonnegative(),
      drawer: seat.nullable(),
      taken: z.record(seat, z.number().int().nonnegative()),
      guesses: z.array(z.strictObject({ seat, text: z.string() })),
      last: z.strictObject({ drawer: seat, word: CardId, winner: seat.nullable() }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * klondike pattern (one player, all public). `moves` counts moves; `hint` = the best move now (a card at `at` in zone
   * `from` to zone `to`), or draw from the stock, or none (stuck); `finish` = every card is up and the hints win from
   * here (offer Auto-finish); `won` = all four foundations are full.
   */
  klondike: z
    .strictObject({
      draw: z.union([z.literal(1), z.literal(3)]),
      moves: z.number().int().nonnegative(),
      hint: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('move'), from: z.string(), at: z.number().int().nonnegative(), to: z.string() }),
        z.strictObject({ kind: z.literal('draw') }),
        z.strictObject({ kind: z.literal('none') }),
      ]),
      finish: z.boolean(),
      won: z.boolean(),
    })
    .optional(),
  /**
   * trivia pattern. `step`: answer (`answered` = who is in, never what) → reveal (`last`: the right answer's position
   * and every pick; the host moves on) → … → over. `turn` counts questions from 1; `scores` = right answers.
   */
  trivia: z
    .strictObject({
      step: z.enum(['answer', 'reveal', 'over']),
      rounds: z.number().int().positive(),
      seconds: z.number().int().positive(),
      turn: z.number().int().nonnegative(),
      prompt: CardId.nullable(),
      answered: z.array(seat),
      last: z.strictObject({ prompt: CardId, right: z.number().int().min(0).max(3), picks: z.record(seat, z.number().int().min(0).max(3)) }).nullable(),
      scores: z.record(seat, z.number().int().nonnegative()),
    })
    .optional(),
  /**
   * cabo pattern, public part. `step`: peek (everyone looks at half their cards; `ready` = who is done) → play →
   * reveal (`result`: every hand and the round's points; the host deals the next) → … → over once a total passes
   * `target`. In play, `turn`'s `stage`: start → drawn (`from` the draw pile or the discard: `taken`, the card everyone
   * saw) → action (`action`: the drawn 7–12's peek, spy or swap). `slots` = which of each player's places hold a card;
   * `discard` = the top card. `last` = the latest move: who, what, where (`at`), the card it put on the discard and,
   * for a failed match, the cards it showed. `caller`: who called Cabo (the others each get one more turn).
   */
  cabo: z
    .strictObject({
      step: z.enum(['peek', 'play', 'reveal', 'over']),
      round: z.number().int().positive(),
      cards: z.number().int().positive(),
      target: z.number().int().positive(),
      easy: z.boolean(),
      order: z.array(seat),
      turn: seat.nullable(),
      turns: z.number().int().nonnegative(),
      stage: z.enum(['start', 'drawn', 'action']),
      from: z.enum(['draw', 'discard']).nullable(),
      taken: CardId.nullable(),
      action: z.enum(['peek', 'spy', 'swap']).nullable(),
      slots: z.record(seat, z.array(z.boolean())),
      discard: CardId.nullable(),
      piles: z.strictObject({ draw: z.number().int().nonnegative(), discard: z.number().int().nonnegative() }),
      ready: z.array(seat),
      caller: seat.nullable(),
      last: z
        .strictObject({
          seat,
          kind: z.enum(['draw', 'take', 'replace', 'match', 'miss', 'discard', 'peek', 'spy', 'swap', 'skip', 'cabo', 'timeout']),
          at: z.array(z.strictObject({ seat, slot: z.number().int().nonnegative() })),
          card: CardId.nullable(),
          shown: z.array(CardId),
        })
        .nullable(),
      scores: z.record(seat, z.number().int()),
      result: z
        .strictObject({
          round: z.number().int().positive(),
          hands: z.record(seat, z.array(CardId.nullable())),
          sums: z.record(seat, z.number().int()),
          points: z.record(seat, z.number().int()),
          caller: seat.nullable(),
          kamikaze: seat.nullable(),
          winner: seat.nullable(),
          halved: z.array(seat),
        })
        .nullable(),
    })
    .optional(),
  /**
   * cabo pattern, each phone its own: the card you drew, what you are looking at now (`glimpse`: shown for a moment)
   * and, in easy mode, every card you have seen and that is still where you saw it (`known`).
   */
  caboMine: perSeat(
    z
      .record(
        seat,
        z.strictObject({
          drawn: CardId.nullable(),
          glimpse: z.array(z.strictObject({ seat, slot: z.number().int().nonnegative(), card: CardId })),
          known: z.array(z.strictObject({ seat, slot: z.number().int().nonnegative(), card: CardId })),
        }),
      )
      .optional(),
  ),
  /** twotruths pattern: which of your own statements is the lie (as last saved). */
  lies: perSeat(z.record(seat, z.number().int().nonnegative()).optional()),
  /** hotseat pattern: your own pick or prediction this turn (true = the first choice). */
  choices: perSeat(z.record(seat, z.boolean()).optional()),
  /** npat pattern: your own answers this round, as last saved (so a reload keeps them). twotruths: your three statements. */
  drafts: perSeat(z.record(seat, z.array(z.string())).optional()),
  /** guess pattern: the word up now, for every player but the guesser (Charades: for the actor and the other team). draw pattern: the drawer's word, for the drawer. */
  words: perSeat(z.record(seat, CardId).optional()),
  /** Hearts: the 3 cards each player was passed this round, for that player. */
  received: perSeat(z.record(seat, z.array(CardId)).optional()),
  /** mlt pattern: your own vote this round (whom you picked). */
  ballots: perSeat(z.record(seat, seat).optional()),
  tickets: perSeat(z.record(seat, z.strictObject({ ticket: HousieTicket.nullable(), marks: z.array(z.number().int()), called: z.array(z.number().int()).optional() })).optional()),
  /**
   * Per-seat secrets (mafia: your role, your teammates and their picks, police results). The engine's redaction keeps
   * only the viewer's own entry, so no other phone ever receives it.
   */
  secret: perSeat(z.record(seat, z.strictObject({ role: MafiaRole, team: z.array(seat), picks: z.record(seat, seat), checks: z.array(z.strictObject({ seat, mafia: z.boolean() })), revote: z.boolean() })).optional()),
});
export type RulesView = z.infer<typeof RulesView>;

/** The keys of `shape` declared `perSeat`. */
export const perSeatKeys = (shape: Record<string, z.ZodType>): string[] => Object.keys(shape).filter((k) => visibility.get(shape[k]!)?.visibility === 'seat');
const RULES_VIEW_PER_SEAT = perSeatKeys(RulesView.shape);

/** `view` as `viewer` may see it: of every per-seat record, only their own entry (or none). `keys` defaults to RulesView's declarations. */
export function redactRulesView<V extends object | null | undefined>(view: V, viewer: string, keys: readonly string[] = RULES_VIEW_PER_SEAT): V {
  if (!view) return view;
  const out: Record<string, unknown> = { ...view };
  for (const k of keys) {
    const all = out[k];
    if (all && typeof all === 'object') out[k] = Object.hasOwn(all, viewer) ? { [viewer]: (all as Record<string, unknown>)[viewer] } : {};
  }
  return out as V;
}
