import { z } from 'zod';
import { QrStyle } from './qr';
import { Theme } from './theme';

// Partner cafes: what the API takes and gives. The plan is docs/partner-cafes/BUILD-PROMPT.md.
//
// Public            GET  /cafes/api/by-slug/:slug            CafePublic (404 when unknown or paused)
//                   GET  /cafes/api/by-id/:id                CafePublic
//                   GET  /cafes/api/of-room/:CODE            {cafe: CafePublic | null}: whose look a room wears
//                   GET  /cafes/api/images/:id               the picture
//                   POST /cafes/api/invites/look   {token}   InviteView
//                   POST /cafes/api/invites/accept {token, agree?: AgreementSign}   CafeMembership (signed in)
// Super admin       GET  /admin/api/cafes                    {cafes: CafeRow[]}
//                   POST /admin/api/cafes   CafeCreate       CafeRow
//                   PATCH /admin/api/cafes/:id {status}      CafeRow
// Members           /partner/api/:cafeId + (staff may use the ones marked *)
//                   GET* '' CafeSettings | PATCH '' CafeEdit → CafeSettings
//                   GET /games, PUT /games CafeGames → CafeGames
//                   /packs, /packs/:id, /packs/:id/items, /items/:id: like /admin/api, for the cafe's own packs; the shared ones are listed too, to read, copy (POST {copy: id}) and show or hide (PATCH {enabled})
//                   GET* /tables {tables: CafeTable[]} | POST /tables {labels} → {tables} (the whole list)
//                   PATCH /tables/:id CafeTableEdit → CafeTable | POST /tables/:id/new-qr → CafeTable | DELETE /tables/:id → {ok}
//                   /links: see qr.ts
//                   GET* /networks {networks: CafeNetwork[], here: boolean} | POST* /networks {label} → same | DELETE /networks/:id → same
//                   POST /images?kind=logo|promo (raw bytes) → {id}
//                   GET /agreement {signed: SignedAgreement | null}
//                   GET /people CafePeople | DELETE /people/:userId → CafePeople
//                   POST /invites {role} → {token, expiresAt} | DELETE /invites/:id → CafePeople
//                   /floor/*: see floor.ts

export const CafeRole = z.enum(['admin', 'staff']);
export type CafeRole = z.infer<typeof CafeRole>;
export type CafeMembership = { id: string; name: string; role: CafeRole };

export const CafeSlug = z.string().regex(/^[a-z0-9-]{3,40}$/, 'use 3-40 small letters, numbers and dashes');
/** Our own addresses (pages, API routes, and names a later subdomain needs): a cafe at one of them would never open. */
export const RESERVED_SLUGS = [
  'about', 'admin', 'all-games', 'api', 'app', 'banter', 'cafes', 'cards', 'cardtable', 'challenges', 'content', 'create', 'dev', 'fixtures', 'friend', 'friends', 'game-requests', 'games', 'help', 'invite', 'join', 'mail', 'nearby', 'night',
  'partner', 'play', 'privacy', 'profile', 'room', 'rooms', 'signin', 'staff', 'static', 'status', 'support', 'tables', 'test', 'venue-enquiries', 'venues', 'versus', 'www',
];
const Uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const Name = z.string().trim().min(1).max(40);
/** Named zones only: Postgres reads an offset like +05:30 the other way round. */
const Timezone = z.string().max(64).regex(/^[A-Za-z]/, 'not a time zone').refine((tz) => {
  try {
    return !!new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    return false;
  }
}, 'not a time zone');
const Currency = z.string().regex(/^[A-Z]{3}$/, 'a currency code like INR');

export const CafeGames = z.strictObject({
  hidden: z.array(z.string().max(64)).max(500),
  /** Shown first, in this order. */
  featured: z.array(z.string().max(64)).max(12),
});
export type CafeGames = z.infer<typeof CafeGames>;

/** All that anyone may know about a cafe. Never its Wi-Fi, place, contact, people or numbers. */
export type CafePublic = { id: string; slug: string; name: string; /** Image id. */ logo: string | null; theme: Theme | null; welcome: string; games: CafeGames };

export const CafeCreate = z.strictObject({
  name: Name,
  slug: CafeSlug.regex(/^[^-].*[^-]$/, 'start and end with a letter or number').refine((s) => !RESERVED_SLUGS.includes(s), 'Banter uses this address itself; pick another'),
  timezone: Timezone,
  currency: Currency,
});
export type CafeCreate = z.infer<typeof CafeCreate>;
export type CafeStatus = 'active' | 'paused';
export type CafeRow = { id: string; slug: string; name: string; status: CafeStatus; tables: number; admins: number; createdAt: string; /** When its agreement was first signed. */ agreedAt: string | null };

/** Length in UTF-8. */
const bytes = (s: string) => encodeURIComponent(s).replace(/%../g, 'x').length;
/** What a cafe admin may change; only the fields sent are changed. `theme` null = Banter's look. Slug and status are the super admin's. */
export const CafeEdit = z
  .strictObject({
    name: Name,
    timezone: Timezone,
    currency: Currency,
    welcome: text(160),
    website: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(200)]),
    contact: text(120),
    theme: Theme.nullable(),
    logoId: Uuid.nullable(),
    showBillAmount: z.boolean(),
    loyaltyOn: z.boolean(),
    /** What earns a guest one point, in minor units. */
    loyaltySpend: z.number().int().min(1).max(100_000_000),
    place: z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(),
    radiusM: z.number().int().min(50).max(1000),
    /** The guest network; null = none to show. An empty password is an open network. */
    wifi: z.strictObject({
      name: z.string().min(1).refine((s) => bytes(s) <= 32, 'a Wi-Fi name is at most 32 characters'),
      password: z.string().refine((s) => s === '' || (s.length >= 8 && s.length <= 63), 'a Wi-Fi password is 8 to 63 characters'),
    }).nullable(),
    /** Print a "Join our Wi-Fi" code on the table cards. */
    wifiOnCard: z.boolean(),
    /** null = plain. */
    qrStyle: QrStyle.nullable(),
  })
  .partial();
export type CafeEdit = z.infer<typeof CafeEdit>;
/** For staff, `contact`, `place` and `wifi` are null/''. */
export type CafeSettings = Required<CafeEdit> & { id: string; slug: string; status: CafeStatus; role: CafeRole; /** Loyalty programmes are switched on in /admin. */ loyaltyOpen: boolean };

export const TableLabel = z.string().trim().min(1).max(20);
export const CafeTablesAdd = z.strictObject({ labels: z.array(TableLabel).min(1).max(60) });
export const CafeTableEdit = z.strictObject({ label: TableLabel, seats: z.number().int().min(1).max(40).nullable(), position: z.number().int().min(0).max(1000) }).partial();
export type CafeTableEdit = z.infer<typeof CafeTableEdit>;
/** `token` (what the QR holds) only for cafe admins; null for staff. */
export type CafeTable = { id: string; label: string; seats: number | null; position: number; token: string | null };

export type CafeNetwork = { id: string; label: string; addedAt: string };
export type CafePeople = {
  members: { userId: string; /** Mobile number; an email address for someone from before those. */ account: string; role: CafeRole; you: boolean }[];
  invites: { id: string; role: CafeRole; expiresAt: string }[];
};
/** `state`: only `open` can be accepted. */
export type InviteView = { cafe: string; role: CafeRole; state: 'open' | 'used' | 'expired'; /** Accepting it takes a signed agreement: the cafe's first admin. */ agree: boolean };
export const IMAGE_MAX_BYTES = 300_000;
