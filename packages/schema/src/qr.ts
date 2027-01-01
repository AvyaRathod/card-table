import { z } from 'zod';
import { contrast } from './theme';

// How a cafe's QR codes look, its tagged links, and the count of scans.
//
// Admin    PATCH /partner/api/:cafeId {qrStyle}            (part of CafeEdit)
//          GET /partner/api/:cafeId/links {links: CafeLink[]} | POST /links {label} → CafeLink | PATCH /links/:id {label} → CafeLink | DELETE /links/:id → {ok}
// Public   GET  /q/:code                   → 302 to the cafe's page, /c?via=<code>#<slug>. A removed link still gets there; it is only not counted.
//          POST /cafes/api/scans ScanSeen  → {ok} (also when nothing was counted: a phone has no use for the reason)
// A table's scan is counted by POST /tables/api/look {scan}, and marked `joined` by /open and /join {scan}: see floor.ts.

/** A code is always on white. This much contrast and a camera reads it in poor light. */
export const QR_CONTRAST = 4.5;
export const QrStyle = z.strictObject({
  color: z.string().regex(/^#[0-9a-f]{6}$/).refine((c) => contrast(c, '#ffffff') >= QR_CONTRAST, 'this colour is too light for a camera to read'),
  /** The small squares. */
  dots: z.enum(['square', 'rounded', 'circle']),
  /** The three big squares in the corners. */
  corners: z.enum(['square', 'rounded', 'circle']),
  /** The cafe's logo in the middle; nothing shows while there is no logo. */
  logo: z.boolean(),
});
export type QrStyle = z.infer<typeof QrStyle>;
export const PLAIN_QR: QrStyle = { color: '#000000', dots: 'square', corners: 'square', logo: false };

/**
 * One scan: random, made by the phone, and used again only for the same code within SCAN_AGAIN_MS, so a reload or a second
 * scan isn't counted twice. Not an IP address: every phone on a cafe's Wi-Fi shares one. It says nothing about who scanned.
 */
export const ScanId = z.uuid();
export const SCAN_AGAIN_MS = 60 * 60_000;
export const LinkCode = z.string().regex(/^[a-z0-9]{8}$/);
export const ScanSeen = z.strictObject({ link: LinkCode, scan: ScanId });

export const LINKS_MAX = 50;
export const CafeLinkEdit = z.strictObject({ label: z.string().trim().min(1).max(40) });
export type CafeLink = { id: string; label: string; code: string; createdAt: string };

/** Part of Numbers. `joined`: the phone went on to sit at the table. */
export type ScanNumbers = {
  tables: { scans: number; joined: number };
  links: number;
  /** Every table and link on the list now, also without a scan; those since removed only when they had one. Most scans first. */
  byTable: { id: string; label: string; scans: number; joined: number }[];
  byLink: { id: string; label: string; scans: number }[];
  /** Tables and links together, 24 totals by hour of the cafe's day. */
  byHour: number[];
  /** Tables and links together, every day of the range that has begun, in order. */
  byDay: { day: string; scans: number }[];
};
