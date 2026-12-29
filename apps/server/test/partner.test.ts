import { SELF, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { isFail } from '../src/content';
import { memberOf } from '../src/partner';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A, asAdmin, testDb, twoCafes } from './helpers';

beforeAll(twoCafes);

/** What memberOf says for this person: the role they pass with, or the status they are refused with. */
async function ask(who: string | null, cafe: string, need: 'staff' | 'admin', method = 'POST') {
  const sql = await testDb();
  try {
    const r = await memberOf(new Request(BASE, { method, headers: who ? await asAdmin(who) : {} }), env as never, () => sql, cafe, need);
    return isFail(r) ? r.status : r.role;
  } finally {
    await sql.end();
  }
}

describe('memberOf', () => {
  it('lets in only the people of that cafe, and staff only to staff work', async () => {
    expect(await ask(null, CAFE_A, 'staff')).toBe(401);
    expect(await ask(PLAYER_ID, CAFE_A, 'staff')).toBe(404);
    expect(await ask(OWNER_B, CAFE_A, 'staff')).toBe(404);
    expect(await ask(OWNER_A, CAFE_B, 'staff')).toBe(404);
    expect(await ask(STAFF_A, CAFE_A, 'staff')).toBe('staff');
    expect(await ask(STAFF_A, CAFE_A, 'admin')).toBe(403);
    expect(await ask(OWNER_A, CAFE_A, 'admin')).toBe('admin');
    expect(await ask(ADMIN_ID, CAFE_B, 'admin')).toBe('admin'); // super admin
    expect(await ask(OWNER_A, 'not-a-cafe', 'staff')).toBe(404);
    expect(await ask(ADMIN_ID, '00000000-0000-4000-8000-000000000000', 'staff')).toBe(404);
  });

  it('a paused cafe can be read by its people but changed only by the super admin', async () => {
    const sql = await testDb();
    await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_B}::uuid`;
    expect(await ask(OWNER_B, CAFE_B, 'admin', 'GET')).toBe('admin');
    expect(await ask(OWNER_B, CAFE_B, 'admin')).toBe(403);
    expect(await ask(ADMIN_ID, CAFE_B, 'admin')).toBe('admin');
    await sql`UPDATE cafes SET status = 'active' WHERE id = ${CAFE_B}::uuid`;
    await sql.end();
  });
});

it('GET /me lists the cafes an account works for', async () => {
  const cafes = async (who: string) => ((await (await SELF.fetch(`${BASE}/me`, { headers: await asAdmin(who) })).json()) as { cafes: unknown }).cafes;
  expect(await cafes(STAFF_A)).toEqual([{ id: CAFE_A, name: 'Hop House', role: 'staff' }]);
  expect(await cafes(PLAYER_ID)).toEqual([]);
});

it('/c/<slug> leads to the cafe page', async () => {
  const res = await SELF.fetch(`${BASE}/c/hop-house`, { redirect: 'manual' });
  expect([res.status, res.headers.get('Location')]).toEqual([302, `${BASE}/c#hop-house`]);
});
