import type { GuestClientMsg, GuestMsg, StaffMsg, StaffTable, TableLook, TableSeat as AnySeat } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import postgres, { type Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Floor, IDLE_MS, LOCK_MS, UNJOINED_MS } from '../src/floor';
import { networkHash } from '../src/nearby';
import { cleanUp, metres } from '../src/tables';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A, TABLES, act, asAdmin, connect, lobbyWhere, testDb, twoCafes } from './helpers';

/** With a room, as all but a latecomer get. */
type TableSeat = AnySeat & { room: NonNullable<AnySeat['room']> };
const { A1, A2, B1 } = TABLES;
const CAFE_IP = '203.0.113.7';
const AWAY_IP = '198.51.100.9';
const HERE = { by: 'location', lat: 12.9716, lng: 77.5946, accuracy: 20 };

let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(() => sql.end());
const floor = (cafe = CAFE_A) => env.FLOOR.get(env.FLOOR.idFromName(cafe));
beforeEach(async () => {
  // Every floor empty and its rows sent, before the cafes are made afresh.
  for (const cafe of [CAFE_A, CAFE_B]) {
    await runInDurableObject(floor(cafe), async (f) => void (await Promise.all((await f.openTables()).map((id) => f.staff(id, { do: 'clear' })))));
    await sent(cafe);
    await runInDurableObject(floor(cafe), (_f, s) => s.storage.deleteAll());
    await evictDurableObject(floor(cafe), { webSockets: 'close' });
  }
  await twoCafes();
  await sql`INSERT INTO cafe_networks (cafe_id, hash, label, added_by) VALUES (${CAFE_A}::uuid, ${await networkHash(CAFE_IP, 'cardtable-dev-salt')}, 'Guests', 'test')`;
});
/** Waits until the Floor isn't talking to the database. */
const sent = (cafe = CAFE_A) => vi.waitFor(() => runInDurableObject(floor(cafe), (f: Floor) => expect((f as unknown as { flushing: boolean }).flushing).toBe(false)), 5000);

type Answer<T> = { status: number; error?: string; need?: string; waitSeconds?: number } & T;
async function guest<T = TableSeat>(path: string, body: unknown, ip = AWAY_IP): Promise<Answer<T>> {
  const res = await SELF.fetch(`${BASE}/tables/api${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': ip } });
  return { status: res.status, ...((await res.json()) as T) };
}
const look = (token: string, phone?: string, ip?: string) => guest<TableLook>('/look', { token, ...(phone && { phone }) }, ip);
const open = (token = A1.token, name = 'Asha', proof: unknown = HERE) => guest('/open', { token, name, proof });
const join = (code: string, name = 'Ben', opts: { device?: string; ip?: string; token?: string } = {}) => guest('/join', { token: opts.token ?? A1.token, name, code, ...(opts.device && { device: opts.device }) }, opts.ip);
async function staff<T = StaffTable>(action: string, body: unknown = {}, table = A1.id, who = STAFF_A, cafe = CAFE_A): Promise<Answer<T>> {
  const res = await SELF.fetch(`${BASE}/partner/api/${cafe}/floor${action === 'ticket' ? '/ticket' : `/tables/${table}/${action}`}`, { method: 'POST', body: JSON.stringify(body), headers: await asAdmin(who) });
  return { status: res.status, ...((await res.json()) as T) };
}

/** A phone's or staff page's socket to the Floor. */
async function socket<M extends { type: string }>(path: string, hello: object, cafe = CAFE_A) {
  const res = await SELF.fetch(`${BASE}/tables/api${path}?cafe=${cafe}`, { headers: { Upgrade: 'websocket' } });
  const ws = res.webSocket!;
  ws.accept();
  const got: M[] = [];
  const closed = new Promise<number>((r) => ws.addEventListener('close', (e) => r(e.code)));
  ws.addEventListener('message', (e) => void got.push(JSON.parse(e.data as string) as M));
  ws.send(JSON.stringify(hello));
  return {
    got,
    closed,
    send: (m: GuestClientMsg) => ws.send(JSON.stringify(m)),
    close: () => ws.close(),
    /** Waits until the latest message passes. */
    until: (ok: (m: M) => boolean) => vi.waitFor(() => (expect(got.length && ok(got.at(-1)!)).toBe(true), got.at(-1)!), 5000),
  };
}
const phoneSocket = (phone: string) => socket<GuestMsg>('/ws', { type: 'hello', phone });
const staffSocket = async (who = STAFF_A) => socket<StaffMsg>('/staff-ws', { type: 'hello', ticket: (await staff<{ ticket: string }>('ticket', {}, '', who)).ticket });
const tableIn = (m: StaffMsg, id = A1.id) => m.tables.find((t) => t.id === id)!;

/** Connects a phone to the group's room with the seat it was given. */
async function inRoom(seat: TableSeat['room']) {
  const c = await connect(seat.code);
  c.send({ type: 'hello', roomCode: seat.code, seatToken: seat.seatToken, lastSeq: 0 });
  await c.next('welcome');
  return c;
}
/** The host picks a game and starts it. */
async function play(host: Awaited<ReturnType<typeof inRoom>>, seat: TableSeat['room'], game = 'most-likely-to', options?: object) {
  const res = await SELF.fetch(`${BASE}/rooms/${seat.code}/next`, { method: 'POST', body: JSON.stringify({ gmToken: seat.seatToken, game, options }) });
  expect(await res.json()).toEqual({ ok: true });
  host.send(act(`start${Math.random()}`, { type: 'start' }));
  await host.until('started');
}

type Row = { id: string; room_code: string; started_at: Date; ended_at: Date | null; end_reason: string | null; end_estimated: boolean; opened_by: string; phones: number; peak_group: number; remote_players: number; party_size: number | null; play_seconds: number };
/** The table's rows in the database, oldest first, once `ok`. */
const rows = (ok: (r: Row[]) => boolean, table = A1.id) =>
  vi.waitFor(async () => {
    const r = await sql<Row[]>`SELECT * FROM table_sessions WHERE table_id = ${table}::uuid ORDER BY started_at, id`;
    expect(ok([...r])).toBe(true);
    return [...r];
  }, 5000);

/** Moves everything the Floor remembers about a table into the past, as if `ms` had gone by, then lets the alarm ring. */
async function later(ms: number, table = A1.id) {
  await runInDurableObject(floor(), async (f, s) => {
    const back = (v: unknown, key = ''): unknown =>
      typeof v === 'number' && v > 1e12 ? v - ms : Array.isArray(v) ? v.map((x) => back(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x, k)])) : (void key, v);
    const tables = (f as unknown as { tables: Map<string, unknown> }).tables;
    const t = back(tables.get(table));
    tables.set(table, t);
    await s.storage.put(`t:${table}`, t);
    await s.storage.setAlarm(Date.now() + 60_000);
  });
  await runDurableObjectAlarm(floor());
}
const dbAway = (away: boolean) =>
  runInDurableObject(floor(), (f: Floor) => {
    const g = f as unknown as { real?: () => Sql; retryAt: number };
    g.real ??= f.openDb;
    f.openDb = away ? () => postgres('postgresql://nobody@127.0.0.1:1/none', { max: 1, connect_timeout: 1 }) : g.real;
    if (!away) g.retryAt = 0;
  });

describe('opening a table', () => {
  it('shows the cafe and the table, and only for a live QR code', async () => {
    const r = await look(A1.token, undefined, CAFE_IP);
    expect(r).toMatchObject({ status: 200, cafe: { id: CAFE_A, name: 'Hop House' }, table: { id: A1.id, label: 'Table 1' }, state: 'free', wifi: { name: 'HopHouse-Guest', password: 'hops-and-malt' }, onWifi: true, canLocate: true });
    expect((await look(A1.token)).onWifi).toBe(false);
    expect(JSON.stringify(r)).not.toContain(A1.token);
    expect((await look('nobodys-token-01234567')).status).toBe(404);
    await sql`UPDATE cafe_tables SET token = 'tableA1-new-one-012345' WHERE id = ${A1.id}::uuid`;
    expect([(await look(A1.token)).status, (await open()).status, (await join('1234')).status]).toEqual([404, 404, 404]);
    await sql`UPDATE cafe_tables SET archived_at = now() WHERE id = ${A2.id}::uuid`;
    expect((await look(A2.token)).status).toBe(404);
    await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_B}::uuid`;
    expect((await look(B1.token)).status).toBe(404);
  });

  it('needs the cafe’s Wi-Fi, its place, or a code from staff', async () => {
    const no = async (proof: unknown, ip?: string) => {
      const r = await guest('/open', { token: A1.token, name: 'Asha', proof }, ip);
      expect(r).toMatchObject({ status: 403, need: 'presence' });
    };
    await no({ by: 'wifi' });
    await no({ ...HERE, lat: 13.1 });
    await no({ ...HERE, accuracy: 900 }); // too vague
    await no({ by: 'code', code: '123456' });
    expect((await guest('/open', { token: B1.token, name: 'x', proof: { by: 'wifi' } }, CAFE_IP)).status).toBe(403); // another cafe's Wi-Fi
    const seat = await guest('/open', { token: A1.token, name: 'Asha', proof: { by: 'wifi' } }, CAFE_IP);
    expect(seat).toMatchObject({ status: 200, cafeId: CAFE_A, tableId: A1.id, label: 'Table 1', room: { host: true } });
    expect(seat.code).toMatch(/^\d{4}$/);
    expect((await rows((r) => r.length === 1))[0]).toMatchObject({ room_code: seat.room.code, opened_by: 'wifi', phones: 1, ended_at: null });
    // About 170 m away: outside the 150 m, unless the phone itself says it may be 30 m off.
    const near = { ...HERE, lat: HERE.lat + 0.00153 };
    expect(metres(HERE.lat, HERE.lng, near.lat, near.lng)).toBeCloseTo(170, -1);
    expect((await open(A2.token, 'x', { ...near, accuracy: 5 })).status).toBe(403);
    expect((await open(A2.token, 'x', { ...near, accuracy: 30 })).status).toBe(200);
  });

  it('two phones scanning one free table at the same instant: one opens it, the others are asked for its code', async () => {
    const all = await Promise.all(['Asha', 'Ben', 'Chitra', 'Dev'].map((n) => open(A1.token, n)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    const won = all.find((r) => r.status === 200)!;
    expect((await look(A1.token)).state).toBe('open');
    expect((await look(A1.token, won.phone)).state).toBe('yours');
    const ben = await join(won.code);
    expect(ben).toMatchObject({ status: 200, room: { code: won.room.code, host: false } });
    expect(await rows((r) => r[0]?.phones === 2)).toHaveLength(1);
  });

  it('a code from staff opens it once; five wrong tries cancel the code', async () => {
    const first = (await staff('opening-code')).openingCode!.code;
    for (let i = 0; i < 5; i++) expect((await open(A1.token, 'x', { by: 'code', code: first === '000000' ? '000001' : '000000' })).status).toBe(403);
    expect((await open(A1.token, 'x', { by: 'code', code: first })).status).toBe(403);
    const { code } = (await staff('opening-code')).openingCode!;
    expect((await open(A1.token, 'Asha', { by: 'code', code })).status).toBe(200);
    await staff('clear');
    expect((await open(A1.token, 'Ben', { by: 'code', code })).status).toBe(403);
    expect((await rows((r) => r.length === 1 && !!r[0]!.ended_at))[0]!.opened_by).toBe('staff_code');
  });
});

describe('the table code', () => {
  it('a phone waits after 5 wrong codes, a network after 10; others are not held up', async () => {
    const { code } = await open();
    const bad = code === '0000' ? '0001' : '0000';
    for (let i = 0; i < 5; i++) expect((await join(bad, 'x', { device: 'phone-one', ip: '1.1.1.1' })).status).toBe(403);
    const wait = await join(code, 'x', { device: 'phone-one', ip: '1.1.1.1' });
    expect(wait.status).toBe(429);
    expect(wait.waitSeconds).toBeGreaterThan(290);
    for (let i = 0; i < 5; i++) expect((await join(bad, 'x', { device: 'phone-two', ip: '1.1.1.1' })).status).toBe(403);
    expect((await join(code, 'x', { device: 'phone-three', ip: '1.1.1.1' })).status).toBe(429);
    expect((await join(code, 'Ben', { device: 'phone-four', ip: '2.2.2.2' })).status).toBe(200);
    await evictDurableObject(floor()); // the count survives sleep
    expect((await join(code, 'x', { device: 'phone-one', ip: '3.3.3.3' })).status).toBe(429);
    await later(6 * 60_000);
    expect((await join(code, 'x', { device: 'phone-one', ip: '3.3.3.3' })).status).toBe(200);
  });

  it('changes by itself after 30 wrong tries; everyone at the table sees the new one and nobody is locked out', async () => {
    const asha = await open();
    const phone = await phoneSocket(asha.phone);
    await phone.until((m) => m.type === 'table' && m.code === asha.code);
    const bad = asha.code === '0000' ? '0001' : '0000';
    for (let i = 0; i < 30; i++) expect((await join(bad, 'x', { device: `stranger-${i}`, ip: `9.9.9.${i}` })).status).toBe(403);
    const now = await phone.until((m) => m.type === 'table' && m.code !== asha.code);
    expect((await join(asha.code, 'x')).status).toBe(403);
    expect((await join((now as { code: string }).code)).status).toBe(200);
    expect((await look(A1.token, asha.phone)).state).toBe('yours');
  });
});

describe('staff', () => {
  it('only the cafe’s own people, and only its own tables', async () => {
    expect((await staff('seat', {}, A1.id, PLAYER_ID)).status).toBe(404);
    expect((await staff('seat', {}, A1.id, OWNER_B)).status).toBe(404);
    expect((await staff('ticket', {}, '', OWNER_B)).status).toBe(404);
    expect((await staff('seat', {}, A1.id, OWNER_B, CAFE_B)).status).toBe(404); // B's owner, B's floor, A's table
    expect((await staff('seat', {}, A1.id, OWNER_A)).status).toBe(200);
    expect((await staff('seat', {}, A2.id, ADMIN_ID)).status).toBe(200);
    expect((await staff('dance')).status).toBe(400);
    expect((await staff('party', { size: 99 })).status).toBe(400);
  });

  it('a ticket opens one live page; it lists every table and never a QR token', async () => {
    const { ticket } = await staff<{ ticket: string }>('ticket');
    const page = await socket<StaffMsg>('/staff-ws', { type: 'hello', ticket });
    const m = await page.until((x) => x.type === 'floor');
    expect(m.tables.map((t) => [t.label, t.state])).toEqual([['Table 1', 'free'], ['Table 2', 'free']]);
    const again = await socket<StaffMsg>('/staff-ws', { type: 'hello', ticket });
    expect(await again.closed).toBe(4001);
    const asha = await open();
    const seen = tableIn(await page.until((x) => tableIn(x).state === 'open'));
    expect(seen.session).toMatchObject({ openedBy: 'location', code: asha.code, phones: [{ name: 'Asha', connected: false }], remote: 0, game: null, bill: null });
    expect(JSON.stringify(page.got)).not.toMatch(/tableA|hash/);
    expect(JSON.stringify(page.got)).not.toContain(asha.phone);
    await runInDurableObject(floor(), (f: Floor) => f.dropMember(STAFF_A));
    expect(await page.closed).toBe(4000);
  });

  it('seats a table before anyone scans; the first phone with the code hosts its room', async () => {
    const t = await staff('seat');
    expect(t).toMatchObject({ state: 'open', session: { openedBy: 'staff', phones: [] } });
    expect((await staff('seat')).session!.id).toBe(t.session!.id); // tapped twice
    expect((await staff('party', { size: 5 })).session!.partySize).toBe(5);
    expect((await open()).status).toBe(409);
    const [asha, ben] = [await join(t.session!.code, 'Asha'), await join(t.session!.code, 'Ben')];
    expect([asha.room.host, ben.room.host, ben.room.code === asha.room.code]).toEqual([true, false, true]);
    expect((await rows((r) => r[0]?.phones === 2))[0]).toMatchObject({ opened_by: 'staff', party_size: 5, peak_group: 2, room_code: asha.room.code });
  });

  it('restart: every phone is out, the room is closed, and only a new code from staff opens the table', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const page = await phoneSocket(asha.phone);
    await page.until((m) => m.type === 'table');
    const room = await inRoom(ben.room);
    const t = await staff('restart');
    expect(t).toMatchObject({ state: 'locked', session: null, openingCode: { code: expect.stringMatching(/^\d{6}$/) } });
    expect(await page.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'restarted' });
    expect(await room.closed).toBe(4000);
    // Nothing they still hold works: seat token, room code, table code, phone token.
    const back = await connect(ben.room.code);
    back.send({ type: 'hello', roomCode: ben.room.code, seatToken: ben.room.seatToken, lastSeq: 0 });
    expect(await back.closed).toBe(4000);
    expect((await join(asha.code)).status).toBe(409);
    expect((await guest('/room', { cafeId: CAFE_A, phone: ben.phone })).status).toBe(404);
    expect(await (await phoneSocket(ben.phone)).until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'restarted' });
    // Being at the cafe isn't enough now; the code is.
    expect((await look(A1.token)).state).toBe('locked');
    expect(await open()).toMatchObject({ status: 403, error: expect.stringContaining('staff') });
    expect((await open(A1.token, 'New', { by: 'code', code: t.openingCode!.code })).status).toBe(200);
    expect((await rows((r) => r.length === 2)).map((r) => r.end_reason)).toEqual(['restarted', null]);
  });

  it('a locked table frees itself after 15 minutes', async () => {
    await open();
    await staff('restart');
    const page = await staffSocket();
    await page.until((m) => tableIn(m).state === 'locked');
    await later(LOCK_MS + 1000);
    expect(tableIn(await page.until((m) => tableIn(m).state === 'free')).openingCode).toBeNull();
    expect((await open()).status).toBe(200);
  });

  it('removes a phone: its phone token, room seat, the room’s link and the old table code all stop working', async () => {
    const asha = await open();
    const ben = await join(asha.code, 'Ben');
    const host = await inRoom(asha.room);
    host.send(act('auto', { type: 'setAutoJoin', on: true }));
    const [benRoom, benPage, page] = [await inRoom(ben.room), await phoneSocket(ben.phone), await staffSocket()];
    const { id } = tableIn(await page.until((m) => tableIn(m).session?.phones.filter((p) => p.connected).length === 2)).session!.phones.find((p) => p.name === 'Ben')!;
    const t = await staff('remove', { phone: id });
    expect(t.session!.phones.map((p) => p.name)).toEqual(['Asha']);
    expect(t.session!.code).not.toBe(asha.code);
    expect(await benPage.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'removed' });
    expect(await benRoom.closed).toBe(4000);
    expect((await join(asha.code)).status).toBe(403);
    expect((await guest('/room', { cafeId: CAFE_A, phone: ben.phone })).status).toBe(404);
    expect(await (await phoneSocket(ben.phone)).closed).toBe(4000);
    const back = await connect(ben.room.code);
    back.send({ type: 'hello', roomCode: ben.room.code, seatToken: ben.room.seatToken, lastSeq: 0 });
    expect(await back.next('error')).toMatchObject({ code: 'bad-token' });
    // By the room's link, under another name: the host is asked, although the room lets friends in by itself.
    const link = await connect(ben.room.code);
    link.send({ type: 'hello', roomCode: ben.room.code, name: 'Not Ben', lastSeq: 0 });
    expect((await lobbyWhere(host, (m) => m.pending.length > 0)).pending).toMatchObject([{ name: 'Not Ben' }]);
    expect(link.inbox).toEqual([]);
    await vi.waitFor(async () => expect(await sql`SELECT removed FROM session_phones WHERE phone_id = ${id}::uuid AND left_at IS NOT NULL`).toMatchObject([{ removed: true }]), 5000);
  });

  it('removes the host in the middle of a game: someone else hosts and the game goes on; the last phone removed closes the room', async () => {
    const asha = await open();
    const others = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra'), await join(asha.code, 'Dev')];
    const host = await inRoom(asha.room);
    const ben = await inRoom(others[0]!.room);
    await play(host, asha.room);
    const page = await staffSocket();
    const at = tableIn(await page.until((m) => tableIn(m).session?.game === 'most-likely-to')).session!;
    const id = (name: string) => at.phones.find((p) => p.name === name)!.id;
    expect((await staff('remove', { phone: id('Asha') })).status).toBe(200);
    const lobby = await lobbyWhere(ben, (m) => m.seats.length === 3);
    expect(lobby.seats.find((s) => s.role === 'gm')!.name).toBe('Ben');
    expect(lobby.playing).toBe(true);
    for (const n of ['Chitra', 'Dev', 'Ben']) expect((await staff('remove', { phone: id(n) })).status).toBe(200);
    expect(await ben.closed).toBe(4000);
    const next = await join((await staff('party', { size: 2 })).session!.code, 'Eve');
    expect(next.room).toMatchObject({ host: true });
    expect(next.room.code).not.toBe(asha.room.code);
  });

  it('clear: the group is done, but its room and game go on without the table', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const [host, two] = [await inRoom(asha.room), await inRoom(ben.room)];
    const stub = env.ROOM.get(env.ROOM.idFromName(asha.room.code));
    expect(await stub.tableOf()).toMatchObject({ cafeId: CAFE_A, tableId: A1.id });
    expect(await staff('clear')).toMatchObject({ state: 'free', session: null });
    expect(await stub.tableOf()).toBeNull();
    host.send(act('auto', { type: 'setAutoJoin', on: true }));
    const late = await connect(asha.room.code);
    late.send({ type: 'hello', roomCode: asha.room.code, name: 'Friend', lastSeq: 0 });
    await late.next('welcome');
    expect((await lobbyWhere(two, (m) => m.seats.length === 3)).seats).toHaveLength(3);
    const next = await open(A1.token, 'New');
    expect(next.room.code).not.toBe(asha.room.code);
    expect((await guest('/room', { cafeId: CAFE_A, phone: asha.phone })).status).toBe(404);
  });
});

describe('phones', () => {
  it('leave; and get a new room when theirs is over', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const auth = (phone: string) => ({ cafeId: CAFE_A, phone });
    expect((await guest('/room', auth(ben.phone))).room).toEqual(ben.room); // the same seat, not a second one
    const page = await phoneSocket(ben.phone);
    await page.until((m) => m.type === 'table' && m.phones === 2);
    const host = await inRoom(asha.room);
    host.send(act('end', { type: 'endNight' }));
    await lobbyWhere(host, (m) => !!m.night?.ended);
    const room = (await guest('/room', auth(ben.phone))).room;
    expect(room).toMatchObject({ host: true });
    expect(room.code).not.toBe(asha.room.code);
    await page.until((m) => m.type === 'table' && m.roomCode === room.code);
    expect((await guest('/room', auth(asha.phone))).room).toMatchObject({ code: room.code, host: false });
    expect(await guest('/leave', auth(ben.phone))).toEqual({ status: 200, ok: true });
    expect(await page.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'left' });
    expect((await guest('/leave', auth(ben.phone))).status).toBe(404);
    expect((await guest('/leave', { cafeId: CAFE_B, phone: asha.phone })).status).toBe(404); // another cafe's floor
    expect((await look(A1.token, ben.phone)).state).toBe('open');
  });

  it('someone the host took out of the room is not put back by asking again', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const [host, two] = [await inRoom(asha.room), await inRoom(ben.room)];
    host.send(act('rm', { type: 'remove', seat: 's2' }));
    expect(await two.closed).toBe(4000);
    expect((await guest('/room', { cafeId: CAFE_A, phone: ben.phone })).status).toBe(410);
  });

  it('come back after a dropped line, and after the Floor has slept', async () => {
    const asha = await open();
    const page = await staffSocket();
    const phone = await phoneSocket(asha.phone);
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === true);
    phone.close();
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === false);
    const again = await phoneSocket(asha.phone);
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === true);
    await evictDurableObject(floor()); // hibernates: the sockets stay
    const ben = await join(asha.code);
    expect(ben.status).toBe(200);
    expect(await again.until((m) => m.type === 'table' && m.phones === 2)).toMatchObject({ label: 'Table 1', code: asha.code, roomCode: asha.room.code, wifi: { name: 'HopHouse-Guest' }, bill: null, offers: [] });
    expect(tableIn(await page.until((m) => tableIn(m).session?.phones.length === 2)).session!.phones.map((p) => p.connected)).toEqual([true, false]);
  });

  it('nobody gets into a room during its game: a latecomer sits at the table without one, a friend by the link waits', async () => {
    const asha = await open();
    const more = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra')];
    const host = await inRoom(asha.room);
    await inRoom(more[0]!.room);
    host.send(act('auto', { type: 'setAutoJoin', on: true }));
    await play(host, asha.room);
    const dev = await join(asha.code, 'Dev');
    expect([dev.status, dev.room]).toEqual([200, null]);
    const again = (to?: string) => guest('/room', { cafeId: CAFE_A, phone: dev.phone, ...(to && { to }) });
    expect((await again()).room).toBeNull();
    expect((await again(asha.room.code)).status).toBe(409);
    const friend = await connect(asha.room.code);
    friend.send({ type: 'hello', roomCode: asha.room.code, name: 'Friend', lastSeq: 0 });
    host.send(act('pause', { type: 'pause' }));
    await host.until('phase');
    expect((await again(asha.room.code)).status).toBe(409); // paused is still on
    expect(friend.all).toEqual([]);
    host.send(act('stop', { type: 'end' }));
    await host.until('ended');
    await friend.next('welcome');
    expect((await again(asha.room.code)).room).toMatchObject({ code: asha.room.code, host: false });
  });
});

describe('several rooms at one table', () => {
  const to = (phone: string, room?: string) => guest<{ room: TableSeat['room'] }>('/room', { cafeId: CAFE_A, phone, ...(room && { to: room }) });
  type TableMsg = Extract<GuestMsg, { type: 'table' }>;
  const table = async (page: { until: (ok: (m: GuestMsg) => boolean) => Promise<GuestMsg> }, ok: (m: TableMsg) => boolean) => (await page.until((m) => m.type === 'table' && ok(m))) as TableMsg;
  const stop = async (host: Awaited<ReturnType<typeof inRoom>>) => {
    host.send(act(`stop${Math.random()}`, { type: 'end' }));
    await host.until('ended');
  };

  it('five split into three and two, both play at once, and it all counts for the one table', async () => {
    const asha = await open();
    const [ben, chitra, dev, eve] = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra'), await join(asha.code, 'Dev'), await join(asha.code, 'Eve')];
    const page = await phoneSocket(asha.phone);
    const two = (await to(dev!.phone, 'new')).room;
    expect(two).toMatchObject({ host: true });
    expect(two.code).not.toBe(asha.room.code);
    const eveRoom = (await to(eve!.phone, two.code)).room;
    expect(eveRoom).toMatchObject({ code: two.code, host: false });
    expect((await to(eve!.phone)).room).toEqual(eveRoom); // "our game" is now that one
    const host = await inRoom(asha.room);
    const other = await inRoom(two);
    await inRoom(ben!.room);
    await inRoom(chitra!.room);
    const guestThere = await inRoom(eveRoom);
    await play(host, asha.room);
    await play(other, two, 'four-in-a-row', { wins: 1 });
    const now = await table(page, (m) => m.rooms.length === 2 && m.rooms.every((r) => r.game));
    expect(now.rooms).toMatchObject([{ host: 'Asha', people: ['Asha', 'Ben', 'Chitra'] }, { code: two.code, host: 'Dev', people: ['Dev', 'Eve'] }]);
    expect([now.roomCode, now.phones]).toEqual([asha.room.code, 5]);
    await runInDurableObject(env.ROOM.get(env.ROOM.idFromName(asha.room.code)), (x) => void (x.play!.startedAt -= 5 * 60_000)); // long enough not to be a false start
    await stop(host);
    // Each fills a column of their own; whoever's turn it isn't is refused.
    for (let i = 0; i < 5; i++)
      for (const [c, col] of [[other, 0], [guestThere, 1]] as const) {
        c.send(act(`d${i}${col}`, { type: 'drop', col }));
        await c.answer(`d${i}${col}`);
      }
    const done = await table(page, (m) => m.night.games.length === 2);
    expect(done.night.scores.map((x) => x.name).sort()).toEqual(['Asha', 'Ben', 'Chitra', 'Dev', 'Eve']);
    expect(done.night.scores.find((x) => x.seat === done.me)!.name).toBe('Asha');
    expect(done.night.scores[0]).toMatchObject({ name: expect.stringMatching(/Dev|Eve/), wins: 1, played: 1 });
    expect(done.night.scores.filter((x) => x.wins)).toHaveLength(1);

    // Together again: the second room is gone once its last phone has left it.
    for (const p of [dev!, eve!]) expect((await to(p.phone, asha.room.code)).room).toMatchObject({ code: asha.room.code, host: false });
    expect((await table(page, (m) => m.rooms.length === 1)).rooms[0]!.people).toHaveLength(5);
    expect((await to(ben!.phone, two.code)).status).toBe(409);
    await staff('clear');
    expect(await page.until((m) => m.type === 'over')).toMatchObject({ why: 'cleared', night: { ended: true, games: [{}, {}] } });
    const [row] = await rows((r) => !!r[0]?.ended_at);
    expect(row).toMatchObject({ phones: 5, peak_group: 5 });
    await vi.waitFor(async () => expect(await sql`SELECT game_id, cardinality(at_table) AS here, finished FROM session_games WHERE session_id = ${row!.id}::uuid ORDER BY started_at`).toMatchObject([{ here: 3, finished: true }, { here: 2, finished: true }]), 5000);
  });

  it('in a game nobody can go to another room; they leave the game first, and it goes on, also without its host', async () => {
    const asha = await open();
    const others = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra'), await join(asha.code, 'Dev'), await join(asha.code, 'Eve')];
    const two = (await to(others[3]!.phone, 'new')).room;
    const host = await inRoom(asha.room);
    const ben = await inRoom(others[0]!.room);
    const page = await phoneSocket(asha.phone);
    await play(host, asha.room);
    for (const where of ['new', two.code]) expect((await to(asha.phone, where)).status).toBe(409);
    expect((await to(asha.phone)).room).toEqual(asha.room); // still its seat
    expect((await to(asha.phone, 'none')).room).toBeNull();
    expect(await host.closed).toBe(4000);
    const lobby = await lobbyWhere(ben, (m) => m.seats.length === 3);
    expect([lobby.seats.find((s) => s.role === 'gm')!.name, lobby.playing]).toEqual(['Ben', true]);
    await table(page, (m) => m.roomCode === null);
    expect((await to(asha.phone, asha.room.code)).status).toBe(409);
    expect((await to(asha.phone, two.code)).room).toMatchObject({ code: two.code });
  });

  it('removed from a running game by the host: free to go to another room', async () => {
    const asha = await open();
    const more = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra'), await join(asha.code, 'Dev')];
    const host = await inRoom(asha.room);
    const page = await phoneSocket(more[0]!.phone);
    await play(host, asha.room);
    host.send(act('rm', { type: 'remove', seat: 's2' }));
    await table(page, (m) => m.roomCode === null);
    expect((await to(more[0]!.phone, 'new')).room).toMatchObject({ host: true });
  });

  it('going to another room after a game leaves the others their results', async () => {
    const asha = await open();
    const more = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra')];
    const [host, chitra] = [await inRoom(asha.room), await inRoom(more[1]!.room)];
    await play(host, asha.room);
    await stop(host);
    await chitra.until('ended');
    chitra.all.length = 0;
    expect((await to(more[0]!.phone, 'new')).room).toMatchObject({ host: true });
    expect((await lobbyWhere(chitra, (m) => m.seats.length === 2)).over).toBe(true);
    expect(chitra.all.some((m) => m.type === 'reset')).toBe(false);
  });

  it('someone the host took out may play elsewhere at the table, but not come back that way', async () => {
    const asha = await open();
    const ben = await join(asha.code);
    const [host, two] = [await inRoom(asha.room), await inRoom(ben.room)];
    host.send(act('rm', { type: 'remove', seat: 's2' }));
    await two.closed;
    expect((await to(ben.phone, 'new')).room).toMatchObject({ host: true });
    expect((await to(ben.phone, asha.room.code)).status).toBe(410);
  });

  it('a room of another table can’t be joined', async () => {
    const asha = await open();
    const far = await open(A2.token, 'Far');
    expect((await to(asha.phone, far.room.code)).status).toBe(409);
  });

  it('a stay begun before tables had several rooms goes on', async () => {
    const asha = await open();
    await runInDurableObject(floor(), async (_f, s) => {
      const t = (await s.storage.get<{ session: Record<string, unknown> & { phones: { room?: string }[] } }>(`t:${A1.id}`))!;
      delete t.session.rooms;
      delete t.session.night;
      for (const p of t.session.phones) delete p.room;
      await s.storage.put(`t:${A1.id}`, t);
    });
    await evictDurableObject(floor());
    expect((await join(asha.code)).room.code).toBe(asha.room.code);
    expect((await to(asha.phone)).room).toEqual(asha.room);
  });
});

describe('what is kept', () => {
  it('games, play time, friends from elsewhere, and no names', async () => {
    const asha = await open();
    const seats = [await join(asha.code, 'Ben'), await join(asha.code, 'Chitra')];
    const host = await inRoom(asha.room);
    const ben = await inRoom(seats[0]!.room);
    host.send(act('auto', { type: 'setAutoJoin', on: true }));
    const friend = await connect(asha.room.code);
    friend.send({ type: 'hello', roomCode: asha.room.code, name: 'Far away', lastSeq: 0 });
    await friend.next('welcome');
    await play(host, asha.room);
    const page = await staffSocket();
    await page.until((m) => tableIn(m).session?.game === 'most-likely-to' && tableIn(m).session!.remote === 1);
    await later(10 * 60_000); // ten minutes of play
    host.close();
    ben.close(); // only the friend is left: the table isn't playing any more
    await page.until((m) => tableIn(m).session!.phones.every((p) => !p.connected));
    await later(7 * 60_000);
    const back = await inRoom(asha.room);
    back.send(act('stop', { type: 'end' }));
    await page.until((m) => tableIn(m).session!.game === null);
    // Then one phone passed round, for five minutes.
    const phone = await phoneSocket(asha.phone);
    phone.send({ type: 'solo', game: 'charades' }); // right behind the hello, as phones do
    await page.until((m) => tableIn(m).session!.game === 'charades');
    await later(5 * 60_000);
    phone.send({ type: 'solo', game: null });
    await page.until((m) => tableIn(m).session!.game === null);
    await staff('clear');
    const [s] = await rows((r) => !!r[0]?.ended_at);
    expect(s).toMatchObject({ end_reason: 'cleared', end_estimated: false, phones: 3, peak_group: 3, remote_players: 1 });
    expect(s!.play_seconds).toBeGreaterThanOrEqual(900);
    expect(s!.play_seconds).toBeLessThan(910);
    const games = await sql`SELECT game_id, players, cardinality(at_table) AS here, finished, ended_at IS NOT NULL AS ended, play_id FROM session_games WHERE session_id = ${s!.id}::uuid ORDER BY started_at`;
    expect(games).toMatchObject([
      { game_id: 'most-likely-to', players: 4, here: 3, finished: true, ended: true },
      { game_id: 'charades', here: 1, finished: false, ended: true, play_id: null },
    ]);
    expect(await sql`SELECT cafe_id FROM game_plays WHERE id = ${games[0]!.play_id}`).toMatchObject([{ cafe_id: CAFE_A }]);
    const kept = JSON.stringify([s, await sql`SELECT * FROM session_phones WHERE session_id = ${s!.id}::uuid`, games]);
    expect(kept).not.toMatch(/Asha|Ben|Chitra|Far away|203\.0|198\.51|12\.97/);
  });

  it('ends by itself 45 minutes after the last phone went, at that time, marked as estimated', async () => {
    const asha = await open();
    const phone = await phoneSocket(asha.phone);
    await phone.until((m) => m.type === 'table');
    await later(IDLE_MS + 60_000); // someone is still here
    expect((await look(A1.token)).state).toBe('open');
    const page = await staffSocket();
    phone.close();
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === false);
    await later(IDLE_MS - 60_000);
    expect((await look(A1.token)).state).toBe('open');
    await later(2 * 60_000);
    expect((await look(A1.token)).state).toBe('free');
    const [s] = await rows((r) => !!r[0]?.ended_at);
    expect(s).toMatchObject({ end_reason: 'idle', end_estimated: true });
    expect(Math.abs(Date.now() - s!.ended_at!.getTime() - (IDLE_MS + 60_000))).toBeLessThan(20_000);
    expect(await env.ROOM.get(env.ROOM.idFromName(asha.room.code)).tableOf()).toBeNull();
  });

  it('a table staff opened that nobody joined waits 4 hours', async () => {
    await staff('seat');
    await later(UNJOINED_MS - 60_000);
    expect((await look(A1.token)).state).toBe('open');
    await later(2 * 60_000);
    expect((await look(A1.token)).state).toBe('free');
  });

  it('a room that lost its last report can’t keep a table open for ever', async () => {
    const asha = await open();
    const c = await inRoom(asha.room);
    const page = await staffSocket();
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === true);
    await runInDurableObject(env.ROOM.get(env.ROOM.idFromName(asha.room.code)), (r) => void (r.tellFloor = () => {}));
    c.close();
    await vi.waitFor(async () => expect((await env.ROOM.get(env.ROOM.idFromName(asha.room.code)).reportTo((await rows((r) => r.length === 1))[0]!.id))!.phones).toEqual([]));
    await later(IDLE_MS + 1000);
    await page.until((m) => tableIn(m).session?.phones[0]?.connected === false);
    await later(IDLE_MS + 1000);
    expect((await look(A1.token)).state).toBe('free');
  });

  it('with the database away, tables open and end; the rows are sent in order once it is back, also after a restart', async () => {
    await look(A1.token); // the Floor knows its tables
    await dbAway(true);
    const asha = await open();
    expect((await join(asha.code)).status).toBe(200);
    expect((await staff('clear')).state).toBe('free');
    const next = await open(A1.token, 'New');
    expect(next.status).toBe(200);
    const waiting = () => runInDurableObject(floor(), async (_f, s) => (await s.storage.list({ prefix: 'q:' })).size);
    expect(await waiting()).toBeGreaterThan(5);
    expect(await sql`SELECT 1 FROM table_sessions WHERE cafe_id = ${CAFE_A}::uuid`).toHaveLength(0);
    await sent();
    await evictDurableObject(floor()); // wakes with the real database
    await runDurableObjectAlarm(floor());
    expect((await rows((r) => r.length === 2)).map((r) => [r.end_reason, r.phones])).toEqual([['cleared', 2], [null, 1]]);
    await vi.waitFor(async () => expect(await waiting()).toBe(0));
  });

  it('a row the database refuses doesn’t hold up the others', async () => {
    await staff('seat', {}, A2.id);
    await rows((r) => r.length === 1, A2.id);
    await dbAway(true);
    await staff('party', { size: 3 }, A2.id);
    await sql`DELETE FROM cafe_tables WHERE id = ${A2.id}::uuid`;
    await open();
    await dbAway(false);
    await runDurableObjectAlarm(floor());
    await rows((r) => r.length === 1);
  });

  it('details older than 12 months are deleted; sessions stay', async () => {
    const asha = await open();
    await staff('clear');
    const [s] = await rows((r) => !!r[0]?.ended_at);
    await sql`UPDATE session_phones SET joined_at = now() - interval '13 months' WHERE session_id = ${s!.id}::uuid`;
    await cleanUp(sql);
    expect(await sql`SELECT 1 FROM session_phones WHERE session_id = ${s!.id}::uuid`).toHaveLength(0);
    expect(await rows((r) => r.length === 1)).toHaveLength(1);
    expect(asha.status).toBe(200);
  });
});

describe('the cafe’s settings', () => {
  const changed = () => runInDurableObject(floor(), (f: Floor) => f.tablesChanged());

  it('new names and Wi-Fi reach open pages; a pause hides the Wi-Fi and stops new tables, and is undone', async () => {
    const asha = await open();
    const [phone, page] = [await phoneSocket(asha.phone), await staffSocket()];
    await sql`UPDATE cafe_tables SET label = 'Window' WHERE id = ${A1.id}::uuid`;
    await sql`UPDATE cafes SET wifi_password = 'new-password' WHERE id = ${CAFE_A}::uuid`;
    await changed();
    expect(await phone.until((m) => m.type === 'table' && m.label === 'Window')).toMatchObject({ wifi: { password: 'new-password' } });
    await page.until((m) => tableIn(m).label === 'Window');
    await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_A}::uuid`;
    await changed();
    await phone.until((m) => m.type === 'table' && m.wifi === null);
    expect(await runInDurableObject(floor(), (f: Floor) => f.open(A2.id, 'x', 'wifi'))).toMatchObject({ status: 404 });
    expect((await staff('seat', {}, A2.id, ADMIN_ID)).status).toBe(409);
    expect((await staff('seat', {}, A2.id)).status).toBe(403);
    await sql`UPDATE cafes SET status = 'active' WHERE id = ${CAFE_A}::uuid`;
    await changed();
    await phone.until((m) => m.type === 'table' && m.wifi !== null);
    expect((await open(A2.token)).status).toBe(200);
  });

  it('a table archived in the instant a phone opened it: that stay ends, and the rest goes on', async () => {
    const asha = await open();
    await sql`UPDATE cafe_tables SET archived_at = now() WHERE id = ${A2.id}::uuid`;
    const lost = await runInDurableObject(floor(), (f: Floor) => f.open(A2.id, 'x', 'wifi')); // the Floor still has the old list
    expect(lost).toHaveProperty('phone');
    const [phone, page] = [await phoneSocket((lost as TableSeat).phone), await staffSocket()];
    await phone.until((m) => m.type === 'table');
    await changed();
    expect(await phone.until((m) => m.type === 'over')).toEqual({ type: 'over', why: 'cleared' });
    await page.until((m) => m.tables.length === 1);
    expect((await rows((r) => !!r[0]?.ended_at, A2.id))[0]!.end_reason).toBe('cleared');
    expect(await runInDurableObject(floor(), (f: Floor) => f.openTables())).toEqual([A1.id]);
    expect((await look(A1.token, asha.phone)).state).toBe('yours');
  });
});

describe('sockets nobody spoke for', () => {
  it('one that talks nonsense is closed', async () => {
    expect(await (await socket('/ws', { type: 'hello', phone: 'too-short' })).closed).toBe(4001);
  });
  it('one that never says hello goes when the next connects', async () => {
    const quiet = (await SELF.fetch(`${BASE}/tables/api/ws?cafe=${CAFE_A}`, { headers: { Upgrade: 'websocket' } })).webSocket!;
    quiet.accept();
    const closed = new Promise<number>((r) => quiet.addEventListener('close', (e) => r(e.code)));
    await runInDurableObject(floor(), (_f, s) => s.getWebSockets().forEach((ws) => ws.serializeAttachment({ kind: 'guest', since: Date.now() - 21_000 })));
    const seat = await open();
    const p = await phoneSocket(seat.phone);
    expect(await closed).toBe(4001);
    await p.until((m) => m.type === 'table');
  });
});
