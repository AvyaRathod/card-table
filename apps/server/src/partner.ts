import type { CafeMembership, CafeRole } from '@cardtable/schema';
import type { Sql } from 'postgres';
import { type User, currentUser } from './admin';
import { type Fail, isFail } from './content';
import type { Env } from './index';
import { floorApi } from './tables';

export const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
export const reply = (r: object, status = 200) => (isFail(r) ? Response.json({ error: r.error }, { status: r.status }) : Response.json(r, { status }));
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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

/** /partner/api/:cafeId/*: a cafe's own admins and staff. Routes are listed in packages/schema/src/cafe.ts. */
export async function partnerApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  const [, cafeId = '', path = ''] = /^\/partner\/api\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? [];
  if (path.startsWith('/floor/')) return floorApi(req, env, db, cafeId, path.slice('/floor'.length));
  const me = await memberOf(req, env, db, cafeId, 'staff');
  if (isFail(me)) return reply(me);
  return reply(fail(404, 'not found'));
}

/** /admin/api/cafes*: the super admin's list. The caller has checked the role. */
export async function adminCafes(_req: Request, _db: () => Sql, _url: URL, _user: User): Promise<Response> {
  return reply(fail(404, 'not found'));
}
