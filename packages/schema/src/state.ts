import { z } from 'zod';
import { CardId } from './cards';
import { GameDef } from './gamedef';
import { RulesAction, RulesIntent, RulesView } from './rules';

/** Opaque seat id assigned by the room (e.g. "s1"). Every connected phone, the GM's included, acts as a seat. */
export const SeatId = z.string().min(1);
export type SeatId = z.infer<typeof SeatId>;

/** What a seat is allowed to do: GM controls, play, or watch public cards only (spectators unused in v1). */
export const Role = z.enum(['gm', 'player', 'spectator']);
export type Role = z.infer<typeof Role>;

/** A seat at the table. Exactly one seat has role `gm`. `plays` = has per-player zones/counters and a turn (false for a dealer-only GM or a spectator). */
export const Seat = z.strictObject({
  id: SeatId,
  name: z.string().min(1),
  role: Role,
  plays: z.boolean(),
});
export type Seat = z.infer<typeof Seat>;

/** Address of a zone instance: table zones are `{zone}`, per-player (`owner: 'each'`) zones need `{zone, seat}`. */
export const ZoneRef = z.strictObject({ zone: z.string().min(1), seat: SeatId.optional() });
export type ZoneRef = z.infer<typeof ZoneRef>;

/** Address of a counter instance, same convention as ZoneRef. */
export const CounterRef = z.strictObject({ counter: z.string().min(1), seat: SeatId.optional() });
export type CounterRef = z.infer<typeof CounterRef>;

/** Key of a zone instance in `GameState.zones`: "draw" or "hand@s2". */
export const zoneKey = (r: ZoneRef): string => (r.seat ? `${r.zone}@${r.seat}` : r.zone);

/** Key of a counter instance in `GameState.counters`: "pot" or "points@s2". */
export const counterKey = (r: CounterRef): string => (r.seat ? `${r.counter}@${r.seat}` : r.counter);

/** A card in a zone with full information (server/host side). `faceUp` = physically turned face up, seen by all. */
export const CardSlot = z.strictObject({ id: CardId, faceUp: z.boolean() });
export type CardSlot = z.infer<typeof CardSlot>;

/** Blank token for a card the viewer may not see. Position in the zone is still real. */
export const RedactedCard = z.strictObject({ hidden: z.literal(true) });
export type RedactedCard = z.infer<typeof RedactedCard>;

/** A card as one viewer sees it: full slot if visible to them, else a blank token. */
export const ViewCard = z.union([CardSlot, RedactedCard]);
export type ViewCard = z.infer<typeof ViewCard>;

/**
 * Which cards of a zone an intent targets. Use `ids` for cards the actor can see,
 * `top` for the top N cards (e.g. draw from a face-down pile), `at` for positions (0 = bottom) of hidden cards.
 */
export const CardPick = z.union([
  z.strictObject({ ids: z.array(CardId).min(1) }),
  z.strictObject({ top: z.number().int().positive() }),
  z.strictObject({ at: z.array(z.number().int().nonnegative()).min(1) }),
]);
export type CardPick = z.infer<typeof CardPick>;

/** Game lifecycle as the engine sees it (the pre-start lobby lives in the room, not the engine). */
export const Phase = z.enum(['playing', 'paused', 'ended']);
export type Phase = z.infer<typeof Phase>;

/** Intents the engine validates and turns into events. */
export const GameIntent = z.discriminatedUnion('type', [
  /** Move cards; `faceUp` omitted keeps each card's current faceUp, except into a `top`-visibility zone where it defaults to true. Cards land on top of `to` in pick order. */
  z.strictObject({ type: z.literal('move'), from: ZoneRef, to: ZoneRef, cards: CardPick, faceUp: z.boolean().optional() }),
  /** Toggle faceUp of the picked cards. */
  z.strictObject({ type: z.literal('flip'), zone: ZoneRef, cards: CardPick }),
  z.strictObject({ type: z.literal('shuffle'), zone: ZoneRef }),
  /** Deal `count` cards round-robin from a table zone to every playing seat's instance of the `each` zone `to`. `faceUp` omitted keeps each card's faceUp. */
  z.strictObject({ type: z.literal('deal'), from: ZoneRef, to: z.string().min(1), count: z.number().int().positive(), faceUp: z.boolean().optional() }),
  /** Turn every card in the zone face up (e.g. show your hand). */
  z.strictObject({ type: z.literal('reveal'), zone: ZoneRef }),
  /** Privately look at the picked cards; only the actor learns their faces (not remembered in state). */
  z.strictObject({ type: z.literal('peek'), zone: ZoneRef, cards: CardPick }),
  /** Set the zone's full order (sort or manual reorder); `order` lists every card id in the zone, bottom first. */
  z.strictObject({ type: z.literal('sort'), zone: ZoneRef, order: z.array(CardId) }),
  z.strictObject({ type: z.literal('counter'), counter: CounterRef, delta: z.number().int() }),
  /** Current player passes the turn marker on. */
  z.strictObject({ type: z.literal('endTurn') }),
  /** Ask the GM to undo event `target`. */
  z.strictObject({ type: z.literal('undoRequest'), target: z.number().int().positive() }),
  // GM-only below.
  z.strictObject({ type: z.literal('pause') }),
  z.strictObject({ type: z.literal('resume') }),
  z.strictObject({ type: z.literal('end') }),
  /** Advance the turn marker past the current player. */
  z.strictObject({ type: z.literal('skip') }),
  /** Put the turn marker on a playing seat: one `turn` event. The rules engine moves turns with it. */
  z.strictObject({ type: z.literal('setTurn'), seat: SeatId }),
  z.strictObject({ type: z.literal('remove'), seat: SeatId }),
  /** From the GM: make another seat the GM now. From a non-GM: a vote to make `seat` GM, accepted only after the GM has been disconnected for the room's `gmTimeoutSeconds`; a strict majority of connected seated players transfers the role (`gmChanged`, actor null). A vote short of a majority is answered with `reject{reason:'vote recorded (n/m)'}`. */
  z.strictObject({ type: z.literal('handover'), seat: SeatId }),
  /** Undo event `target` (must be the latest event not yet undone). */
  z.strictObject({ type: z.literal('undoApprove'), target: z.number().int().positive() }),
]);
export type GameIntent = z.infer<typeof GameIntent>;

/** GM intents (and `leave`, for everyone else) handled by the room itself, never passed to the engine. `start` calls Engine.init. They emit no events, so no `event` with their reqId comes back; the `lobby` update is the acknowledgement. The GameDef is sent in the `POST /rooms` body, not on `start`. */
export const RoomIntent = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('start') }),
  /** Seat a pending joiner; during a game, once it ends. `plays` defaults to true. */
  z.strictObject({ type: z.literal('approveJoin'), joinId: z.string().min(1), plays: z.boolean().optional() }),
  z.strictObject({ type: z.literal('denyJoin'), joinId: z.string().min(1) }),
  /** The GM's phone says whether people who ask to join are seated without asking. Off until it says so. */
  z.strictObject({ type: z.literal('setAutoJoin'), on: z.boolean() }),
  /** GM names who takes over automatically if the GM stays disconnected past `gmTimeoutSeconds` (null clears it). */
  z.strictObject({ type: z.literal('setSuccessor'), seat: SeatId.nullable() }),
  /** Game night: no more games; everyone sees the final leaderboard. Only between games. */
  z.strictObject({ type: z.literal('endNight') }),
  /** A player gives up their own seat, during a game or between games. Not the GM: they end the night or hand over first. */
  z.strictObject({ type: z.literal('leave') }),
]);
export type RoomIntent = z.infer<typeof RoomIntent>;

/** Anything a seat asks the room to do. RulesIntents (chooseSuit, claim, ...) go to the rules engine, only in games with `turn`/`rules`. */
export const Intent = z.union([GameIntent, RoomIntent, RulesIntent]);
/** Every RoomIntent type, read from the union (the room routes by it). */
export const ROOM_INTENT_TYPES: ReadonlySet<string> = new Set(RoomIntent.options.map((o) => o.shape.type.value));
export type Intent = z.infer<typeof Intent>;

/**
 * Event bodies, parameterised by card type: CardSlot (full, server) or ViewCard (redacted, per viewer).
 * `positions` are indexes in the source zone *before* the change, so a client can apply an event
 * even when it can't see the card ids.
 */
const events = <C extends z.ZodType, E extends z.ZodRawShape>(card: C, env: E) =>
  z.discriminatedUnion('kind', [
    /** First event of every game: commitment to the post-setup deck order (see `ended`). */
    z.strictObject({ ...env, kind: z.literal('started'), deckHash: z.string() }),
    /** Cards left `from` at `positions` and landed on top of `to` as `cards`, in order. */
    z.strictObject({ ...env, kind: z.literal('moved'), from: ZoneRef, to: ZoneRef, positions: z.array(z.number().int()), cards: z.array(card) }),
    /** The cards at `positions` now look like `cards` (flip or reveal). */
    z.strictObject({ ...env, kind: z.literal('flipped'), zone: ZoneRef, positions: z.array(z.number().int()), cards: z.array(card) }),
    /** The zone's full new order, bottom first. */
    z.strictObject({ ...env, kind: z.literal('shuffled'), zone: ZoneRef, cards: z.array(card) }),
    /** Actor looked at the cards at `positions`; only the actor's redacted copy contains the faces. */
    z.strictObject({ ...env, kind: z.literal('peeked'), zone: ZoneRef, positions: z.array(z.number().int()), cards: z.array(card) }),
    /** Reordered: new[i] = old[perm[i]]. */
    z.strictObject({ ...env, kind: z.literal('sorted'), zone: ZoneRef, perm: z.array(z.number().int()) }),
    z.strictObject({ ...env, kind: z.literal('counter'), counter: CounterRef, delta: z.number().int(), value: z.number().int() }),
    /** Turn marker now on `seat` (null = no current turn). */
    z.strictObject({ ...env, kind: z.literal('turn'), seat: SeatId.nullable() }),
    /** Paused or resumed (the `ended` event sets phase 'ended'). */
    z.strictObject({ ...env, kind: z.literal('phase'), phase: z.enum(['playing', 'paused']) }),
    /** Game over; reveals the committed deck order and salt so anyone can check `started.deckHash`. */
    z.strictObject({ ...env, kind: z.literal('ended'), deckOrder: z.array(CardId), salt: z.string() }),
    z.strictObject({ ...env, kind: z.literal('seatRemoved'), seat: SeatId }),
    z.strictObject({ ...env, kind: z.literal('gmChanged'), seat: SeatId }),
    z.strictObject({ ...env, kind: z.literal('undoRequested'), target: z.number().int() }),
    /** Marks event `target` as undone; the engine emits the compensating events right after it. */
    z.strictObject({ ...env, kind: z.literal('undone'), target: z.number().int() }),
    /**
     * Rules output (actor null). `warn`: event `target` broke the listed rules but went through (the GM may undo it).
     * `note`: a rules log line (a rule that could not run, the winner, a stopped rule loop); `target` = the event it follows, if any.
     */
    z.strictObject({
      ...env,
      kind: z.literal('ruleFlag'),
      verdict: z.enum(['warn', 'note']),
      ruleIds: z.array(z.string()),
      messages: z.array(z.string()),
      target: z.number().int().positive().optional(),
    }),
    /** The public rules state is now `view`; `action` = the RulesIntent that caused it (actor = its sender). */
    z.strictObject({ ...env, kind: z.literal('rules'), view: RulesView, action: RulesAction.optional() }),
  ]);

/** Envelope added by the room when it commits an event: log position, wall-clock ms, and acting seat (null = system, e.g. setup or timer). */
const envelope = { seq: z.number().int().positive(), at: z.number().int(), actor: SeatId.nullable() };

/** An event as produced by Engine.apply/init, before the room stamps it with the envelope. */
export const EventBody = events(CardSlot, {});
export type EventBody = z.infer<typeof EventBody>;

/** A committed, full-information event (server/host log): EventBody + {seq, at, actor}. */
export const Event = events(CardSlot, envelope);
export type Event = z.infer<typeof Event>;

/** A committed event as one viewer may see it; hidden cards are RedactedCard. This is what crosses the wire. */
export const RedactedEvent = events(ViewCard, envelope);
export type RedactedEvent = z.infer<typeof RedactedEvent>;

/** Event kind names. */
export type EventKind = EventBody['kind'];

const gameState = <C extends z.ZodType>(card: C) =>
  z.strictObject({
    def: GameDef,
    /** All seats; array order is clockwise turn order. */
    seats: z.array(Seat),
    /** Zone instances by zoneKey(); cards ordered bottom → top (last = top). */
    zones: z.record(z.string(), z.strictObject({ cards: z.array(card) })),
    /** Counter values by counterKey(). */
    counters: z.record(z.string(), z.number().int()),
    /** Seat holding the turn marker, or null. */
    turn: SeatId.nullable(),
    phase: Phase,
    /** seq of the last applied event (0 = none). */
    seq: z.number().int().nonnegative(),
    /** Seqs that have been undone. */
    undone: z.array(z.number().int()),
    /** Deck commitment revealed by `ended` (post-setup order + salt). Server/host only: redactState always drops it, so Snapshots never carry it. */
    commit: z.strictObject({ deckOrder: z.array(CardId), salt: z.string() }).optional(),
    /** `started.deckHash`, kept so a phone that joined by snapshot can still verify the deck revealed by `ended`. */
    deckHash: z.string().optional(),
    /** Public rules state from the last `rules` event; absent in games without `turn`/`rules`. */
    rules: RulesView.optional(),
  });

/** Full game state, server/host only. */
export const GameState = gameState(CardSlot);
export type GameState = z.infer<typeof GameState>;

/** Game state as one viewer sees it (Engine.redactState); what clients hold and render. */
export const Snapshot = gameState(ViewCard);
export type Snapshot = z.infer<typeof Snapshot>;
