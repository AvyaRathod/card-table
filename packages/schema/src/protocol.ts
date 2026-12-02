import { z } from 'zod';
import { Intent, RedactedEvent, Role, Seat, SeatId, Snapshot } from './state';

/** Messages a phone sends to the room (online: WebSocket JSON; local: WebRTC data channel JSON). */
export const ClientMsg = z.discriminatedUnion('type', [
  /**
   * First message on every connection. With `seatToken` = rejoin that seat and resume after `lastSeq`
   * (0 = need a full snapshot). Without it = ask to join; `name` is shown to the GM in the lobby.
   */
  z.strictObject({
    type: z.literal('hello'),
    roomCode: z.string().min(1),
    seatToken: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    lastSeq: z.number().int().nonnegative(),
  }),
  /** `reqId` is unique per seat; the room applies a given reqId at most once (retries are safe). */
  z.strictObject({ type: z.literal('intent'), reqId: z.string().min(1), intent: Intent }),
  /** Client saw a gap; resend events after `fromSeq` (room may answer with a snapshot instead). */
  z.strictObject({ type: z.literal('resync'), fromSeq: z.number().int().nonnegative() }),
]);
export type ClientMsg = z.infer<typeof ClientMsg>;

/** A seat as listed in the lobby, with live connection status. */
export const LobbySeat = Seat.extend({ connected: z.boolean() });
export type LobbySeat = z.infer<typeof LobbySeat>;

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
  }),
  /** One committed event, in seq order. `reqId` is set only on the copy sent to the seat whose intent caused it. */
  z.strictObject({ type: z.literal('event'), event: RedactedEvent, reqId: z.string().optional() }),
  /** The intent with this reqId was refused; roll back any optimistic apply. */
  z.strictObject({ type: z.literal('reject'), reqId: z.string(), reason: z.string() }),
  /** Full redacted state; replaces whatever the client holds. */
  z.strictObject({ type: z.literal('snapshot'), snapshot: Snapshot }),
  /** Who is seated and who is waiting for GM approval. Sent on any change. */
  z.strictObject({
    type: z.literal('lobby'),
    seats: z.array(LobbySeat),
    pending: z.array(z.strictObject({ joinId: z.string(), name: z.string() })),
    /** GM's pre-chosen successor, if any. */
    successor: SeatId.nullable().optional(),
    /** Open GM-handover votes: candidate seat → number of votes. */
    votes: z.record(z.string(), z.number().int()).optional(),
    /** The game being played (from the room's GameDef), so joiners know what they joined. */
    game: z.strictObject({ id: z.string().optional(), name: z.string() }).optional(),
  }),
  z.strictObject({ type: z.literal('error'), code: ErrorCode, message: z.string() }),
]);
export type ServerMsg = z.infer<typeof ServerMsg>;
