import { z } from 'zod';
import type { CafePublic } from './cafe';
import { ScanId } from './qr';
import type { LoyaltyGain, LoyaltyShare, LoyaltyView } from './loyalty';

// A cafe's tables, live: one Floor Durable Object a cafe. Things are done over HTTP (each call is checked);
// the sockets only tell. Nobody is ever sent a table's QR token.
//
// Guests   POST /tables/api/look   TableLookAt  → TableLook
//          POST /tables/api/open   TableOpen    → TableSeat (403 {error, need: 'presence'} when not shown to be there)
//          POST /tables/api/join   TableJoin    → TableSeat (403 wrong code; 429 {error, waitSeconds})
//          POST /tables/api/leave  PhoneAuth    → {ok}
//          POST /tables/api/room   PhoneAuth    → {room} : a seat in the group's room again (the room was lost or replaced)
//          POST /tables/api/loyalty/*: see loyalty.ts
//          GET  /tables/api/ws?cafe=<id>        first message GuestHello; then GuestMsg
// Staff    /partner/api/:cafeId/floor
//          POST /ticket → {ticket}: one use, 30 seconds. GET /tables/api/staff-ws?cafe=<id>, first message {type:'hello', ticket}; then StaffMsg
//          POST /tables/:tableId/<action> StaffAction bodies → StaffTable
//            seat {} | opening-code {} | new-code {} | remove {phone} | restart {} | clear {} | party {size}

const Token = z.string().regex(/^[\w-]{22}$/);
const Uuid = z.uuid();
const Name = z.string().trim().min(1).max(40);
/** Random and made by the phone: only for counting wrong codes. Never stored in the database. */
const Device = z.string().min(8).max(64).optional();

export const OPENED_BY = ['wifi', 'location', 'staff_code', 'staff'] as const;
export type OpenedBy = (typeof OPENED_BY)[number];
export type EndReason = 'paid' | 'cleared' | 'idle' | 'restarted';

/** `phone`: the token of a seat this phone may still hold there. `scan`: only when the code was just scanned. */
export const TableLookAt = z.strictObject({ token: Token, phone: Token.optional(), scan: ScanId.optional() });
export type TableLook = {
  cafe: CafePublic;
  table: { id: string; label: string };
  /** `locked`: opens only with a code from staff. `yours`: this phone is already at the table. */
  state: 'free' | 'open' | 'locked' | 'yours';
  /** The cafe's guest Wi-Fi, if it gave one. */
  wifi: Wifi | null;
  /** This phone is on a network the cafe saved: it can open the table without being asked anything. */
  onWifi: boolean;
  /** The cafe set its place, so checking the phone's location can work. */
  canLocate: boolean;
};
export type Wifi = { name: string; password: string };

export const Proof = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('wifi') }),
  z.strictObject({ by: z.literal('location'), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000) }),
  z.strictObject({ by: z.literal('code'), code: z.string().regex(/^\d{6}$/) }),
]);
export type Proof = z.infer<typeof Proof>;
export const TableOpen = z.strictObject({ token: Token, name: Name, proof: Proof, device: Device, scan: ScanId.optional() });
export const TableJoin = z.strictObject({ token: Token, name: Name, code: z.string().regex(/^\d{4}$/), device: Device, scan: ScanId.optional() });
/** `room.seatToken` goes into the phone's normal seat record, so the room page works as for any room. */
export type TableSeat = { cafeId: string; tableId: string; label: string; phone: string; code: string; room: { code: string; seatToken: string; host: boolean } };
export const PhoneAuth = z.strictObject({ cafeId: Uuid, phone: Token });

export type BillStatus = 'requested' | 'ready' | 'paid';
/** `amount` in minor units (paise, cents); null = not entered, or the cafe keeps it off phones. */
export type BillView = { status: BillStatus; amount: number | null; currency: string };

export const GuestHello = z.strictObject({ type: z.literal('hello'), phone: Token });
/** Games on one phone have no room: the phone says when one starts and stops. */
export const GuestClientMsg = z.discriminatedUnion('type', [GuestHello, z.strictObject({ type: z.literal('solo'), game: z.string().max(64).nullable() })]);
export type GuestClientMsg = z.infer<typeof GuestClientMsg>;
export type GuestMsg =
  | { type: 'table'; label: string; since: string; code: string; phones: number; roomCode: string | null; wifi: Wifi | null; bill: BillView | null; offers: OfferView[]; loyalty: LoyaltyView | null }
  /** The phone is no longer at the table. */
  | { type: 'over'; why: EndReason | 'removed' | 'left'; loyalty?: LoyaltyGain };

/** An offer due at this table and not closed for good. `code`: claimed, to show to staff. */
export type OfferView = {
  id: string;
  headline: string;
  text: string;
  terms: string;
  image: string | null;
  /** When it came due (ISO). */
  since: string;
  /** Closed on this phone: only listed in the table sheet. */
  closed: boolean;
  claim: { code: string; until: string } | null;
  redeemed: boolean;
};

export type StaffTable = {
  id: string;
  label: string;
  seats: number | null;
  state: 'free' | 'open' | 'locked';
  lockedUntil: string | null;
  openingCode: { code: string; until: string } | null;
  session: {
    id: string;
    since: string;
    openedBy: OpenedBy;
    code: string;
    /** Phones at the table; names are shown to staff now and never stored. */
    phones: { id: string; name: string; connected: boolean }[];
    /** People playing in the room who are not at the table. */
    remote: number;
    game: string | null;
    playSeconds: number;
    partySize: number | null;
    bill: BillView | null;
    /** Members signed in at the table; null = the cafe has no programme. */
    loyalty: { members: number; share: LoyaltyShare } | null;
  } | null;
};
export type StaffMsg = { type: 'floor'; tables: StaffTable[] };
export const StaffHello = z.strictObject({ type: z.literal('hello'), ticket: Token });
export const StaffRemove = z.strictObject({ phone: Uuid });
export const StaffParty = z.strictObject({ size: z.number().int().min(1).max(60).nullable() });
