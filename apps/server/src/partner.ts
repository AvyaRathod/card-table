import { CafeCreate, CafeEdit, CafeGames, type CafeMembership, type CafeRole, type CafeRow, type CafeSettings, themeProblems } from '@cardtable/schema';
import { findGame } from '@cardtable/templates';
import type { Sql } from 'postgres';
import { type User, currentUser } from './admin';
import { billsApi } from './bills';
import { UUID, bodyOf, fail, locked, orClash, problem, reply } from './cafe-help';
import { addImage, cafeGames } from './cafes';
import { type Fail, addItems, adminItems, adminPacks, createPack, deleteItem, deletePack, editItem, editPack, isFail, showPack } from './content';
import type { Env } from './index';
import { addLink, editLink, links, removeLink } from './links';
import { canSendCodes } from './loyalty';
import { allNumbers, numbersApi } from './numbers';
import { cancelInvite, invite, people, removeMember, signedAgreement } from './people';
import { offersApi } from './offers';
import { addNetwork, addTables, archiveTable, editTable, floorOf, networks, newQr, removeNetwork, tables } from './places';
import { floorApi } from './tables';

export { UUID, fail, reply } from './cafe-help';

/** The cafes an account works for, by name. */
export const cafesOf = (sql: Sql, userId: string) =>
  sql<CafeMembership[]>`SELECT c.id, c.name, m.role FROM cafe_members m JOIN cafes c ON c.id = m.cafe_id WHERE m.user_id = ${userId}::uuid ORDER BY c.name, c.id`;

/**
 * The signed-in member of this cafe with at least `need`, or why not. Super admins pass for every cafe, as its admin.
 * A stranger gets 404, so a cafe's existence isn't given away. A paused cafe can be read by its members but not changed.
 */
export async function memberOf(req: Request, env: Env, db: () => Sql, cafeId: string, need: CafeRole): Promise<{ user: User; role: CafeRole } | Fail> {
  const user = await currentUser(req, env, db);
  if (!user) return fail(401, 'sign in');
  if (!UUID.test(cafeId)) return fail(404, 'no such cafe');
  const [row] = await db()<{ status: string; role: CafeRole | null }[]>`
    SELECT c.status, m.role FROM cafes c LEFT JOIN cafe_members m ON m.cafe_id = c.id AND m.user_id = ${user.id}::uuid WHERE c.id = ${cafeId}::uuid`;
  const role = user.role === 'admin' ? 'admin' : row?.role;
  if (!row || !role) return fail(404, 'no such cafe');
  if (need === 'admin' && role !== 'admin') return fail(403, 'only the cafe’s admin can do this');
  if (row.status === 'paused' && user.role !== 'admin' && req.method !== 'GET') return fail(403, 'this cafe is paused; ask Card Table');
  return { user, role };
}

async function settings(sql: Sql, cafeId: string, role: CafeRole): Promise<CafeSettings> {
  type Row = Omit<CafeSettings, 'role' | 'place' | 'wifi'> & { lat: number | null; lng: number | null; wifiName: string | null; wifiPassword: string };
  const [row] = await sql<Row[]>`
    SELECT id, slug, status, name, timezone, currency, welcome, website, contact, theme, logo_id AS "logoId", show_bill_amount AS "showBillAmount",
      loyalty_on AS "loyaltyOn", loyalty_spend_minor::float8 AS "loyaltySpend",
      radius_m AS "radiusM", wifi_on_card AS "wifiOnCard", qr_style AS "qrStyle", lat, lng, wifi_name AS "wifiName", wifi_password AS "wifiPassword"
    FROM cafes WHERE id = ${cafeId}::uuid`;
  const { lat, lng, wifiName, wifiPassword, ...rest } = row!;
  if (role !== 'admin') return { ...rest, role, contact: '', place: null, wifi: null };
  return { ...rest, role, place: lat === null || lng === null ? null : { lat, lng }, wifi: wifiName === null ? null : { name: wifiName, password: wifiPassword } };
}

/** Changes only what was sent. */
async function editCafe(env: Env, sql: Sql, cafeId: string, body: unknown, by: string): Promise<{ ok: true } | Fail> {
  const b = CafeEdit.safeParse(body);
  if (!b.success) return problem(b.error);
  const { theme, logoId, showBillAmount, loyaltyOn, loyaltySpend, place, radiusM, wifi, wifiOnCard, qrStyle, ...same } = b.data;
  if (loyaltyOn && !canSendCodes(env)) return fail(409, 'The loyalty programme can’t be switched on yet: there is no text message service to send guests their codes. Ask Card Table.');
  const hard = theme && themeProblems(theme);
  if (hard?.length) return fail(400, hard.map((p) => p.text).join(' '));
  if (logoId && !(await sql`SELECT 1 FROM cafe_images WHERE id = ${logoId}::uuid AND cafe_id = ${cafeId}::uuid AND kind = 'logo'`).length) return fail(400, 'upload the logo first');
  const set = {
    ...same,
    ...(theme !== undefined && { theme: theme && sql.json(theme) }),
    ...(logoId !== undefined && { logo_id: logoId }),
    ...(showBillAmount !== undefined && { show_bill_amount: showBillAmount }),
    ...(loyaltyOn !== undefined && { loyalty_on: loyaltyOn }),
    ...(loyaltySpend !== undefined && { loyalty_spend_minor: loyaltySpend }),
    ...(place !== undefined && { lat: place?.lat ?? null, lng: place?.lng ?? null }),
    ...(radiusM !== undefined && { radius_m: radiusM }),
    ...(wifi !== undefined && { wifi_name: wifi?.name ?? null, wifi_password: wifi?.password ?? '' }),
    ...(wifiOnCard !== undefined && { wifi_on_card: wifiOnCard }),
    ...(qrStyle !== undefined && { qr_style: qrStyle && sql.json(qrStyle) }),
    updated_at: new Date(),
    updated_by: by,
  };
  await sql`UPDATE cafes SET ${sql(set)} WHERE id = ${cafeId}::uuid`;
  return { ok: true };
}

/** The whole list at once. A hidden game isn't featured. */
async function setGames(sql: Sql, cafeId: string, body: unknown): Promise<CafeGames | Fail> {
  const b = CafeGames.safeParse(body);
  if (!b.success) return problem(b.error);
  const unknown = [...b.data.hidden, ...b.data.featured].find((id) => findGame(id)?.game.id !== id);
  if (unknown !== undefined) return fail(400, `no such game: ${unknown}`);
  const hidden = new Set(b.data.hidden);
  const featured = [...new Set(b.data.featured)].filter((id) => !hidden.has(id));
  const rows = [...[...hidden].map((id) => ({ cafe_id: cafeId, game_id: id, hidden: true, featured_position: null })), ...featured.map((id, i) => ({ cafe_id: cafeId, game_id: id, hidden: false, featured_position: i }))];
  await locked(sql, cafeId, async (tx) => {
    await tx`DELETE FROM cafe_games WHERE cafe_id = ${cafeId}::uuid`;
    if (rows.length) await tx`INSERT INTO cafe_games ${tx(rows)}`;
  });
  return cafeGames(sql, cafeId);
}

/** What staff may ask for; everything else here is the admin's. */
const STAFF_MAY = ['GET ', 'GET /tables', 'GET /networks', 'POST /networks'];

/** /partner/api/:cafeId/*: a cafe's own admins and staff. Routes are listed in packages/schema/src/cafe.ts. */
export async function partnerApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  const [, cafeId = '', path = ''] = /^\/partner\/api\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? [];
  if (path.startsWith('/floor/')) return floorApi(req, env, db, cafeId, path.slice('/floor'.length));
  if (/^\/(offers|redeem)(\/|$)/.test(path)) return offersApi(req, env, db, cafeId, path);
  if (path.startsWith('/bills/')) return billsApi(req, env, db, cafeId, path);
  if (path === '/numbers' || path === '/numbers.csv') return numbersApi(req, env, db, cafeId, path, url);
  const route = `${req.method} ${path}`;
  const me = await memberOf(req, env, db, cafeId, STAFF_MAY.includes(route) ? 'staff' : 'admin');
  if (isFail(me)) return reply(me);
  const sql = db();
  const by = me.user.email;
  /** `r`, or when it went well what `then` reads. */
  const after = async (r: object, then: () => Promise<object>) => reply(isFail(r) ? r : await then());
  const team = () => people(sql, cafeId, me.user.id);

  switch (route) {
    case 'GET ':
      return reply(await settings(sql, cafeId, me.role));
    case 'PATCH ':
      return after(await editCafe(env, sql, cafeId, await bodyOf(req), by), async () => {
        await floorOf(env, cafeId).tablesChanged(); // phones at the tables see the Wi-Fi
        return settings(sql, cafeId, me.role);
      });
    case 'GET /games':
      return reply(await cafeGames(sql, cafeId));
    case 'PUT /games':
      return reply(await setGames(sql, cafeId, await bodyOf(req)));
    case 'GET /packs':
      return reply({ packs: await adminPacks(sql, cafeId) });
    case 'POST /packs':
      return reply(await createPack(sql, await bodyOf(req), by, cafeId));
    case 'GET /tables':
      return reply({ tables: await tables(sql, cafeId, me.role) });
    case 'POST /tables':
      return reply(await addTables(env, sql, cafeId, await bodyOf(req)));
    case 'GET /links':
      return reply({ links: await links(sql, cafeId) });
    case 'POST /links':
      return reply(await addLink(sql, cafeId, await bodyOf(req)));
    case 'GET /networks':
      return reply(await networks(req, env, sql, cafeId));
    case 'POST /networks':
      return after(await addNetwork(req, env, sql, cafeId, await bodyOf(req), by), () => networks(req, env, sql, cafeId));
    case 'POST /images':
      return reply(await addImage(sql, cafeId, req, url.searchParams.get('kind')));
    case 'GET /agreement':
      return reply(await signedAgreement(sql, cafeId));
    case 'GET /people':
      return reply(await team());
    case 'POST /invites':
      return reply(await invite(sql, cafeId, await bodyOf(req), me.user));
  }

  const [, what, id = '', more] = /^\/(packs|items|tables|links|networks|people|invites)\/([\w-]{1,64})(\/items|\/new-qr)?$/.exec(path) ?? [];
  switch (`${req.method} /${what}${more ?? ''}`) {
    case 'PATCH /packs': {
      const body = await bodyOf(req);
      const edited = await editPack(sql, id, body, by, cafeId);
      // Not its own: of a shared pack, a cafe only decides whether its guests get it.
      return reply(isFail(edited) && edited.status === 404 ? await showPack(sql, id, (body as { enabled?: unknown } | null)?.enabled, cafeId) : edited);
    }
    case 'DELETE /packs':
      return reply(await deletePack(sql, id, cafeId));
    case 'GET /packs/items': {
      const items = await adminItems(sql, id, cafeId);
      return reply(isFail(items) ? items : { items });
    }
    case 'POST /packs/items':
      return reply(await addItems(sql, id, await bodyOf(req), by, cafeId));
    case 'PATCH /items':
      if (ITEM_ID.test(id)) return reply(await editItem(sql, Number(id), await bodyOf(req), by, cafeId));
      break;
    case 'DELETE /items':
      if (ITEM_ID.test(id)) return reply(await deleteItem(sql, Number(id), cafeId));
      break;
    case 'PATCH /tables':
      return reply(await editTable(env, sql, cafeId, id, await bodyOf(req)));
    case 'POST /tables/new-qr':
      return reply(await newQr(env, sql, cafeId, id));
    case 'DELETE /tables':
      return reply(await archiveTable(env, sql, cafeId, id));
    case 'PATCH /links':
      return reply(await editLink(sql, cafeId, id, await bodyOf(req)));
    case 'DELETE /links':
      return reply(await removeLink(sql, cafeId, id));
    case 'DELETE /networks':
      return after(await removeNetwork(sql, cafeId, id), () => networks(req, env, sql, cafeId));
    case 'DELETE /people': {
      const gone = await removeMember(sql, cafeId, id);
      if (!isFail(gone)) await floorOf(env, cafeId).dropMember(id);
      return after(gone, team);
    }
    case 'DELETE /invites':
      return after(await cancelInvite(sql, cafeId, id), team);
  }
  return reply(fail(404, 'not found'));
}
/** Within Postgres's integer. */
const ITEM_ID = /^\d{1,9}$/;

/** Dates turn into text on its way out. */
const cafeRows = (sql: Sql, id?: string) => sql<(Omit<CafeRow, 'createdAt' | 'agreedAt'> & { createdAt: Date; agreedAt: Date | null })[]>`
  SELECT id, slug, name, status, created_at AS "createdAt",
    (SELECT COUNT(*)::int FROM cafe_tables t WHERE t.cafe_id = c.id AND t.archived_at IS NULL) AS tables,
    (SELECT COUNT(*)::int FROM cafe_members m WHERE m.cafe_id = c.id AND m.role = 'admin') AS admins,
    (SELECT MIN(signed_at) FROM cafe_agreements a WHERE a.cafe_id = c.id) AS "agreedAt"
  FROM cafes c ${id ? sql`WHERE id = ${id}::uuid` : sql``} ORDER BY name, id`;

/** /admin/api/cafes*: the super admin's list. The caller has checked the role. */
export async function adminCafes(req: Request, env: Env, db: () => Sql, url: URL, user: User): Promise<Response> {
  const sql = db();
  const id = url.pathname.slice('/admin/api/cafes/'.length);
  if (!id && req.method === 'GET') return reply({ cafes: await cafeRows(sql) });
  if (id === 'numbers' && req.method === 'GET') return allNumbers(sql, url);
  if (!id && req.method === 'POST') {
    const b = CafeCreate.safeParse(await bodyOf(req));
    if (!b.success) return reply(problem(b.error));
    const made = await orClash(sql<{ id: string }[]>`INSERT INTO cafes ${sql({ ...b.data, updated_by: user.email })} RETURNING id`);
    return reply(made ? (await cafeRows(sql, made[0]!.id))[0]! : fail(409, 'another cafe has this web address'));
  }
  if (id && req.method === 'PATCH') {
    const status = ((await bodyOf(req)) as { status?: unknown } | null)?.status;
    if (status !== 'active' && status !== 'paused') return reply(fail(400, 'status is active or paused'));
    const r = UUID.test(id) ? await sql`UPDATE cafes SET status = ${status}, updated_at = now(), updated_by = ${user.email} WHERE id = ${id}::uuid` : { count: 0 };
    if (!r.count) return reply(fail(404, 'no such cafe'));
    await floorOf(env, id).tablesChanged();
    return reply((await cafeRows(sql, id))[0]!);
  }
  return reply(fail(404, 'not found'));
}
