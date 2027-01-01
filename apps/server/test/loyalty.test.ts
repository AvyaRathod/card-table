import type { GuestMsg, RecentBill, StaffTable, TableSeat } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import type { Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Floor } from '../src/floor';
import { phoneNumber } from '../src/loyalty';
import { BASE, CAFE_A, OWNER_A, STAFF_A, TABLES, accessToken, asAdmin, testDb, twoCafes, ADMIN_ID } from './helpers';

const { A1 } = TABLES;
let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(async () => (await sql`DELETE FROM profiles WHERE phone IN (${ASHA}, ${BEN})`, await sql`DELETE FROM features`, await sql.end()));
const floor = () => env.FLOOR.get(env.FLOOR.idFromName(CAFE_A));
beforeEach(async () => {
  await runInDurableObject(floor(), async (f) => void (await Promise.all((await f.openTables()).map((id) => f.staff(id, { do: 'clear' })))));
  await vi.waitFor(() => runInDurableObject(floor(), (f: Floor) => expect((f as unknown as { flushing: boolean }).flushing).toBe(false)), 5000);
  await runInDurableObject(floor(), (_f, s) => s.storage.deleteAll());
  await evictDurableObject(floor(), { webSockets: 'close' });
  await twoCafes();
  await sql`INSERT INTO features (id, enabled, updated_by) VALUES ('loyalty', true, 't') ON CONFLICT (id) DO UPDATE SET enabled = true`;
  await sql`UPDATE cafes SET loyalty_on = true WHERE id = ${CAFE_A}::uuid`; // 10 rupees a point
  await runInDurableObject(floor(), (f: Floor) => f.tablesChanged());
});

type Answer<T> = { status: number; error?: string } & T;
async function post<T>(path: string, body: unknown, who?: string, method = 'POST'): Promise<Answer<T>> {
  const res = await SELF.fetch(`${BASE}${path}`, { method, ...(method !== 'GET' && { body: JSON.stringify(body) }), headers: who ? await asAdmin(who) : {} });
  return { status: res.status, ...((await res.json()) as T) };
}
const open = (token = A1.token) => post<TableSeat>('/tables/api/open', { token, name: 'Asha', proof: { by: 'location', lat: 12.9716, lng: 77.5946, accuracy: 20 } });
const join = (code: string) => post<TableSeat>('/tables/api/join', { token: A1.token, name: 'Ben', code });
const guest = <T = object>(path: string, phone: string, body: object = {}) => post<T>(`/tables/api/${path}`, { cafeId: CAFE_A, phone, ...body });
const staff = (body: unknown, who = STAFF_A, table = A1.id, cafe = CAFE_A) => post<StaffTable>(`/partner/api/${cafe}/floor/tables/${table}/bill`, body, who);
const correct = (id: string, amount: unknown, who = STAFF_A, cafe = CAFE_A) => post<RecentBill>(`/partner/api/${cafe}/bills/${id}`, { amount }, who, 'PATCH');

async function socket<M extends { type: string }>(path: string, hello: object) {
  const ws = (await SELF.fetch(`${BASE}/tables/api${path}?cafe=${CAFE_A}`, { headers: { Upgrade: 'websocket' } })).webSocket!;
  ws.accept();
  const got: M[] = [];
  ws.addEventListener('message', (e) => void got.push(JSON.parse(e.data as string) as M));
  ws.send(JSON.stringify(hello));
  return { got, close: () => ws.close(), until: (ok: (m: M) => boolean) => vi.waitFor(() => (expect(got.length && ok(got.at(-1)!)).toBe(true), got.at(-1)!), 5000) };
}
const phoneSocket = (phone: string) => socket<GuestMsg>('/ws', { type: 'hello', phone });

/** Joins, or is known again, as the account with this number. */
const member = async (phone: string, number: string, name?: string, token?: string) => {
  const res = await SELF.fetch(`${BASE}/tables/api/loyalty/join`, { method: 'POST', body: JSON.stringify({ cafeId: CAFE_A, phone, ...(name && { name }) }), headers: { Authorization: `Bearer ${token ?? (await signedIn(number))}` } });
  return { status: res.status, ...((await res.json()) as { ok?: true; needName?: true; error?: string }) };
};
const signedIn = async (number: string) => {
  const [p] = await sql<{ id: string }[]>`INSERT INTO profiles (phone) VALUES (${number}) ON CONFLICT (phone) DO UPDATE SET phone = excluded.phone RETURNING id`;
  return accessToken(p!.id);
};
const viewOf = (m: GuestMsg) => (m.type === 'table' ? m.loyalty : null);
const ledger = (total: number) =>
  vi.waitFor(async () => {
    const rows = await sql<{ name: string; points: number }[]>`SELECT m.name, p.points::int AS points FROM loyalty_points p JOIN loyalty_members m ON m.id = p.member_id WHERE p.cafe_id = ${CAFE_A}::uuid ORDER BY p.created_at, p.place`;
    expect(rows.reduce((n, r) => n + r.points, 0)).toBe(total);
    return rows.map((r) => [r.name, r.points]);
  }, 5000);
const ASHA = '+919876543210';
const BEN = '+919123456789';

describe('phone numbers', () => {
  it('are read the way people type them', () => {
    for (const n of ['9876543210', '098765 43210', '91 9876543210', '+91 98765-43210']) expect(phoneNumber(n, 'INR')).toBe('+919876543210');
    expect(phoneNumber('9123456789', 'INR')).toBe('+919123456789');
    for (const n of ['12345', '1234567890', '+91 12345 67890', 'asha', '']) expect(phoneNumber(n, 'INR')).toBeNull();
    expect(phoneNumber('+49 151 23456789', 'EUR')).toBe('+4915123456789');
    expect(phoneNumber('0151 23456789', 'EUR')).toBeNull();
  });
});

describe('joining', () => {
  it('takes the Banter sign-in and a name; coming back takes neither', async () => {
    const asha = await open();
    const page = await phoneSocket(asha.phone);
    expect(viewOf(await page.until((m) => m.type === 'table'))).toEqual({ me: null, members: 0, share: 'split', spend: 1000, currency: 'INR' });
    expect(await member(asha.phone, ASHA)).toEqual({ status: 200, needName: true });
    expect(await member(asha.phone, ASHA, 'Asha R')).toEqual({ status: 200, ok: true });
    expect(viewOf(await page.until((m) => !!viewOf(m)?.me))).toMatchObject({ me: { name: 'Asha R', points: 0 }, members: 1 });

    await staff({ status: 'paid', amount: 124050 });
    expect(await page.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'paid', loyalty: { mine: 124, drawn: null } });
    await ledger(124);
    const again = await open();
    expect(await member(again.phone, ASHA)).toEqual({ status: 200, ok: true });
    const back = await phoneSocket(again.phone);
    expect(viewOf(await back.until((m) => m.type === 'table'))!.me).toEqual({ name: 'Asha R', points: 124 });
  });

  it('is only for signed-in phones at a table of a cafe that has it on', async () => {
    expect((await member('x'.repeat(22), ASHA)).status).toBe(404);
    const { phone } = await open();
    expect((await member(phone, ASHA, 'Eve', 'x'.repeat(22))).status).toBe(401);
    const edit = (body: object) => post(`/partner/api/${CAFE_A}`, body, OWNER_A, 'PATCH');
    expect(await edit({ loyaltyOn: false, loyaltySpend: 5000 })).toMatchObject({ loyaltyOn: false, loyaltySpend: 5000 });
    expect((await member(phone, ASHA)).status).toBe(409);
    expect((await edit({ loyaltySpend: 0 })).status).toBe(400);
  });

  it('is off everywhere until an admin switches it on; what a cafe had set waits', async () => {
    const all = (on?: unknown, who = ADMIN_ID) => post<{ on?: boolean }>('/admin/api/loyalty', { on }, who, on === undefined ? 'GET' : 'PUT');
    expect((await all(true, OWNER_A)).status).toBe(403);
    expect((await all('yes')).status).toBe(400);
    expect(await all(false)).toEqual({ status: 200, on: false });
    await runInDurableObject(floor(), (f: Floor) => f.tablesChanged());
    const { phone } = await open();
    expect(viewOf(await (await phoneSocket(phone)).until((m) => m.type === 'table'))).toBeNull();
    expect((await member(phone, ASHA, 'Asha')).status).toBe(409);
    const cafe = (body?: object) => post(`/partner/api/${CAFE_A}`, body, OWNER_A, body ? 'PATCH' : 'GET');
    expect(await cafe()).toMatchObject({ loyaltyOn: true, loyaltyOpen: false });
    expect((await cafe({ loyaltyOn: true })).status).toBe(409);
    await sql`DELETE FROM features`;
    expect(await all()).toEqual({ status: 200, on: false });
    expect(await all(true)).toEqual({ status: 200, on: true });
    expect(await cafe()).toMatchObject({ loyaltyOn: true, loyaltyOpen: true });
  });

  it('can be left: the number, the name and the points go', async () => {
    const { phone } = await open();
    await member(phone, ASHA, 'Asha');
    expect((await guest('loyalty/forget', phone)).status).toBe(200);
    expect((await sql`SELECT 1 FROM loyalty_members WHERE cafe_id = ${CAFE_A}::uuid`).length).toBe(0);
    expect(await staff({ status: 'paid', amount: 5000 })).toMatchObject({ status: 200 });
    await ledger(0);
  });
});

describe('the points of a bill', () => {
  const both = async () => {
    const asha = await open();
    const ben = await join(asha.code);
    await member(asha.phone, ASHA, 'Asha');
    await member(ben.phone, BEN, 'Ben');
    return { asha, ben };
  };

  it('are split evenly, the odd one to the first; a corrected bill shares them out again', async () => {
    const { asha, ben } = await both();
    const carl = await join((await phoneSocket(asha.phone).then((p) => p.until((m) => m.type === 'table')) as { code: string }).code); // at the table, no member
    const pages = [await phoneSocket(asha.phone), await phoneSocket(ben.phone), await phoneSocket(carl.phone)];
    const t = await staff({ status: 'ready', amount: 50000 });
    expect(t.session!.loyalty).toEqual({ members: 2, share: 'split' });
    await staff({ status: 'paid', amount: 101000 });
    const told = await Promise.all(pages.map((p) => p.until((m) => m.type === 'over')));
    expect(told.map((m) => (m as { loyalty?: { mine: number } }).loyalty?.mine)).toEqual([51, 50, undefined]);
    expect(await ledger(101)).toEqual([['Asha', 51], ['Ben', 50]]);
    expect((await correct(t.session!.id, 40000)).status).toBe(200);
    expect(await ledger(40)).toEqual([['Asha', 20], ['Ben', 20]]);
  });

  it('drawn at random go to one of them, also when the amount comes later', async () => {
    const { asha, ben } = await both();
    const page = await phoneSocket(ben.phone);
    expect((await guest('loyalty/share', asha.phone, { how: 'random' })).status).toBe(200);
    expect(viewOf(await page.until((m) => viewOf(m)?.share === 'random'))!.members).toBe(2);
    const id = (await staff({ status: 'ready', amount: null })).session!.id;
    await staff({ status: 'paid' });
    expect(await page.until((m) => m.type === 'over')).toMatchObject({ loyalty: { mine: null } });
    await vi.waitFor(async () => expect((await sql`SELECT 1 FROM loyalty_points WHERE session_id = ${id}::uuid`).length).toBe(1), 5000);
    await correct(id, 30000);
    expect(await ledger(30)).toHaveLength(1);
  });

  it('count one member with two phones once, and only members choose', async () => {
    const asha = await open();
    const other = await join(asha.code);
    await member(asha.phone, ASHA, 'Asha');
    expect((await guest('loyalty/share', other.phone, { how: 'random' })).status).toBe(403);
    await member(other.phone, ASHA);
    await staff({ status: 'paid', amount: 30000 });
    expect(await ledger(30)).toEqual([['Asha', 30]]);
  });
});
