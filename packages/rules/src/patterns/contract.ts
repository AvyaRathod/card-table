import type { Event, GameState, RulesIntent, RulesView, SeatId } from '@cardtable/schema';
import type { GameDef } from '@cardtable/schema';
import type { Ctx, RulesState, Run } from '../eval';
import type { Allowed, AuctionDef, BidsDef, HeartsDef, Pattern } from '../machine';

export type { Allowed, AuctionDef, BidsDef, HeartsDef, Pattern };

/** Patterns that run a self-contained game on the table (party games): each owns one RulesState slice. */
export type PartyName = 'scat' | 'judge' | 'spin' | 'nhie' | 'mafia' | 'housie' | 'mlt' | 'guess' | 'npat' | 'hotseat' | 'twotruths' | 'trivia' | 'draw' | 'klondike' | 'speed' | 'elevens' | 'golf' | 'ten' | 'boom' | 'four' | 'battle' | 'who' | 'same' | 'land' | 'cabo' | 'imposter' | 'lobbyist' | 'goose' | 'bagh' | 'reversi' | 'mansion' | 'latrunculi' | 'krieg';
export type PartyDef<N extends PartyName> = Extract<Pattern, { pattern: N }>;
export type Deadline = { key: string; seconds: number | null };
/** How long everyone else has to call a face-down claim (bluff, Liar's): then it stands (the pattern's timeout, or the machine's). */
export const CHALLENGE_SECONDS = 20;
/** A claim's challenge window. */
export const windowClock: Clock = (rs) => (rs.phase === 'window' ? { key: 'window', seconds: CHALLENGE_SECONDS } : null);
/** A party game at its own pace: no clock, whatever the turn timer says. */
export const NO_CLOCK: Deadline = { key: 'party', seconds: null };

/**
 * What a party pattern provides; the machine calls these instead of listing patterns. Card moves into its `zones` are
 * refused with `moveHint` (its actions are rules intents: buttons), and the card patterns' turn flow never runs for it.
 */
export interface PartyPattern<N extends PartyName> {
  readonly name: N;
  /** The fixed table zones it drives. */
  readonly zones: readonly string[];
  /** This rules state belongs to it (its slice is set). */
  owns(rs: RulesState): boolean;
  /** What a player trying to move cards by hand is told. */
  readonly moveHint: string;
  /** Capability: moving cards by hand is refused even for the GM (one-player games: no one else to fix a wrong rule). */
  readonly strict?: true;
  /** A round begins (once, at the start: party games run their own rounds). */
  start(run: Run, p: PartyDef<N>): void;
  /** The rules intents `seat` may send now. */
  allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[];
  /** Every committed event, after the game ended check. */
  event(run: Run, e: Event): void;
  /** An allowed intent from `seat`: null = applied, else why not. */
  intent(run: Run, seat: SeatId, ri: RulesIntent): string | null;
  /** Its public part of the rules view (per-seat fields are cut down to the viewer's own by the schema's visibility). */
  view(rs: RulesState): Partial<RulesView>;
  /** Capability: its clock. null = the machine's default deadline for this state. */
  deadline(rs: RulesState, turnSeconds: number | null): Deadline | null;
  /** Capability: what happens when that clock runs out (nothing, for untimed patterns). */
  timeout(run: Run): void;
}

// ---- card patterns: turns on the shared flow (Run.flow); the machine calls these instead of listing patterns ----

export type CardName = 'free' | 'draw-discard' | 'play-or-draw' | 'play-and-claim' | 'trick';
export type CardDef<N extends CardName> = Extract<Pattern, { pattern: N }>;
/** A clock any pattern may run, read from the rules state alone (the room has no def at hand). */
export type Clock = (rs: RulesState) => Deadline | null;

/** A player's committed card move, as the machine sees it. */
export interface PlayerMove {
  ev: Extract<Event, { kind: 'moved' }>;
  actor: SeatId;
  fromHand: boolean;
  toHand: boolean;
  isTurn: boolean;
  /** From hand, on their turn, in the play phase, no prompt open. */
  isPlay: boolean;
  ctx: Omit<Ctx, 'def' | 'state' | 'rs'>;
}

export interface CardPattern<N extends CardName> {
  readonly name: N;
  /** The table zones it drives (moves touching others are never its business). */
  zones(p: CardDef<N>): readonly string[];
  /** Zones a `legal`/`played` rule without `zone` applies to; null = any zone. */
  playZones(p: CardDef<N>): readonly string[] | null;
  /** Capability: no turn limits at all (free play): the machine's turn checks never apply. */
  readonly unrestricted?: boolean;
  /** The phase a turn starts in. */
  readonly turnPhase: RulesState['phase'];
  /** Capability: a player with no legal play is handled by the machine (`noLegalPlay` fires); `drawEndsTurn` = what they drew ends their turn. */
  stuck?(p: CardDef<N>): { drawEndsTurn: boolean } | null;
  /** Capability: a legal rule no card in hand passes lets any card through (follow suit if you can). */
  readonly failOpen?: boolean;
  /** What `seat` may do now (after the machine's shared checks: summary, prompt, dealing, bidding). */
  allowed(def: GameDef, state: GameState, rs: RulesState, seat: SeatId, p: CardDef<N>): Allowed[];
  /** Why a move on its zones is refused, when no allowed move matches (null = the machine's default). */
  refusal?(state: GameState, rs: RulesState, seat: SeatId, p: CardDef<N>): string | null;
  /** Round start: true = it took over (e.g. an auction); else trump, then the first lead. */
  start?(run: Run, p: CardDef<N>): boolean;
  /** Who leads first, when not the seat after the dealer. */
  firstLead?(run: Run, p: CardDef<N>): SeatId | null;
  /** A player's move, before the `played` rules: true = handled (the machine stops). */
  beforeRules?(run: Run, m: PlayerMove, p: CardDef<N>): boolean;
  /** Right after the `played` rules. */
  afterRules?(run: Run, m: PlayerMove, p: CardDef<N>): void;
  /** After the move's round-end check. */
  afterMove?(run: Run, m: PlayerMove, p: CardDef<N>): void;
  /** Its rules intents (claim, challenge, pass): null = applied, a string = why not, undefined = not its intent. */
  intent?(run: Run, seat: SeatId, ri: RulesIntent, allowed: Allowed, p: CardDef<N>): string | null | undefined;
  /** Capability: its clock. */
  readonly clock?: Clock;
  /** Capability: its clock ran out; true = handled. */
  timeout?(run: Run, p: CardDef<N>): boolean;
}

/** A trick game's contract (auction or exact bids): owns its slice of the rules state while it runs. */
export interface TrickContract {
  readonly name: 'auction' | 'bids' | 'hearts' | 'whist';
  owns(rs: RulesState): boolean;
  /** The bidding phase: who may bid or pass. */
  allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[];
  /** Its rules intents: null = applied, a string = why not, undefined = not its intent. */
  intent(run: Run, seat: SeatId, ri: RulesIntent): string | null | undefined;
  /** Capability: any event but a turn (e.g. a player left). */
  event?(run: Run, e: Event): void;
  /** Round end: score the contract. */
  score(run: Run, p: Pattern): void;
  readonly clock?: Clock;
  /** Its clock ran out; true = handled. */
  timeout(run: Run): boolean;
}
