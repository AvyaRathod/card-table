import { type CafeLink, LINKS_MAX, type Numbers, PLAIN_QR, type TableLook, type TableSeat } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import type { Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Floor } from '../src/floor';
import { cleanUp } from '../src/tables';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, STAFF_A, TABLES, asAdmin, testDb, twoCafes } from './helpers';

const { A1, A2, B1 } = TABLES;
const HERE = { by: 'location', lat: 12.9716, lng: 77.5946, accuracy: 20 };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(() => sql.end());
const floor = env.FLOOR.get(env.FLOOR.idFromName(CAFE_A));
beforeEach(async () => {
  // An empty floor with its rows sent, before the cafes are made afresh.
  await runInDurableObject(floor, async (f: Floor) => void (await Promise.all((await f.openTables()).map((id) => f.staff(id, { do: 'clear' })))));
  await vi.waitFor(() => runInDurableObject(floor, (f: Floor) => expect((f as unknown as { flushing: boolean }).flushing).toBe(false)), 5000);
  await runInDurableObject(floor, (_f, s) => s.storage.deleteAll());
  await evictDurableObject(floor, { webSockets: 'close' });
  await twoCafes();
});

const post = async <T = object>(path: string, body: unknown, agent = IPHONE) => {
  const res = await SELF.fetch(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'User-Agent': agent } });
  return { status: res.status, ...((await res.json()) as T) };
};
const look = (token: string, scan?: string, phone?: string, agent?: string) => post<TableLook>('/tables/api/look', { token, ...(scan && { scan }), ...(phone && { phone }) }, agent);
const opened = (link: string, scan: string, agent?: string) => post('/cafes/api/scans', { link, scan }, agent);
const partner = async (who: string, method: string, path: string, body?: unknown, cafe = CAFE_A) => {
  const res = await SELF.fetch(`${BASE}/partner/api/${cafe}${path}`, { method, headers: await asAdmin(who), body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const newLink = async (label: string, who = OWNER_A, cafe = CAFE_A) => (await partner(who, 'POST', '/links', { label }, cafe)).body as CafeLink;
const id = () => crypto.randomUUID();
type Scan = { id: string; table_id: string | null; link_id: string | null; joined: boolean };
/** The scans counted once `last`, always asked for after everything else, is among them: counting goes on after the answer. */
const countedTo = (last: string) =>
  vi.waitFor(async () => {
    const rows = await sql<Scan[]>`SELECT id, table_id, link_id, joined FROM qr_scans ORDER BY at`;
    expect(rows.map((r) => r.id)).toContain(last);
    return rows;
  }, 5000);

describe('a table’s scans', () => {
  it('count once an id, only with one, and not for an unknown table', async () => {
    const [one, last] = [id(), id()];
    expect(await look(A1.token, one)).toMatchObject({ status: 200, state: 'free' });
    await countedTo(one);
    expect((await look(A1.token, one)).status).toBe(200);
    expect((await look(A1.token)).status).toBe(200);
    expect((await look('no-such-table-00000000', id())).status).toBe(404);
    expect((await look(A1.token, 'not-an-id')).status).toBe(400);
    await look(A2.token, last);
    expect(await countedTo(last)).toEqual([{ id: one, table_id: A1.id, link_id: null, joined: false }, { id: last, table_id: A2.id, link_id: null, joined: false }]);
  });

  it('a phone that opens or joins marks its own scan; one already sitting there isn’t counted again', async () => {
    const [asha, ben, wrong, last] = [id(), id(), id(), id()];
    await look(A1.token, asha);
    await countedTo(asha);
    const seat = await post<TableSeat>('/tables/api/open', { token: A1.token, name: 'Asha', proof: HERE, scan: asha });
    expect(seat.status).toBe(200);
    expect((await look(A1.token, id(), seat.phone)).state).toBe('yours');
    for (const scan of [ben, wrong]) await look(A1.token, scan);
    await countedTo(wrong);
    await countedTo(ben);
    expect((await post('/tables/api/join', { token: A1.token, name: 'Cy', code: seat.code === '0000' ? '0001' : '0000', scan: wrong })).status).toBe(403);
    expect((await post('/tables/api/join', { token: A1.token, name: 'Ben', code: seat.code, scan: ben })).status).toBe(200);
    await look(A2.token, last);
    // A seat at one table doesn't mark a scan of another.
    await countedTo(last);
    expect((await post('/tables/api/join', { token: A1.token, name: 'Dev', code: seat.code, scan: last })).status).toBe(200);
    await vi.waitFor(async () => expect((await countedTo(last)).filter((r) => r.joined).map((r) => r.id).sort()).toEqual([asha, ben].sort()), 5000);
    expect((await countedTo(last)).map((r) => r.id).sort()).toEqual([asha, ben, wrong, last].sort());
  });

  it('crawlers and link previewers aren’t counted; people in Instagram’s browser and on a Cubot phone are', async () => {
    for (const bot of ['WhatsApp/2.24.1 A', 'facebookexternalhit/1.1', 'Slackbot-LinkExpanding 1.0', 'Twitterbot/1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0'])
      expect((await look(A1.token, id(), undefined, bot)).status).toBe(200);
    const [insta, cubot] = [id(), id()];
    await look(A1.token, insta, undefined, `${IPHONE} Instagram 390.0.0.20.80 (iPhone16,1; iOS 19_0; en_IN)`);
    await look(A1.token, cubot, undefined, 'Mozilla/5.0 (Linux; Android 14; CUBOT X70) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36');
    await countedTo(insta);
    expect(await countedTo(cubot)).toHaveLength(2);
  });

  it('counting stops at 300 an hour for one table, and the table still works', async () => {
    await sql`INSERT INTO qr_scans (id, cafe_id, table_id, at) SELECT gen_random_uuid(), ${CAFE_A}::uuid, ${A1.id}::uuid, now() - CASE WHEN n > 299 THEN interval '2 hours' ELSE interval '5 minutes' END FROM generate_series(1, 310) n`;
    const [fits, over, other] = [id(), id(), id()];
    await look(A1.token, fits);
    await countedTo(fits);
    expect((await look(A1.token, over)).status).toBe(200);
    await look(A2.token, other);
    expect((await countedTo(other)).map((r) => r.id)).not.toContain(over);
  });
});

describe('links', () => {
  it('added, renamed and removed by the cafe’s admin; one name each, and not too many', async () => {
    const window = await newLink(' Window ');
    expect(window).toEqual({ id: expect.any(String), label: 'Window', code: expect.stringMatching(/^[a-z0-9]{8}$/), createdAt: expect.stringMatching(/^\d{4}-.*Z$/) });
    const menu = await newLink('Menu');
    expect((await partner(OWNER_A, 'POST', '/links', { label: 'WINDOW' })).status).toBe(409);
    expect((await partner(OWNER_A, 'PATCH', `/links/${menu.id}`, { label: 'window' })).status).toBe(409);
    for (const bad of [{}, { label: ' ' }, { label: 'x'.repeat(41) }, { label: 'a', code: 'aaaaaaaa' }]) expect((await partner(OWNER_A, 'POST', '/links', bad)).status).toBe(400);
    expect(await partner(OWNER_A, 'PATCH', `/links/${menu.id}`, { label: 'The menu' })).toEqual({ status: 200, body: { ...menu, label: 'The menu' } });
    expect(await partner(OWNER_A, 'DELETE', `/links/${window.id}`)).toEqual({ status: 200, body: { ok: true } });
    expect((await partner(OWNER_A, 'DELETE', `/links/${window.id}`)).status).toBe(404);
    expect((await partner(OWNER_A, 'PATCH', `/links/${window.id}`, { label: 'Back' })).status).toBe(404);
    expect((await partner(OWNER_A, 'GET', '/links')).body).toEqual({ links: [{ ...menu, label: 'The menu' }] });
    await newLink('Window'); // the name is free again
    await sql`INSERT INTO cafe_links (cafe_id, label, code) SELECT ${CAFE_A}::uuid, 'n' || n, 'many' || lpad(n::text, 4, '0') FROM generate_series(3, ${LINKS_MAX}::int) n`;
    expect((await partner(OWNER_A, 'POST', '/links', { label: 'One more' })).status).toBe(409);
    expect((await partner(OWNER_B, 'POST', '/links', { label: 'Window' }, CAFE_B)).status).toBe(200);
  });

  it('/q/CODE leads to the cafe’s page, also after the link is removed; an unknown one to the front page', async () => {
    const to = async (path: string) => {
      const r = await SELF.fetch(`${BASE}${path}`, { redirect: 'manual' });
      return [r.status, r.headers.get('Location'), r.headers.get('Cache-Control')];
    };
    const { id: linkId, code } = await newLink('Window');
    const page = [302, `${BASE}/c?via=${code}#hop-house`, 'no-store'];
    expect(await to(`/q/${code}`)).toEqual(page);
    await partner(OWNER_A, 'DELETE', `/links/${linkId}`);
    expect(await to(`/q/${code}`)).toEqual(page);
    for (const path of ['/q/zzzzzzzz', '/q/x', '/q/']) expect(await to(path)).toEqual([302, `${BASE}/`, 'no-store']);
  });

  it('openings count once an id, for live links of active cafes; the phone always hears ok', async () => {
    const [live, gone, paused] = [await newLink('Window'), await newLink('Old'), await newLink('Door', OWNER_B, CAFE_B)];
    await partner(OWNER_A, 'DELETE', `/links/${gone.id}`);
    await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_B}::uuid`;
    const [one, last] = [id(), id()];
    const ok = { status: 200, ok: true };
    expect(await opened(live.code, one)).toEqual(ok);
    await countedTo(one);
    for (const [code, scan] of [[live.code, one], [gone.code, id()], [paused.code, id()], ['zzzzzzzz', id()]] as const) expect(await opened(code, scan)).toEqual(ok);
    expect(await opened(live.code, id(), 'facebookexternalhit/1.1')).toEqual(ok);
    for (const bad of [null, {}, { link: 'x', scan: id() }, { link: live.code, scan: 'x' }, { link: live.code, scan: id(), cafe: CAFE_B }]) expect((await post('/cafes/api/scans', bad)).status).toBe(400);
    await opened(live.code, last);
    expect(await countedTo(last)).toEqual([one, last].map((scan) => ({ id: scan, table_id: null, link_id: live.id, joined: false })));
  });

  it('counting stops at 300 an hour for one link', async () => {
    const [full, other] = [await newLink('Window'), await newLink('Menu')];
    await sql`INSERT INTO qr_scans (id, cafe_id, link_id) SELECT gen_random_uuid(), ${CAFE_A}::uuid, ${full.id}::uuid FROM generate_series(1, 300)`;
    const [over, last] = [id(), id()];
    expect((await opened(full.code, over)).status).toBe(200);
    await opened(other.code, last);
    expect((await countedTo(last)).map((r) => r.id)).not.toContain(over);
  });
});

it('the look of the codes: kept, shown to staff too, put back to plain; a colour no camera can read is refused', async () => {
  const qrStyle = { color: '#1a4d2e', dots: 'rounded', corners: 'circle', logo: true };
  expect(await partner(OWNER_A, 'PATCH', '', { qrStyle })).toMatchObject({ status: 200, body: { qrStyle } });
  expect((await partner(STAFF_A, 'GET', '')).body).toMatchObject({ qrStyle });
  for (const bad of [{ ...PLAIN_QR, color: '#ffd700' }, { ...PLAIN_QR, color: 'black' }, { ...PLAIN_QR, dots: 'star' }, { color: '#000000' }]) expect((await partner(OWNER_A, 'PATCH', '', { qrStyle: bad })).status).toBe(400);
  await partner(OWNER_A, 'PATCH', '', { welcome: 'Hi' });
  expect((await partner(OWNER_A, 'GET', '')).body).toMatchObject({ qrStyle });
  expect((await partner(OWNER_A, 'PATCH', '', { qrStyle: null })).body).toMatchObject({ qrStyle: null });
});

describe('the numbers', () => {
  const scansOf = async (from: string, to: string) => ((await partner(OWNER_A, 'GET', `/numbers?from=${from}&to=${to}`)).body as Numbers).scans;

  it('by the cafe’s own clock, with the quiet hours, days, tables and links in it', async () => {
    const [window, menu, gone, never] = [await newLink('Window'), await newLink('Menu'), await newLink('Gone'), await newLink('Never')];
    for (const l of [gone, never]) await partner(OWNER_A, 'DELETE', `/links/${l.id}`);
    // The clock on Hop House's wall (India, +05:30): half past midnight there is still the day before in UTC.
    const at = (wall: string) => new Date(`2026-03-${wall.replace(' ', 'T')}:00+05:30`);
    const scan = (wall: string, where: { table?: string; link?: string; joined?: boolean; cafe?: string }) => ({ id: id(), cafe_id: where.cafe ?? CAFE_A, table_id: where.table ?? null, link_id: where.link ?? null, joined: !!where.joined, at: at(wall) });
    await sql`INSERT INTO qr_scans ${sql([
      scan('01 23:59', { table: A1.id }), // the day before
      scan('02 00:00', { table: A1.id }),
      scan('02 00:30', { table: A1.id, joined: true }),
      scan('02 19:10', { link: window.id }),
      scan('04 19:50', { table: A1.id, joined: true }),
      scan('04 23:59', { link: gone.id }),
      scan('05 00:00', { link: window.id }), // the day after
      scan('04 12:00', { table: B1.id, cafe: CAFE_B }),
    ])}`;
    const byHour = Array<number>(24).fill(0);
    [byHour[0], byHour[19], byHour[23]] = [2, 2, 1];
    const scans = {
      tables: { scans: 3, joined: 2 },
      links: 2,
      byTable: [{ id: A1.id, label: 'Table 1', scans: 3, joined: 2 }, { id: A2.id, label: 'Table 2', scans: 0, joined: 0 }],
      byLink: [{ id: window.id, label: 'Window', scans: 1 }, { id: gone.id, label: 'Gone', scans: 1 }, { id: menu.id, label: 'Menu', scans: 0 }],
      byHour,
      byDay: [{ day: '2026-03-02', scans: 3 }, { day: '2026-03-03', scans: 0 }, { day: '2026-03-04', scans: 2 }],
    };
    expect(await scansOf('2026-03-02', '2026-03-04')).toEqual(scans);

    const all = (await (await SELF.fetch(`${BASE}/admin/api/cafes/numbers?from=2026-03-02&to=2026-03-04`, { headers: await asAdmin(ADMIN_ID) })).json()) as { cafes: (Numbers & { id: string })[] };
    expect(all.cafes.find((c) => c.id === CAFE_A)!.scans).toEqual(scans);
    expect(all.cafes.find((c) => c.id === CAFE_B)!.scans).toMatchObject({ tables: { scans: 1, joined: 0 }, links: 0, byLink: [] });
  });

  it('only days that have begun there', async () => {
    const day = (ms: number) => new Date(Date.now() + 330 * 60_000 + ms * 86_400_000).toISOString().slice(0, 10);
    expect((await scansOf(day(-1), day(3))).byDay).toEqual([{ day: day(-1), scans: 0 }, { day: day(0), scans: 0 }]);
    expect((await scansOf(day(1), day(3))).byDay).toEqual([]);
  });

  it('scans older than 12 months are deleted', async () => {
    const [old, recent] = [id(), id()];
    await sql`INSERT INTO qr_scans (id, cafe_id, table_id, at) VALUES (${old}::uuid, ${CAFE_A}::uuid, ${A1.id}::uuid, now() - interval '13 months'), (${recent}::uuid, ${CAFE_A}::uuid, ${A1.id}::uuid, now() - interval '11 months')`;
    await cleanUp(sql);
    expect((await sql<Scan[]>`SELECT id FROM qr_scans`).map((r) => r.id)).toEqual([recent]);
  });
});
