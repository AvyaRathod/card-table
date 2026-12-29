import type { OfferEdit, OfferView, RedeemView } from '@cardtable/schema';
import type { Sql } from 'postgres';

// A table's offers: when one is due, and what became of it. The Floor (floor.ts) keeps the state; the routes are in offers.ts.

const MIN = 60_000;
/** At most one offer comes due at a table in this time. */
export const GAP_MS = 30 * MIN;
export const CLAIM_MS = 15 * MIN;

/** An offer that is on. `redeemed` = how often it was used, at every table, ever. */
export type LiveOffer = OfferEdit & { id: string; redeemed: number };
/** An offer that came due at a table, with the words the guests saw. `told` = which events are recorded already: each counts once a table. */
export type TableOffer = {
  id: string;
  since: number;
  headline: string;
  text: string;
  terms: string;
  image: string | null;
  told: ('shown' | 'closed' | 'claimed')[];
  /** Phones that closed it, by id. */
  closedBy: string[];
  claim?: { id: string; code: string; at: number; until: number };
  /** The claim was used. `used` = how often this table has used the offer. */
  redeemed: boolean;
  used: number;
};
/** What decides whether an offer is due. `playMs` = the play clock now, `playing` = it runs. */
export type OfferSession = { phones: number; playMs: number; playing: boolean; finished: number; offers: TableOffer[] };

// ---- When

const clocks = new Map<string, Intl.DateTimeFormat>();
/** Day, day of the week (1 = Monday) and minutes after midnight on the cafe's own clock. */
function wall(at: number, timezone: string) {
  let f = clocks.get(timezone);
  if (!f) clocks.set(timezone, (f = new Intl.DateTimeFormat('en', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>;
  return { midnight: Date.UTC(p.year, p.month - 1, p.day), minute: p.hour * 60 + p.minute };
}

/** Is `at` within the offer's dates, days and hours? Hours that cross midnight belong to the day they began on. */
function inHours(o: LiveOffer, at: number, timezone: string): boolean {
  const { midnight, minute } = wall(at, timezone);
  let began = midnight;
  if (o.hours) {
    const { start, end } = o.hours;
    if (start < end ? minute < start || minute >= end : minute < start && minute >= end) return false;
    if (start > end && minute < end) began -= 24 * 60 * MIN;
  }
  const day = new Date(began);
  const date = day.toISOString().slice(0, 10);
  return o.days.includes(day.getUTCDay() || 7) && (!o.from || date >= o.from) && (!o.until || date <= o.until);
}

/** The first moment from `at` on, within a day, that is in the offer's hours; null = none. */
function opensAt(o: LiveOffer, at: number, timezone: string): number | null {
  if (inHours(o, at, timezone)) return at;
  const wait = ((o.hours?.start ?? 0) - wall(at, timezone).minute + 1440) % 1440 || 1440;
  // The clocks may change on the way, by an hour or (Lord Howe Island) half of one.
  const guesses = [-60, -30, 0, 30, 60].map((m) => at - (at % MIN) + (wait + m) * MIN);
  return guesses.find((t) => t > at && inHours(o, t, timezone)) ?? null;
}

/** When this offer's trigger, group and limits are met, if the table goes on as it does now; null = not without a change. */
function readyAt(o: LiveOffer, s: OfferSession, now: number): number | null {
  const given = s.offers.find((x) => x.id === o.id);
  if (given && !given.redeemed) return null; // never shown again, only after it was used
  const used = given?.used ?? 0;
  if (used >= o.perSession || usedUp(o)) return null;
  if (s.phones < (o.minGroup ?? 1) || s.phones > (o.maxGroup ?? Infinity)) return null;
  if (o.trigger.on === 'games') return s.finished >= o.trigger.games * (used + 1) ? now : null;
  if (o.trigger.on === 'open') return now;
  const left = o.trigger.minutes * MIN * (used + 1) - s.playMs;
  return left <= 0 ? now : s.playing ? now + left : null;
}

const gapEnds = (s: OfferSession) => Math.max(...s.offers.map((o) => o.since + GAP_MS), 0);
export const usedUp = (o: LiveOffer) => o.totalCap !== null && o.redeemed >= o.totalCap;

/** The offer to give this table now: the first in the cafe's order that is due, and none within half an hour of the last. */
export function dueOffer(offers: LiveOffer[], s: OfferSession, now: number, timezone: string): LiveOffer | null {
  if (now < gapEnds(s)) return null;
  return offers.find((o) => readyAt(o, s, now) === now && inHours(o, now, timezone)) ?? null;
}

/** When to ask `dueOffer` again if nothing changes at the table (null = no moment within a day). */
export function nextOffer(offers: LiveOffer[], s: OfferSession, now: number, timezone: string): number | null {
  const times = offers.flatMap((o) => {
    const ready = readyAt(o, s, now);
    return (ready !== null && opensAt(o, Math.max(ready, gapEnds(s)), timezone)) || [];
  });
  return times.length ? Math.min(...times) : null;
}

// ---- What becomes of it

/** The table's offers with this one just come due (again, if it was used before). */
export const give = (offers: TableOffer[], o: LiveOffer, now: number): TableOffer[] => [
  ...offers.filter((x) => x.id !== o.id),
  { id: o.id, since: now, headline: o.headline, text: o.text, terms: o.terms, image: o.imageId, told: [], closedBy: [], redeemed: false, used: offers.find((x) => x.id === o.id)?.used ?? 0 },
];

/** A claim that can still be used. */
export const liveClaim = (o: TableOffer, now: number) => (!o.redeemed && o.claim && o.claim.until > now ? o.claim : null);

/** What one phone sees. An offer switched off or used up goes away, unless the table holds a code for it or has used it. */
export const offerViews = (offers: TableOffer[], live: LiveOffer[], phone: string, now: number): OfferView[] =>
  offers.flatMap((o) => {
    const claim = liveClaim(o, now);
    if (!claim && !o.redeemed && !live.some((l) => l.id === o.id && !usedUp(l))) return [];
    const { id, headline, text, terms, image, redeemed } = o;
    return { id, headline, text, terms, image, since: new Date(o.since).toISOString(), closed: o.closedBy.includes(phone), claim: claim && { code: claim.code, until: new Date(claim.until).toISOString() }, redeemed };
  });

export const redeemView = (o: TableOffer, table: string, phones: number, partySize: number | null): RedeemView => ({
  headline: o.headline, text: o.text, terms: o.terms, table, phones, partySize, until: new Date(o.claim!.until).toISOString(), redeemed: o.redeemed,
});

// ---- The database

/** Rows the Floor queues. Sending one twice does no harm. */
export type OfferWrite =
  | { row: 'offer'; promotionId: string; sessionId: string; kind: 'shown' | 'closed' | 'claimed'; at: number }
  | { row: 'claim'; id: string; promotionId: string; sessionId: string; codeHash: string; at: number; until: number };

export async function writeOffer(sql: Sql, cafeId: string, w: OfferWrite) {
  if (w.row === 'offer')
    await sql`
      INSERT INTO promotion_events (promotion_id, session_id, kind, at) SELECT ${w.promotionId}::uuid, ${w.sessionId}::uuid, ${w.kind}, ${new Date(w.at)}::timestamptz
      WHERE NOT EXISTS (SELECT 1 FROM promotion_events WHERE promotion_id = ${w.promotionId}::uuid AND session_id = ${w.sessionId}::uuid AND kind = ${w.kind} AND at = ${new Date(w.at)}::timestamptz)`;
  else
    await sql`
      INSERT INTO promotion_claims (id, cafe_id, promotion_id, session_id, code_hash, claimed_at, expires_at)
      VALUES (${w.id}, ${cafeId}, ${w.promotionId}, ${w.sessionId}, ${w.codeHash}, ${new Date(w.at)}, ${new Date(w.until)}) ON CONFLICT (id) DO NOTHING`;
}

/** Uses a claim, once, and only while the offer is under its limit: all of it or nothing. Answers the offer's new count. */
export async function redeemClaim(sql: Sql, cafeId: string, c: Extract<OfferWrite, { row: 'claim' }>, by: string): Promise<number | 'used' | 'used up'> {
  const undo = (why: 'used' | 'used up') => Object.assign(new Error(why), { why });
  return sql
    .begin(async (tx) => {
      // The claim's own row may still be waiting to be sent.
      const claim = await tx`
        INSERT INTO promotion_claims (id, cafe_id, promotion_id, session_id, code_hash, claimed_at, expires_at, redeemed_at, redeemed_by)
        VALUES (${c.id}, ${cafeId}, ${c.promotionId}, ${c.sessionId}, ${c.codeHash}, ${new Date(c.at)}, ${new Date(c.until)}, now(), ${by})
        ON CONFLICT (id) DO UPDATE SET redeemed_at = excluded.redeemed_at, redeemed_by = excluded.redeemed_by WHERE promotion_claims.redeemed_at IS NULL RETURNING id`;
      if (!claim.length) throw undo('used');
      const [offer] = await tx<{ redeemed: number }[]>`
        UPDATE promotions SET redeemed = redeemed + 1 WHERE id = ${c.promotionId} AND cafe_id = ${cafeId} AND (total_cap IS NULL OR redeemed < total_cap) RETURNING redeemed`;
      if (!offer) throw undo('used up');
      await tx`INSERT INTO promotion_events (promotion_id, session_id, kind) VALUES (${c.promotionId}, ${c.sessionId}, 'redeemed')`;
      return offer.redeemed;
    })
    .catch((e: { why?: 'used' | 'used up' }) => {
      if (e.why) return e.why;
      throw e;
    }) as Promise<number | 'used' | 'used up'>;
}
