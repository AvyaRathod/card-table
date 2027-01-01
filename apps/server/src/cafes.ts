import { type CafeGames, type CafePublic, IMAGE_MAX_BYTES, ScanSeen } from '@cardtable/schema';
import { findGame } from '@cardtable/templates';
import type { Fragment, Sql } from 'postgres';
import { currentUser } from './admin';
import { UUID, bodyOf, fail, reply } from './cafe-help';
import type { Fail } from './content';
import type { Env } from './index';
import { countLinkScan } from './links';
import { networkKey } from './nearby';
import { acceptInvite, lookAtInvite } from './people';

/** Whether a partner cafe has taken this game off its list. */
export async function cafeHides(sql: Sql, cafeId: string, gameId: string): Promise<boolean> {
  return !!(await sql`SELECT 1 FROM cafe_games WHERE cafe_id = ${cafeId}::uuid AND game_id = ${gameId} AND hidden`).length;
}

/** The games a cafe hides and features. Games since taken out of the app are left out, so the list can always be saved again. */
export async function cafeGames(sql: Sql, cafeId: string): Promise<CafeGames> {
  const rows = (
    await sql<{ id: string; hidden: boolean; featured: number | null }[]>`
      SELECT game_id AS id, hidden, featured_position AS featured FROM cafe_games WHERE cafe_id = ${cafeId}::uuid ORDER BY featured_position, game_id`
  ).filter((g) => findGame(g.id)?.game.id === g.id);
  return { hidden: rows.filter((g) => g.hidden).map((g) => g.id), featured: rows.filter((g) => g.featured !== null).map((g) => g.id) };
}

/** Null when unknown or paused. */
async function publicBy(sql: Sql, where: Fragment): Promise<CafePublic | null> {
  const [cafe] = await sql<Omit<CafePublic, 'games'>[]>`SELECT id, slug, name, logo_id AS logo, theme, welcome FROM cafes WHERE status = 'active' AND ${where}`;
  return cafe ? { ...cafe, games: await cafeGames(sql, cafe.id) } : null;
}

/** What anyone may know about this cafe; null when unknown or paused. */
export const cafePublic = async (sql: Sql, id: string): Promise<CafePublic | null> => (UUID.test(id) ? publicBy(sql, sql`id = ${id}::uuid`) : null);

/** The checked type of a picture, from its first bytes (never what the sender says); null = not one we take. SVG can hold script, so never. */
export function imageMime(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const at = (from: number, ...bytes: number[]) => bytes.every((v, i) => b[from + i] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'; // RIFF….WEBP
  return null;
}

/** POST /partner/api/:cafeId/images: keeps a picture for this cafe. */
// shortcut: stored in Postgres (tables.ts cleanUp deletes unused offer photos, not old logos); fine for hundreds of cafes, move to object storage if the table passes about 1 GB.
export async function addImage(sql: Sql, cafeId: string, req: Request, kind: string | null): Promise<{ id: string } | Fail> {
  if (kind !== 'logo' && kind !== 'promo') return fail(400, 'kind is logo or promo');
  const tooBig = fail(413, `a picture is at most ${IMAGE_MAX_BYTES / 1000} KB`);
  if (Number(req.headers.get('Content-Length')) > IMAGE_MAX_BYTES) return tooBig;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > IMAGE_MAX_BYTES) return tooBig;
  const mime = imageMime(bytes);
  if (!mime) return fail(400, 'send a PNG, JPEG or WebP picture');
  const [row] = await sql<{ id: string }[]>`INSERT INTO cafe_images (cafe_id, kind, mime, bytes) VALUES (${cafeId}::uuid, ${kind}, ${mime}, ${bytes}) RETURNING id`;
  return { id: row!.id };
}

const PER_MINUTE = 600; // a full cafe shares one address
let calls = new Map<string, number>();
let minute = 0;
/** shortcut: counted per running copy of the Worker, in memory; use Cloudflare's rate limiting rules if abuse shows up. */
function limited(ip: string | null): boolean {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) [calls, minute] = [new Map(), now];
  const key = networkKey(ip);
  const n = (calls.get(key) ?? 0) + 1;
  calls.set(key, n);
  return n > PER_MINUTE;
}

/** /cafes/api/*: what anyone may know. Routes are listed in packages/schema/src/cafe.ts. */
export async function cafesApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  if (limited(req.headers.get('CF-Connecting-IP'))) return reply(fail(429, 'too many tries; wait a minute'));
  const path = url.pathname.slice('/cafes/api'.length);
  const [, what, key = ''] = /^\/(by-slug|by-id|of-room|images)\/([\w-]{1,64})$/.exec(path) ?? [];
  if (req.method === 'GET' && (what === 'by-slug' || what === 'by-id')) {
    const cafe = what === 'by-id' ? await cafePublic(db(), key) : await publicBy(db(), db()`slug = ${key}`);
    // Short cache, like /games: a new look shows within a minute.
    return cafe ? Response.json(cafe, { headers: { 'Cache-Control': 'public, max-age=60' } }) : reply(fail(404, 'no such cafe'));
  }
  if (req.method === 'GET' && what === 'of-room') {
    const table = /^[A-HJ-NP-Z2-9]{6}$/.test(key) ? await env.ROOM.get(env.ROOM.idFromName(key)).tableOf() : null;
    return reply({ cafe: table && (await cafePublic(db(), table.cafeId)) });
  }
  if (req.method === 'GET' && what === 'images') {
    const [img] = UUID.test(key) ? await db()<{ mime: string; bytes: Uint8Array<ArrayBuffer> }[]>`SELECT mime, bytes FROM cafe_images WHERE id = ${key}::uuid` : [];
    if (!img) return reply(fail(404, 'no such picture'));
    // A changed picture has a new id, so this one can be kept for good.
    return new Response(img.bytes, { headers: { 'Content-Type': img.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }
  if (req.method === 'POST' && path === '/scans') {
    const seen = ScanSeen.safeParse(await bodyOf(req));
    if (!seen.success) return reply(fail(400, 'send {link, scan}'));
    countLinkScan(req, env, db(), seen.data.link, seen.data.scan);
    return reply({ ok: true });
  }
  if (req.method === 'POST' && path === '/invites/look') return reply(await lookAtInvite(db(), await bodyOf(req)));
  if (req.method === 'POST' && path === '/invites/accept') {
    const user = await currentUser(req, env, db);
    return reply(user ? await acceptInvite(db(), await bodyOf(req), user) : fail(401, 'sign in'));
  }
  return reply(fail(404, 'not found'));
}
