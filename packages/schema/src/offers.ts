import { z } from 'zod';
import type { ScanNumbers } from './qr';

// Offers (promotions), bills and numbers of a partner cafe.
//
// Guests   POST /tables/api/offers/:id/shown | closed | claim   PhoneAuth → {ok}   (the socket then sends the new state)
//          POST /tables/api/bill          PhoneAuth → {ok}: ask for the bill
//          POST /tables/api/bill/cancel   PhoneAuth → {ok}: only while still 'requested'
// Members  /partner/api/:cafeId + (staff may use the ones marked *)
//          GET /offers → {offers: Offer[]} | POST /offers OfferEdit → Offer (a draft, last in order)
//          PATCH /offers/:id OfferEdit (some fields) → Offer | DELETE /offers/:id → {ok} (only when never redeemed; else 409: pause it)
//          POST /offers/:id/state OfferState → Offer | PUT /offers/order {ids} → {offers}
//          POST* /redeem/look {code} → RedeemView | POST* /redeem {code} → RedeemView
//          POST* /floor/tables/:tableId/bill BillEdit → StaffTable
//          GET* /bills/recent → {bills: RecentBill[]}: ended less than 24 hours ago | PATCH* /bills/:sessionId {amount} → RecentBill
//          GET /numbers?from=YYYY-MM-DD&to=YYYY-MM-DD → Numbers | GET /numbers.csv?from&to (in the cafe's time zone, both days included, a year at most)
// Super    GET /admin/api/cafes/numbers?from&to → {cafes: (Numbers & {id, name})[]}

const Uuid = z.uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(Date.parse(d) || 0).toISOString().startsWith(d), 'not a date');
/** Minutes after midnight in the cafe's time zone. */
const Minute = z.number().int().min(0).max(1439);

export const OfferTrigger = z.discriminatedUnion('on', [
  z.strictObject({ on: z.literal('open') }),
  z.strictObject({ on: z.literal('minutes'), minutes: z.number().int().min(5).max(240) }),
  z.strictObject({ on: z.literal('games'), games: z.number().int().min(1).max(20) }),
]);
export type OfferTrigger = z.infer<typeof OfferTrigger>;

const fields = {
  headline: z.string().trim().min(1).max(60),
  text: z.string().trim().max(240),
  terms: z.string().trim().max(300),
  imageId: Uuid.nullable(),
  trigger: OfferTrigger,
  /** Phones at the table; null = no limit. */
  minGroup: z.number().int().min(1).max(40).nullable(),
  maxGroup: z.number().int().min(1).max(40).nullable(),
  from: Day.nullable(),
  /** Last day, included. */
  until: Day.nullable(),
  /** 1 = Monday … 7 = Sunday; the day the hours began on, when they cross midnight. */
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  /** null = all day. `end` before `start` crosses midnight. */
  hours: z.strictObject({ start: Minute, end: Minute }).nullable(),
  perSession: z.number().int().min(1).max(5),
  totalCap: z.number().int().min(1).max(100_000).nullable(),
};
export const OfferEdit = z.strictObject(fields);
export type OfferEdit = z.infer<typeof OfferEdit>;
export const OfferPatch = OfferEdit.partial();
/** Turning on needs `allowed: true`: the cafe says the offer is allowed where it is, alcohol rules included. */
export const OfferState = z.discriminatedUnion('state', [z.strictObject({ state: z.literal('on'), allowed: z.literal(true) }), z.strictObject({ state: z.literal('paused') })]);
export type Offer = OfferEdit & {
  id: string;
  state: 'draft' | 'on' | 'paused';
  results: { shown: number; closed: number; claimed: number; redeemed: number };
};
export const OffersOrder = z.strictObject({ ids: z.array(Uuid).max(100) });

/** 6 symbols of the room alphabet. */
export const RedeemCode = z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/) });
/** `redeemed`: when this answers a redeem that worked. */
export type RedeemView = { headline: string; text: string; terms: string; table: string; phones: number; partySize: number | null; until: string; redeemed: boolean };

/** The largest bill, in minor units: room for currencies with small units, such as 10 million rupiah and up. */
export const BILL_MAX = 100_000_000_000;
const Amount = z.number().int().min(0).max(BILL_MAX);
/** `ready`: the guests are told. `paid`: ends the session; `amount` may come here instead. In minor units. */
export const BillEdit = z.discriminatedUnion('status', [z.strictObject({ status: z.literal('ready'), amount: Amount.nullable() }), z.strictObject({ status: z.literal('paid'), amount: Amount.nullable().optional() })]);
export type BillEdit = z.infer<typeof BillEdit>;
export const BillFix = z.strictObject({ amount: Amount });
export type RecentBill = { sessionId: string; table: string; paidAt: string; amount: number | null; currency: string };

/**
 * How many minor units make one: 100 for INR and EUR, 1 for JPY, 1000 for KWD (ISO 4217). A fixed list, not Intl: phones
 * disagree there on some (IDR), and the same bill must never read 100 times bigger on one of them.
 */
export const minorUnits = (currency: string) =>
  /^(BIF|CLP|DJF|GNF|ISK|JPY|KMF|KRW|PYG|RWF|UGX|UYI|VND|VUV|XAF|XOF|XPF)$/.test(currency) ? 1 : /^(BHD|IQD|JOD|KWD|LYD|OMR|TND)$/.test(currency) ? 1000 : 100;

type Side = { sessions: number; averageStaySeconds: number; averageBill: number; perTableHour: number };
export type Numbers = {
  currency: string;
  timezone: string;
  sessions: number;
  /** Left out of the averages. */
  leftOut: { restarted: number; short: number };
  /** Ended by themselves: their end is the last activity seen. */
  estimated: number;
  averageStaySeconds: number | null;
  averagePhones: number | null;
  /** Only sessions whose group size staff entered. */
  averageParty: { people: number; sessions: number } | null;
  playedShare: number | null;
  /** By hour of the day (0-23), the average number of tables in use. */
  byHour: number[];
  games: { gameId: string; plays: number; minutes: number }[];
  bills: { paid: number; average: number | null; perPerson: number | null; perTableHour: number | null };
  offers: { id: string; headline: string; shown: number; closed: number; claimed: number; redeemed: number }[];
  /** Sessions with a game against those without; null until both sides have 30 paid ones. */
  compare: { played: Side; didNot: Side } | null;
  scans: ScanNumbers;
};
export const COMPARE_MIN = 30;
