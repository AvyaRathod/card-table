import { z } from 'zod';
import { Intent, RedactedEvent, Role, Seat, SeatId, Snapshot } from './state';

/**
 * One Draw & Guess drawing step: a line through `pts` (x,y pairs on a 0–1000 square), or clear / undo the last line.
 * Drawings travel beside the game log: the room relays them and keeps only the current turn's.
 */
export const DrawOp = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('line'),
    pts: z.array(z.number().int().min(0).max(1000)).min(2).max(400),
    color: z.enum(['ink', 'red', 'blue', 'green', 'orange']),
    width: z.number().int().min(1).max(4),
  }),
  z.strictObject({ kind: z.literal('clear') }),
  z.strictObject({ kind: z.literal('undo') }),
]);
export type DrawOp = z.infer<typeof DrawOp>;

/** Messages a phone sends to the room (online: WebSocket JSON; local: WebRTC data channel JSON). */
export const ClientMsg = z.discriminatedUnion('type', [
  /**
   * First message on every connection. With `seatToken` = rejoin that seat and resume after `lastSeq`
   * (0 = need a full snapshot). Without it = ask to join; `name` is shown to the GM in the lobby.
   * `game` = which of the room's games `lastSeq` counts in (see `reset`); absent = the first.
   */
  z.strictObject({
    type: z.literal('hello'),
    roomCode: z.string().min(1),
    seatToken: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    lastSeq: z.number().int().nonnegative(),
    game: z.number().int().positive().optional(),
  }),
  /** `reqId` is unique per seat; the room applies a given reqId at most once (retries are safe). */
  z.strictObject({ type: z.literal('intent'), reqId: z.string().min(1), intent: Intent }),
  /** Client saw a gap; resend events after `fromSeq` (room may answer with a snapshot instead). */
  z.strictObject({ type: z.literal('resync'), fromSeq: z.number().int().nonnegative() }),
  /** Draw & Guess: the drawer's next drawing step for turn `turn` (anyone else's, or another turn's, is ignored). */
  z.strictObject({ type: z.literal('draw'), turn: z.number().int().positive(), op: DrawOp }),
]);
export type ClientMsg = z.infer<typeof ClientMsg>;

/** A seat as listed in the lobby, with live connection status. */
export const LobbySeat = Seat.extend({ connected: z.boolean() });
export type LobbySeat = z.infer<typeof LobbySeat>;

/**
 * A game night: one room, many games. `games` = the finished ones, oldest first (`winners` = seats; empty = nobody won);
 * `scores` = everyone who played, most wins first. `ended` = the host closed the night: show the final leaderboard.
 */
export const Night = z.strictObject({
  games: z.array(z.strictObject({ name: z.string(), winners: z.array(SeatId) })),
  scores: z.array(z.strictObject({ seat: SeatId, name: z.string(), wins: z.number().int(), played: z.number().int() })),
  ended: z.boolean(),
});
export type Night = z.infer<typeof Night>;

/** Why the room refused a connection or message. */
export const ErrorCode = z.enum(['room-not-found', 'room-closed', 'bad-token', 'denied', 'rate-limited', 'bad-message']);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Messages the room sends to a phone. Every event/snapshot is already redacted for that phone's seat. */
export const ServerMsg = z.discriminatedUnion('type', [
  /** Seat confirmed (rejoin or GM approval). Store `seatToken` to rejoin later. `snapshot` is null before the game starts, and also on a resume where the missed events follow as `event` messages (treat null + lastSeq > 0 as "events follow"). */
  z.strictObject({
    type: z.literal('welcome'),
    seat: SeatId,
    role: Role,
    seatToken: z.string().min(1),
    snapshot: Snapshot.nullable(),
    turnAt: z.number().nullable().optional(),
    /** Number of the room's current game; absent = the first. */
    game: z.number().int().positive().optional(),
  }),
  /** The room went back to its lobby for game number `game`, seats kept: drop the old game (state, seq, unsent intents). */
  z.strictObject({ type: z.literal('reset'), game: z.number().int().positive() }),
  /**
   * One committed event, in seq order. `reqId` is set only on the copy sent to the seat whose intent caused it.
   * `turnAt` (also on welcome and snapshot): server ms when the running clock (turn timer or a rules deadline) runs
   * out after this, null = nothing ticking; absent = unchanged. Screens count down from it.
   */
  z.strictObject({ type: z.literal('event'), event: RedactedEvent, reqId: z.string().optional(), turnAt: z.number().nullable().optional() }),
  /** The intent with this reqId was refused; roll back any optimistic apply. */
  z.strictObject({ type: z.literal('reject'), reqId: z.string(), reason: z.string() }),
  /** Full redacted state; replaces whatever the client holds. */
  z.strictObject({ type: z.literal('snapshot'), snapshot: Snapshot, turnAt: z.number().nullable().optional() }),
  /** Who is seated and who needs the GM's answer (`pending`: not those already let in who wait for a game to end). Sent on any change. */
  z.strictObject({
    type: z.literal('lobby'),
    seats: z.array(LobbySeat),
    pending: z.array(z.strictObject({ joinId: z.string(), name: z.string() })),
    /** GM's pre-chosen successor, if any. */
    successor: SeatId.nullable().optional(),
    /** Open GM-handover votes: candidate seat → number of votes. */
    votes: z.record(z.string(), z.number().int()).optional(),
    /** The game being played (from the room's GameDef), so joiners know what they joined; absent = the host hasn't picked one. */
    game: z.strictObject({ id: z.string().optional(), name: z.string() }).optional(),
    /** Only in a game night room. */
    night: Night.optional(),
    /** A game has started and is running: seats without the game yet show a "starting" screen, not the lobby. */
    playing: z.boolean().optional(),
    /** The last game has ended and the host hasn't picked the next one yet. */
    over: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('error'), code: ErrorCode, message: z.string() }),
  /** Draw & Guess: drawing steps for turn `turn`; `reset` = the whole drawing so far (on connect), else to append. */
  z.strictObject({ type: z.literal('drawing'), turn: z.number().int().positive(), ops: z.array(DrawOp), reset: z.boolean().optional() }),
]);
export type ServerMsg = z.infer<typeof ServerMsg>;
