import { BillEdit, type CafePublic, LoyaltyCode, LoyaltyShareBy, LoyaltyVerify, PhoneAuth, StaffParty, StaffRemove, TableJoin, type TableLook, TableLookAt, TableOpen, type Wifi } from '@cardtable/schema';
import type { Sql } from 'postgres';
import { UUID, bodyOf, fail, reply } from './cafe-help';
import { cafePublic } from './cafes';
import { isFail } from './content';
import type { Refusal, StaffAction } from './floor';
import type { Env } from './index';
import { countTableScan, scanJoined } from './links';
import { networkHash } from './nearby';
import { memberOf } from './partner';
import { floorOf } from './places';

/** A phone's place vaguer than this proves nothing. */
const MAX_ACCURACY_M = 200;
const notActive = () => reply(fail(404, 'This table isn’t active right now.'));
/** A Floor's answer: its refusals also carry what the phone can do about it. */
const answer = (r: object) => {
  if (!isFail(r)) return reply(r);
  const { ok: _, status, ...body } = r as Refusal;
  return Response.json(body, { status });
};

type Found = { cafe: CafePublic; tableId: string; lat: number | null; lng: number | null; radius: number; wifi: Wifi | null; networks: string[] };
// shortcut: kept per running copy of the Worker, so while the database is away a table can only be scanned where it was scanned before; keep them in KV if outages hurt.
const seen = new Map<string, Found>();

/** The table a QR code belongs to; null = unknown, taken off the list, or the cafe is paused. */
async function find(sql: Sql, token: string): Promise<Found | null> {
  try {
    const [row] = await sql<(Omit<Found, 'cafe' | 'wifi'> & { cafeId: string; wifiName: string | null; wifiPassword: string })[]>`
      SELECT t.id AS "tableId", c.id AS "cafeId", c.lat, c.lng, c.radius_m AS radius, c.wifi_name AS "wifiName", c.wifi_password AS "wifiPassword",
        ARRAY(SELECT hash FROM cafe_networks n WHERE n.cafe_id = c.id) AS networks
      FROM cafe_tables t JOIN cafes c ON c.id = t.cafe_id WHERE t.token = ${token} AND t.archived_at IS NULL AND c.status = 'active'`;
    const cafe = row && (await cafePublic(sql, row.cafeId));
    if (!cafe) {
      seen.delete(token);
      return null;
    }
    const { cafeId: _, wifiName, wifiPassword, ...place } = row;
    const found = { ...place, cafe, wifi: wifiName ? { name: wifiName, password: wifiPassword } : null };
    if (seen.size > 2000) seen.clear();
    seen.set(token, found);
    return found;
  } catch (err) {
    const before = seen.get(token);
    if (!before) throw err;
    return before;
  }
}

/** Metres between two places (haversine). */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** /tables/api/*: a table's QR and the phones at it. Routes are listed in packages/schema/src/floor.ts. */
export async function tablesApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  const path = url.pathname.slice('/tables/api'.length);
  if (req.method === 'GET' && (path === '/ws' || path === '/staff-ws')) {
    if (req.headers.get('Upgrade') !== 'websocket') return reply(fail(426, 'expected websocket'));
    // Only the web app may open sockets; browsers always send Origin on an upgrade.
    const allowed = env.ALLOWED_ORIGIN ?? '*';
    if (allowed !== '*' && req.headers.get('Origin') !== allowed) return reply(fail(403, 'origin not allowed'));
    const cafeId = url.searchParams.get('cafe') ?? '';
    return UUID.test(cafeId) ? floorOf(env, cafeId).fetch(req) : notActive();
  }
  if (req.method !== 'POST') return reply(fail(404, 'not found'));
  const body = await bodyOf(req);
  const bad = () => reply(fail(400, 'That didn’t work. Scan the table’s code again.'));
  const network = () => networkHash(req.headers.get('CF-Connecting-IP'), env.NEARBY_SALT ?? 'cardtable-dev-salt');
  /** A seat, or why not; a seat marks the scan that led to it. */
  const seated = (at: Found, scan: string | undefined, r: object) => {
    if (scan && !isFail(r)) scanJoined(env, db(), at.cafe.id, at.tableId, scan);
    return answer(r);
  };

  if (path === '/look') {
    const ask = TableLookAt.safeParse(body);
    if (!ask.success) return bad();
    const at = await find(db(), ask.data.token);
    const now = at && (await floorOf(env, at.cafe.id).look(at.tableId, ask.data.phone));
    if (!now) return notActive();
    // Not a phone that is already sitting there: it only came back to its table.
    if (ask.data.scan && now.state !== 'yours') countTableScan(req, env, db(), at.cafe.id, at.tableId, ask.data.scan);
    return reply({
      cafe: at.cafe,
      table: { id: at.tableId, label: now.label },
      state: now.state,
      wifi: at.wifi,
      onWifi: at.networks.includes(await network()),
      canLocate: at.lat !== null,
    } satisfies TableLook);
  }

  if (path === '/open') {
    const ask = TableOpen.safeParse(body);
    if (!ask.success) return bad();
    const at = await find(db(), ask.data.token);
    if (!at) return notActive();
    const { proof, name } = ask.data;
    if (proof.by === 'wifi' && !at.networks.includes(await network())) return answer({ ...fail(403, 'This phone isn’t on the cafe’s Wi-Fi.'), need: 'presence' });
    // The place is compared here and dropped: never kept, logged or passed on.
    if (proof.by === 'location') {
      const here = at.lat !== null && proof.accuracy <= MAX_ACCURACY_M && metres(at.lat, at.lng!, proof.lat, proof.lng) <= at.radius + proof.accuracy;
      if (!here) return answer({ ...fail(403, 'We couldn’t tell that you’re at the cafe. Ask the staff for a code.'), need: 'presence' });
    }
    return seated(at, ask.data.scan, await floorOf(env, at.cafe.id).open(at.tableId, name, proof.by === 'code' ? { code: proof.code } : proof.by));
  }

  if (path === '/join') {
    const ask = TableJoin.safeParse(body);
    if (!ask.success) return bad();
    const at = await find(db(), ask.data.token);
    if (!at) return notActive();
    return seated(at, ask.data.scan, await floorOf(env, at.cafe.id).join(at.tableId, ask.data.name, ask.data.code, ask.data.device, await network()));
  }

  if (path === '/leave' || path === '/room' || path === '/bill' || path === '/bill/cancel') {
    const ask = PhoneAuth.safeParse(body);
    if (!ask.success) return bad();
    // The database being away must not cut off a group that is already sitting there.
    const active = await db()`SELECT 1 FROM cafes WHERE id = ${ask.data.cafeId}::uuid AND status = 'active'`.then((r) => r.length > 0, () => true);
    if (!active) return notActive();
    const floor = floorOf(env, ask.data.cafeId);
    if (path.startsWith('/bill')) return answer(await floor.bill(ask.data.phone, path === '/bill'));
    return answer(path === '/leave' ? await floor.leave(ask.data.phone) : await floor.seatAgain(ask.data.phone));
  }

  if (path === '/loyalty/code') {
    const ask = LoyaltyCode.safeParse(body);
    return ask.success ? answer(await floorOf(env, ask.data.cafeId).loyaltyCode(ask.data.phone, ask.data.number)) : bad();
  }
  if (path === '/loyalty/verify') {
    const ask = LoyaltyVerify.safeParse(body);
    return ask.success ? answer(await floorOf(env, ask.data.cafeId).loyaltyVerify(ask.data.phone, ask.data.code, ask.data.name)) : bad();
  }
  if (path === '/loyalty/share') {
    const ask = LoyaltyShareBy.safeParse(body);
    return ask.success ? answer(await floorOf(env, ask.data.cafeId).loyaltyShare(ask.data.phone, ask.data.how)) : bad();
  }
  if (path === '/loyalty/forget') {
    const ask = PhoneAuth.safeParse(body);
    return ask.success ? answer(await floorOf(env, ask.data.cafeId).loyaltyForget(ask.data.phone)) : bad();
  }

  const [, offer, what] = /^\/offers\/([^/]+)\/(shown|closed|claim)$/.exec(path) ?? [];
  if (offer && UUID.test(offer)) {
    const ask = PhoneAuth.safeParse(body);
    return ask.success ? answer(await floorOf(env, ask.data.cafeId).offer(ask.data.phone, offer, what === 'claim' ? 'claimed' : (what as 'shown' | 'closed'))) : bad();
  }
  return reply(fail(404, 'not found'));
}

/** /partner/api/:cafeId/floor/*: what staff do at the tables. */
export async function floorApi(req: Request, env: Env, db: () => Sql, cafeId: string, path: string): Promise<Response> {
  const me = await memberOf(req, env, db, cafeId, 'staff');
  if (isFail(me)) return reply(me);
  const floor = floorOf(env, cafeId);
  if (req.method === 'POST' && path === '/ticket') return reply({ ticket: await floor.ticket(me.user.id) });
  const [, tableId = '', what = ''] = /^\/tables\/([^/]+)\/([a-z-]+)$/.exec(path) ?? [];
  if (req.method !== 'POST' || !UUID.test(tableId)) return reply(fail(404, 'not found'));
  const action = parseAction(what, await bodyOf(req), me.user.email);
  return action ? answer(await floor.staff(tableId, action)) : reply(fail(400, 'not something staff can do here'));
}

const PLAIN = ['seat', 'opening-code', 'new-code', 'restart', 'clear'] as const;

function parseAction(what: string, body: unknown, by: string): StaffAction | null {
  if (what === 'remove') {
    const r = StaffRemove.safeParse(body);
    return r.success ? { do: what, phone: r.data.phone } : null;
  }
  if (what === 'party') {
    const r = StaffParty.safeParse(body);
    return r.success ? { do: what, size: r.data.size } : null;
  }
  if (what === 'bill') {
    const r = BillEdit.safeParse(body);
    return r.success ? { do: what, edit: r.data, by } : null;
  }
  const plain = PLAIN.find((a) => a === what);
  return plain ? { do: plain } : null;
}

/** Daily: details older than 12 months go; sessions keep their totals. */
export async function cleanUp(sql: Sql): Promise<void> {
  await sql`DELETE FROM session_phones WHERE joined_at < now() - interval '12 months'`;
  await sql`DELETE FROM session_games WHERE started_at < now() - interval '12 months'`;
  await sql`DELETE FROM promotion_events WHERE at < now() - interval '12 months'`;
  await sql`DELETE FROM qr_scans WHERE at < now() - interval '12 months'`;
  // Photos no offer uses. A day's grace: one may just have been added to an offer that isn't saved yet.
  await sql`DELETE FROM cafe_images i WHERE kind = 'promo' AND created_at < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM promotions p WHERE p.cafe_id = i.cafe_id AND p.image_id = i.id)`;
}
