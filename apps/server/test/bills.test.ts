import type { BillView, GuestMsg, RecentBill, StaffMsg, StaffTable, TableSeat } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import type { Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeBill } from '../src/bills';
import { type Floor, IDLE_MS, UNJOINED_MS } from '../src/floor';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A, TABLES, asAdmin, connect, testDb, twoCafes } from './helpers';

const { A1, A2 } = TABLES;
let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(() => sql.end());
const floor = () => env.FLOOR.get(env.FLOOR.idFromName(CAFE_A));
beforeEach(async () => {
  await runInDurableObject(floor(), async (f) => void (await Promise.all((await f.openTables()).map((id) => f.staff(id, { do: 'clear' })))));
  await vi.waitFor(() => runInDurableObject(floor(), (f: Floor) => expect((f as unknown as { flushing: boolean }).flushing).toBe(false)), 5000);
  await runInDurableObject(floor(), (_f, s) => s.storage.deleteAll());
  await evictDurableObject(floor(), { webSockets: 'close' });
  await twoCafes();
});

type Answer<T> = { status: number; error?: string } & T;
async function post<T>(path: string, body: unknown, who?: string, method = 'POST'): Promise<Answer<T>> {
  const res = await SELF.fetch(`${BASE}${path}`, { method, ...(method !== 'GET' && { body: JSON.stringify(body) }), headers: who ? await asAdmin(who) : {} });
  return { status: res.status, ...((await res.json()) as T) };
}
const open = (token = A1.token) => post<TableSeat>('/tables/api/open', { token, name: 'Asha', proof: { by: 'location', lat: 12.9716, lng: 77.5946, accuracy: 20 } });
const join = (code: string) => post<TableSeat>('/tables/api/join', { token: A1.token, name: 'Ben', code });
const guest = (path: string, phone: string) => post(`/tables/api/${path}`, { cafeId: CAFE_A, phone });
const staff = (body: unknown, who = STAFF_A, table = A1.id, cafe = CAFE_A) => post<StaffTable>(`/partner/api/${cafe}/floor/tables/${table}/bill`, body, who);
const recent = async (who = STAFF_A, cafe = CAFE_A) => post<{ bills: RecentBill[] }>(`/partner/api/${cafe}/bills/recent`, null, who, 'GET');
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
const billOf = (m: GuestMsg): BillView | null | undefined => (m.type === 'table' ? m.bill : undefined);

type Row = { session_id: string; status: string; amount_minor: string | null; currency: string; source: string; requested_at: Date | null; ready_at: Date | null; paid_at: Date | null; updated_by: string };
/** The cafe's bills in the database, once `ok`. */
const kept = (ok: (r: Row[]) => boolean) =>
  vi.waitFor(async () => {
    const r = await sql<Row[]>`SELECT * FROM bills WHERE cafe_id = ${CAFE_A}::uuid`;
    expect(ok([...r])).toBe(true);
    return [...r];
  }, 5000);
/** As if `ms` had gone by at the table; then the alarm rings. */
async function later(ms: number) {
  await runInDurableObject(floor(), async (f, s) => {
    const back = (v: unknown): unknown => (typeof v === 'number' && v > 1e12 ? v - ms : Array.isArray(v) ? v.map(back) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)])) : v);
    const tables = (f as unknown as { tables: Map<string, unknown> }).tables;
    tables.set(A1.id, back(tables.get(A1.id)));
    await s.storage.put(`t:${A1.id}`, tables.get(A1.id));
    await s.storage.setAlarm(Date.now() + 60_000);
  });
  await runDurableObjectAlarm(floor());
}
const isOpen = async () => (await runInDurableObject(floor(), (f: Floor) => f.openTables())).includes(A1.id);

describe('a bill', () => {
  it('asked for twice at once, from two phones, is one bill; ready reaches every phone; paid ends the stay', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const pages = [await phoneSocket(asha.phone), await phoneSocket(ben.phone)];
    expect(await Promise.all([guest('bill', asha.phone), guest('bill', ben.phone), guest('bill', asha.phone)])).toEqual(Array(3).fill({ status: 200, ok: true }));
    for (const p of pages) expect(billOf(await p.until((m) => !!billOf(m)))).toEqual({ status: 'requested', amount: null, currency: 'INR' });
    const [asked] = await kept((r) => r.length === 1);
    expect(asked).toMatchObject({ status: 'requested', updated_by: 'guest', source: 'staff', ready_at: null });

    const t = await staff({ status: 'ready', amount: 124050 });
    expect(t.session!.bill).toEqual({ status: 'ready', amount: 124050, currency: 'INR' });
    for (const p of pages) expect(billOf(await p.until((m) => billOf(m)?.status === 'ready'))!.amount).toBe(124050);
    expect((await guest('bill/cancel', asha.phone)).status).toBe(409); // too late
    expect((await guest('bill', asha.phone)).status).toBe(200); // changes nothing
    expect((await kept((r) => r[0]?.status === 'ready'))[0]!.requested_at).toEqual(asked!.requested_at);

    expect(await staff({ status: 'paid' })).toMatchObject({ status: 200, state: 'free', session: null });
    for (const p of pages) expect(await p.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'paid' });
    const [row] = await kept((r) => r[0]?.status === 'paid');
    expect(row).toMatchObject({ session_id: t.session!.id, amount_minor: '124050', currency: 'INR' });
    expect(row!.updated_by).toContain('+91');
    expect(await sql`SELECT end_reason, end_estimated FROM table_sessions WHERE id = ${t.session!.id}::uuid`).toMatchObject([{ end_reason: 'paid', end_estimated: false }]);
    expect((await staff({ status: 'paid' })).status).toBe(409); // tapped twice
    expect((await guest('bill', asha.phone)).status).toBe(404);
  });

  it('can be taken back while only asked for, and asked for again', async () => {
    const { phone } = await open();
    expect((await guest('bill/cancel', phone)).status).toBe(200); // nothing to take back
    await guest('bill', phone);
    await kept((r) => r.length === 1);
    expect((await guest('bill/cancel', phone)).status).toBe(200);
    await kept((r) => r.length === 0);
    await guest('bill', phone);
    await kept((r) => r[0]?.status === 'requested');
  });

  it('after paid the guests keep their room', async () => {
    const asha = await open();
    await staff({ status: 'paid', amount: 5000 });
    const c = await connect(asha.room!.code);
    c.send({ type: 'hello', roomCode: asha.room!.code, seatToken: asha.room!.seatToken, lastSeq: 0 });
    expect(await c.next('welcome')).toBeTruthy();
    expect((await open()).status).toBe(200); // and the table is free for the next group
  });

  it('the amount is never sent to phones when the cafe keeps it off them; staff see it', async () => {
    await sql`UPDATE cafes SET show_bill_amount = false WHERE id = ${CAFE_A}::uuid`;
    const { phone } = await open();
    const page = await phoneSocket(phone);
    const { ticket } = await post<{ ticket: string }>(`/partner/api/${CAFE_A}/floor/ticket`, {}, STAFF_A);
    const desk = await socket<StaffMsg>('/staff-ws', { type: 'hello', ticket });
    expect((await staff({ status: 'ready', amount: 987654 })).session!.bill!.amount).toBe(987654);
    expect(billOf(await page.until((m) => billOf(m)?.status === 'ready'))).toEqual({ status: 'ready', amount: null, currency: 'INR' });
    expect((await desk.until((m) => !!m.tables.find((t) => t.id === A1.id)!.session?.bill)).tables[0]!.session!.bill!.amount).toBe(987654);
    await staff({ status: 'paid' });
    await page.until((m) => m.type === 'over');
    expect(JSON.stringify(page.got)).not.toContain('987654');
    // Turned on in the settings: open pages follow.
    const next = await phoneSocket((await open()).phone);
    await staff({ status: 'ready', amount: 100 });
    await post(`/partner/api/${CAFE_A}`, { showBillAmount: true }, OWNER_A, 'PATCH');
    await next.until((m) => billOf(m)?.amount === 100);
  });

  it('only the cafe’s own people, and only whole amounts', async () => {
    await open();
    for (const [who, table, cafe] of [[PLAYER_ID, A1.id, CAFE_A], [OWNER_B, A1.id, CAFE_A], [OWNER_B, A1.id, CAFE_B]] as const) expect((await staff({ status: 'paid', amount: 1 }, who, table, cafe)).status).toBe(404);
    for (const amount of [1.5, -1, '100', 200_000_000_000, undefined]) expect((await staff({ status: 'ready', amount })).status).toBe(400);
    expect((await staff({ status: 'requested' })).status).toBe(400);
    expect((await staff({ status: 'ready', amount: 1 }, STAFF_A, A2.id)).status).toBe(409); // nobody is there
    expect((await staff({ status: 'ready', amount: null }, ADMIN_ID)).session!.bill).toMatchObject({ status: 'ready', amount: null });
  });
});

describe('a table with an open bill', () => {
  it('waits 4 hours after the last sign of life, then ends by itself, estimated and unpaid', async () => {
    const { phone } = await open();
    const page = await phoneSocket(phone);
    await page.until((m) => m.type === 'table');
    await guest('bill', phone);
    page.close();
    await vi.waitFor(async () => expect(await runInDurableObject(floor(), (f) => (f as unknown as { tables: Map<string, { session: { quietSince?: number } }> }).tables.get(A1.id)!.session.quietSince)).toBeTruthy());
    await later(IDLE_MS + 60_000);
    expect(await isOpen()).toBe(true);
    await staff({ status: 'ready', amount: 700 }); // staff are at it: the wait starts over
    await later(UNJOINED_MS - 60_000);
    expect(await isOpen()).toBe(true);
    await later(2 * 60_000);
    expect(await isOpen()).toBe(false);
    const [s] = await vi.waitFor(async () => {
      const r = await sql<{ end_reason: string; end_estimated: boolean; ended_at: Date }[]>`SELECT end_reason, end_estimated, ended_at FROM table_sessions WHERE cafe_id = ${CAFE_A}::uuid AND ended_at IS NOT NULL`;
      expect(r).toHaveLength(1);
      return r;
    }, 5000);
    expect(s).toMatchObject({ end_reason: 'idle', end_estimated: true });
    expect(Math.abs(Date.now() - s!.ended_at.getTime() - (UNJOINED_MS + 60_000))).toBeLessThan(20_000);
    expect((await kept((r) => r.length === 1))[0]).toMatchObject({ status: 'ready' });
    expect((await recent()).bills).toEqual([]);
  });

  it('is an ordinary table again once the question is taken back', async () => {
    const { phone } = await open();
    await guest('bill', phone);
    await later(1000);
    await guest('bill/cancel', phone);
    await later(IDLE_MS + 60_000);
    expect(await isOpen()).toBe(false);
  });
});

describe('correcting a paid bill', () => {
  /** A paid bill of a stay that ended so many hours ago. */
  async function paid(hours: number) {
    const id = crypto.randomUUID();
    await sql`INSERT INTO table_sessions (id, cafe_id, table_id, started_at, ended_at, end_reason, opened_by) VALUES (${id}, ${CAFE_A}, ${A1.id}, now() - ${`${hours + 1} hours`}::interval, now() - ${`${hours} hours`}::interval, 'paid', 'staff')`;
    await sql`INSERT INTO bills (session_id, cafe_id, status, amount_minor, currency, paid_at, updated_at, updated_by) VALUES (${id}, ${CAFE_A}, 'paid', 5000, 'INR', now() - ${`${hours} hours`}::interval, now() - ${`${hours} hours`}::interval, 'before')`;
    return id;
  }

  it('within 24 hours after the end, keeping the amount, who and when', async () => {
    const [soon, late] = [await paid(23.9), await paid(24.1)];
    expect((await recent()).bills).toMatchObject([{ sessionId: soon, table: 'Table 1', amount: 5000, currency: 'INR' }]);
    expect(await correct(soon, 5550)).toMatchObject({ status: 200, sessionId: soon, amount: 5550 });
    expect((await correct(late, 1)).status).toBe(409);
    const rows = await sql`SELECT session_id, amount_minor, updated_by, updated_at > now() - interval '1 minute' AS now FROM bills WHERE cafe_id = ${CAFE_A}::uuid`;
    expect(rows.find((r) => r.session_id === soon)).toMatchObject({ amount_minor: '5550', updated_by: expect.stringContaining('+91'), now: true });
    expect(rows.find((r) => r.session_id === late)).toMatchObject({ amount_minor: '5000', updated_by: 'before' });
    // The Floor's own row sent once more (it does that after a crash) doesn't bring the old amount back.
    const at = Date.now() - 60_000;
    await writeBill(sql, CAFE_A, { row: 'bill', sessionId: soon, bill: { status: 'paid', amount: 5000, currency: 'INR', requestedAt: null, readyAt: null, paidAt: at, at, by: 'x' } });
    expect((await recent()).bills[0]!.amount).toBe(5550);
  });

  it('only by the cafe’s own people, and only what is paid', async () => {
    const id = await paid(1);
    expect((await correct(id, 1, OWNER_B)).status).toBe(404);
    expect((await correct(id, 1, OWNER_B, CAFE_B)).status).toBe(404);
    expect((await recent(OWNER_B)).status).toBe(404);
    expect((await correct('nonsense', 1)).status).toBe(404);
    expect((await correct(id, 1.5)).status).toBe(400);
    await sql`UPDATE bills SET status = 'ready' WHERE session_id = ${id}::uuid`;
    expect((await correct(id, 1)).status).toBe(404);
    await sql`UPDATE bills SET status = 'paid' WHERE session_id = ${id}::uuid`;
    await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_A}::uuid`;
    expect((await correct(id, 1)).status).toBe(403);
  });
});
