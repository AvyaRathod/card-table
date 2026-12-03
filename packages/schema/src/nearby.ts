import { z } from 'zod';

/**
 * "Nearby (same network)" presence + invites over `GET /nearby/ws`. The server groups sockets by a salted hash of
 * the client's network (IPv4 address / IPv6 /64) and never sends that hash or any IP back.
 */
const Id = z.string().min(1).max(64); // profile device id (random UUID, not a secret)
const Name = z.string().trim().min(1).max(40);
const Code = z.string().regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

export const NearbyPerson = z.strictObject({ id: Id, name: Name });
export type NearbyPerson = z.infer<typeof NearbyPerson>;

export const NearbyClientMsg = z.discriminatedUnion('type', [
  /** First message, and again whenever name or visibility changes. `visible: false` = see others, don't be listed. */
  z.strictObject({ type: z.literal('hello'), id: Id, name: Name, visible: z.boolean() }),
  /** GM invites person `to` (same network only) to room `code` running `game`. */
  z.strictObject({ type: z.literal('invite'), to: Id, code: Code, game: z.string().trim().min(1).max(60), from: Name }),
  /** Answer to an invite from `to`. */
  z.strictObject({ type: z.literal('inviteReply'), to: Id, accepted: z.boolean() }),
]);
export type NearbyClientMsg = z.infer<typeof NearbyClientMsg>;

export const NearbyServerMsg = z.discriminatedUnion('type', [
  /** Everyone else visible on this network right now (never includes the receiver). */
  z.strictObject({ type: z.literal('presence'), people: z.array(NearbyPerson) }),
  z.strictObject({ type: z.literal('invite'), fromId: Id, from: Name, code: Code, game: z.string() }),
  /** `fromId`/`name` = the invitee who answered. */
  z.strictObject({ type: z.literal('inviteReply'), fromId: Id, name: Name, accepted: z.boolean() }),
  /** `to` = the invite target this is about, when there is one. */
  z.strictObject({ type: z.literal('error'), code: z.enum(['rate-limited', 'not-here', 'bad-message']), to: Id.optional() }),
]);
export type NearbyServerMsg = z.infer<typeof NearbyServerMsg>;
