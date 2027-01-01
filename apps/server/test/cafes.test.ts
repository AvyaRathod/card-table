import { AGREEMENT, type CafePeople, type CafePublic, type CafeSettings, type CafeTable, type SignedAgreement, type Theme } from '@cardtable/schema';
import { SELF, createExecutionContext, env, runInDurableObject } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { Floor } from '../src/floor';
import type { Room } from '../src/room';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, FRIEND_ID, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A, TABLES, asAdmin, createRoom, testDb, twoCafes } from './helpers';

const IDS = {
  networkA: '00000000-0000-4000-8000-0000000e0001',
  inviteA: '00000000-0000-4000-8000-0000000e0002',
  logoA: '00000000-0000-4000-8000-0000000e0003',
  promoA: '00000000-0000-4000-8000-0000000e0004',
  linkA: '00000000-0000-4000-8000-0000000e0005',
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const THEME: Theme = {
  v: 1, page: '#ffffff', card: '#ffffff', text: '#111111', button: '#1a4d2e', accent: '#c08a1e', table: '#1a4d2e', tableText: '#ffffff',
  cardBack: '#f5e6c8', cardBackDetail: '#1a4d2e', cardBackPattern: 'logo', font: 'poppins', corners: 'soft', gameColours: 'own', poweredBy: true,
};

async function query<T>(work: (sql: Awaited<ReturnType<typeof testDb>>) => Promise<T>): Promise<T> {
  const sql = await testDb();
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}
let itemA = 0;
/** Cafe A also has a pack, a network, a link, an invite and two pictures. */
beforeEach(async () => {
  vi.restoreAllMocks();
  await twoCafes();
  itemA = await query(async (sql) => {
    await sql`INSERT INTO content_packs (id, game_id, name, position, updated_by, cafe_id) VALUES ('house-a', 'truth-or-dare', 'House', 99, 'test', ${CAFE_A}::uuid)`;
    await sql`INSERT INTO cafe_networks (id, cafe_id, hash, label, added_by) VALUES (${IDS.networkA}::uuid, ${CAFE_A}::uuid, 'some-hash', 'Bar', 'test')`;
    await sql`INSERT INTO cafe_links (id, cafe_id, label, code) VALUES (${IDS.linkA}::uuid, ${CAFE_A}::uuid, 'Window', 'windowaa')`;
    await sql`INSERT INTO cafe_invites (id, cafe_id, role, token_hash, expires_at, created_by) VALUES (${IDS.inviteA}::uuid, ${CAFE_A}::uuid, 'staff', 'some-hash', now() + interval '1 day', 'test')`;
    for (const [id, kind] of [[IDS.logoA, 'logo'], [IDS.promoA, 'promo']] as const)
      await sql`INSERT INTO cafe_images (id, cafe_id, kind, mime, bytes) VALUES (${id}::uuid, ${CAFE_A}::uuid, ${kind}, 'image/png', ${PNG})`;
    const [item] = await sql<{ id: number }[]>`INSERT INTO content_items (pack_id, kind, text, position, updated_by) VALUES ('house-a', 'prompt', 'house truth', 0, 'test') RETURNING id`;
    return item!.id;
  });
});

const call = async (who: string | null, method: string, path: string, body?: unknown, ip = '203.0.113.7') =>
  SELF.fetch(`${BASE}${path}`, {
    method,
    headers: { 'CF-Connecting-IP': ip, ...(who ? await asAdmin(who) : {}) },
    body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
  });
const partner = (who: string | null, method: string, path: string, body?: unknown, cafe = CAFE_A, ip?: string) => call(who, method, `/partner/api/${cafe}${path}`, body, ip);
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const pause = (id: string) => query((sql) => sql`UPDATE cafes SET status = 'paused' WHERE id = ${id}::uuid`);

/** Every member route with something it accepts; `staff`: staff may use it. */
const routes = (): [method: string, path: string, body?: unknown, staff?: 'staff'][] => [
  ['GET', '', undefined, 'staff'],
  ['PATCH', '', { welcome: 'Hi' }],
  ['GET', '/games'],
  ['PUT', '/games', { hidden: [], featured: [] }],
  ['GET', '/packs'],
  ['POST', '/packs', { game: 'truth-or-dare', name: 'Late night' }],
  ['PATCH', '/packs/house-a', { name: 'Home' }],
  ['GET', '/packs/house-a/items'],
  ['POST', '/packs/house-a/items', { kind: 'prompt', texts: ['another truth'] }],
  ['PATCH', `/items/${itemA}`, { text: 'new truth' }],
  ['DELETE', `/items/${itemA}`],
  ['DELETE', '/packs/house-a'],
  ['GET', '/tables', undefined, 'staff'],
  ['POST', '/tables', { labels: ['Patio'] }],
  ['PATCH', `/tables/${TABLES.A1.id}`, { seats: 4 }],
  ['POST', `/tables/${TABLES.A1.id}/new-qr`],
  ['DELETE', `/tables/${TABLES.A1.id}`],
  ['GET', '/links'],
  ['POST', '/links', { label: 'Menu' }],
  ['PATCH', `/links/${IDS.linkA}`, { label: 'Door' }],
  ['DELETE', `/links/${IDS.linkA}`],
  ['GET', '/networks', undefined, 'staff'],
  ['POST', '/networks', { label: 'Upstairs' }, 'staff'],
  ['DELETE', `/networks/${IDS.networkA}`],
  ['POST', '/images?kind=logo', PNG],
  ['GET', '/agreement'],
  ['GET', '/people'],
  ['POST', '/invites', { role: 'staff' }],
  ['DELETE', `/invites/${IDS.inviteA}`],
  ['DELETE', `/people/${STAFF_A}`],
];

describe('who may use each member route', () => {
  const statuses = async (who: string | null) => {
    const out: Record<string, number> = {};
    for (const [method, path, body] of routes()) out[`${method} ${path}`] = (await partner(who, method, path, body)).status;
    return out;
  };
  const all = (status: (r: ReturnType<typeof routes>[number]) => number) => Object.fromEntries(routes().map((r) => [`${r[0]} ${r[1]}`, status(r)]));

  it('signed out: 401; a stranger and another cafe’s admin: 404', async () => {
    expect(await statuses(null)).toEqual(all(() => 401));
    expect(await statuses(PLAYER_ID)).toEqual(all(() => 404));
    expect(await statuses(OWNER_B)).toEqual(all(() => 404));
  });
  it('a character Postgres can’t hold is dropped, not a crash', async () => {
    const res = await partner(OWNER_A, 'PATCH', '', { welcome: 'a\0b' });
    expect([res.status, ((await res.json()) as { welcome: string }).welcome]).toEqual([200, 'ab']);
  });
  it('staff: only staff work', async () => expect(await statuses(STAFF_A)).toEqual(all((r) => (r[3] ? 200 : 403))));
  it('the cafe’s admin: everything', async () => expect(await statuses(OWNER_A)).toEqual(all(() => 200)));
  it('the super admin: everything, paused or not', async () => {
    await pause(CAFE_A);
    expect(await statuses(ADMIN_ID)).toEqual(all(() => 200));
  });
  it('a paused cafe: its people can only read', async () => {
    await pause(CAFE_A);
    expect(await statuses(OWNER_A)).toEqual(all((r) => (r[0] === 'GET' ? 200 : 403)));
    expect(await statuses(STAFF_A)).toEqual(all((r) => (r[0] === 'GET' && r[3] ? 200 : 403)));
  });
  it('an admin can’t reach another cafe’s rows through their own cafe', async () => {
    for (const [method, path, body] of routes().filter(([, p]) => /^\/\w+\/./.test(p))) expect([method, path, (await partner(OWNER_B, method, path, body, CAFE_B)).status]).toEqual([method, path, 404]);
    expect((await partner(OWNER_B, 'PATCH', '', { logoId: IDS.logoA }, CAFE_B)).status).toBe(400);
    const kept = await query((sql) => sql`SELECT label, token, archived_at FROM cafe_tables WHERE id = ${TABLES.A1.id}::uuid`);
    expect(kept[0]).toEqual({ label: 'Table 1', token: TABLES.A1.token, archived_at: null });
  });
});

describe('the super admin’s cafes', () => {
  const NEW = { name: 'Tea Room', slug: 'tearoom', timezone: 'Asia/Kolkata', currency: 'INR' };
  it('only for the super admin', async () => {
    for (const [method, path, body] of [['GET', '', undefined], ['POST', '', NEW], ['PATCH', `/${CAFE_A}`, { status: 'paused' }]] as const) {
      expect((await call(null, method, `/admin/api/cafes${path}`, body)).status).toBe(401);
      for (const who of [PLAYER_ID, STAFF_A, OWNER_A]) expect((await call(who, method, `/admin/api/cafes${path}`, body)).status).toBe(403);
    }
  });
  it('lists, adds and pauses', async () => {
    const { cafes } = await json<{ cafes: unknown[] }>(call(ADMIN_ID, 'GET', '/admin/api/cafes'));
    expect(cafes).toContainEqual({ id: CAFE_A, slug: 'hop-house', name: 'Hop House', status: 'active', tables: 2, admins: 1, createdAt: expect.stringMatching(/^\d{4}-.*Z$/), agreedAt: null });
    const made = await json<{ id: string }>(call(ADMIN_ID, 'POST', '/admin/api/cafes', NEW));
    expect(made).toMatchObject({ slug: 'tearoom', agreedAt: null, status: 'active', tables: 0, admins: 0 });
    expect((await call(ADMIN_ID, 'POST', '/admin/api/cafes', NEW)).status).toBe(409);
    await query((sql) => sql`DELETE FROM cafes WHERE id = ${made.id}::uuid`);
    expect((await call(ADMIN_ID, 'POST', '/admin/api/cafes', { ...NEW, slug: 'Tea Room' })).status).toBe(400);
    for (const slug of ['staff', 'rooms', '-tea', 'tea-']) expect((await call(ADMIN_ID, 'POST', '/admin/api/cafes', { ...NEW, slug })).status).toBe(400);
    expect(await json(call(ADMIN_ID, 'PATCH', `/admin/api/cafes/${CAFE_A}`, { status: 'paused' }))).toMatchObject({ id: CAFE_A, status: 'paused' });
    expect((await call(ADMIN_ID, 'PATCH', `/admin/api/cafes/${CAFE_A}`, { status: 'gone' })).status).toBe(400);
    expect((await call(ADMIN_ID, 'PATCH', '/admin/api/cafes/nope', { status: 'paused' })).status).toBe(404);
  });
});

describe('settings', () => {
  it('admins see and change them; staff don’t get the Wi-Fi, place or contact', async () => {
    const edit = { name: 'Hop Home', theme: THEME, logoId: IDS.logoA, contact: 'a@b.c', radiusM: 200, wifi: { name: 'Guest;1', password: '' }, showBillAmount: false, website: 'https://hop.example' };
    expect(await json(partner(OWNER_A, 'PATCH', '', edit))).toMatchObject({ ...edit, slug: 'hop-house', role: 'admin', currency: 'INR', place: { lat: 12.9716, lng: 77.5946 } });
    const staff = await json<CafeSettings>(partner(STAFF_A, 'GET', ''));
    expect(staff).toMatchObject({ name: 'Hop Home', theme: THEME, role: 'staff', contact: '', place: null, wifi: null });
    expect(await json(partner(OWNER_A, 'PATCH', '', { theme: null, logoId: null, place: null, wifi: null }))).toMatchObject({ name: 'Hop Home', theme: null, logoId: null, place: null, wifi: null, radiusM: 200 });
  });
  it('refuses a look that can’t be read, a picture that isn’t a logo, and fields that aren’t the cafe’s to change', async () => {
    const res = await partner(OWNER_A, 'PATCH', '', { theme: { ...THEME, text: '#eeeeee' } });
    expect([res.status, await res.json()]).toEqual([400, { error: 'The text is hard to read on the page or on the panels.' }]);
    for (const bad of [{ theme: { ...THEME, page: 'red;}' } }, { logoId: IDS.promoA }, { slug: 'mine' }, { status: 'active' }, { name: '' }, { website: 'javascript:alert(1)' }, { wifi: { name: 'x', password: 'short' } }, null])
      expect((await partner(OWNER_A, 'PATCH', '', bad)).status).toBe(400);
  });
});

describe('what anyone may know', () => {
  it('/<slug> opens the cafe’s page, also in the older form; an unknown address stays not found', async () => {
    const to = async (path: string) => {
      const r = await SELF.fetch(`${BASE}${path}`, { redirect: 'manual' });
      return [r.status, r.headers.get('Location')];
    };
    for (const path of ['/hop-house', '/Hop-House/', '/c/hop-house']) expect(await to(path)).toEqual([302, `${BASE}/c#hop-house`]);
    for (const path of ['/no-such-cafe', '/rooms', '/wp-admin', '/hop-house/x']) expect((await to(path))[0]).toBe(404);
  });
  it('with cafe addresses on, /<slug> opens SLUG.domain, and a cafe’s own pages may open sockets', async () => {
    const live = { ...env, ALLOWED_ORIGIN: 'https://banter.games.test', CAFE_DOMAIN: 'games.test' };
    const get = (url: string, headers: HeadersInit = {}) => worker.fetch(new Request(url, { headers, redirect: 'manual' }), live, createExecutionContext());
    expect((await get('https://banter.games.test/hop-house')).headers.get('Location')).toBe('https://hop-house.games.test/c#hop-house');
    const socket = async (from: string) => (await get(`https://hop-house.games.test/tables/api/ws?cafe=nope`, { Upgrade: 'websocket', Origin: from })).status;
    expect([await socket('https://hop-house.games.test'), await socket('https://evil.test')]).toEqual([404, 403]);
  });
  it('a cafe’s look by slug or id, and nothing else; gone while paused', async () => {
    await partner(OWNER_A, 'PUT', '/games', { hidden: ['golf'], featured: ['trivia', 'scat'] });
    const look = { id: CAFE_A, slug: 'hop-house', name: 'Hop House', logo: null, theme: null, welcome: '', games: { hidden: ['golf'], featured: ['trivia', 'scat'] } } satisfies CafePublic;
    expect(await json(call(null, 'GET', '/cafes/api/by-slug/hop-house'))).toEqual(look);
    expect(await json(call(null, 'GET', `/cafes/api/by-id/${CAFE_A}`))).toEqual(look);
    await pause(CAFE_A);
    for (const path of ['by-slug/hop-house', `by-id/${CAFE_A}`, 'by-slug/no-such', 'by-id/nope', `by-id/${'-'.repeat(36)}`]) expect((await call(null, 'GET', `/cafes/api/${path}`)).status).toBe(404);
  });
  it('whose look a room wears', async () => {
    const { code } = await createRoom();
    const of = async (c: string) => (await json<{ cafe: CafePublic | null }>(call(null, 'GET', `/cafes/api/of-room/${c}`))).cafe;
    expect([await of(code), await of('ZZZZZZ'), await of('nope')]).toEqual([null, null, null]);
    await runInDurableObject(env.ROOM.get(env.ROOM.idFromName(code)), (r: Room) => void (r.meta!.table = { cafeId: CAFE_A, tableId: TABLES.A1.id, sessionId: crypto.randomUUID() }));
    expect(await of(code)).toMatchObject({ id: CAFE_A, name: 'Hop House' });
    await pause(CAFE_A);
    expect(await of(code)).toBeNull();
  });
});

describe('games', () => {
  it('a hidden game isn’t featured; unknown games are refused and the old list stays', async () => {
    expect(await json(partner(OWNER_A, 'PUT', '/games', { hidden: ['golf', 'golf'], featured: ['trivia', 'golf', 'trivia', 'scat'] }))).toEqual({ hidden: ['golf'], featured: ['trivia', 'scat'] });
    expect((await partner(OWNER_A, 'PUT', '/games', { hidden: ['no-such-game'], featured: [] })).status).toBe(400);
    expect(await json(partner(OWNER_A, 'GET', '/games'))).toEqual({ hidden: ['golf'], featured: ['trivia', 'scat'] });
  });
  it('two lists saved at once: one of them wins whole', async () => {
    const lists = [{ hidden: ['golf'], featured: ['scat'] }, { hidden: ['scat'], featured: ['golf'] }];
    const done = await Promise.all(lists.map((l) => partner(OWNER_A, 'PUT', '/games', l)));
    expect(done.map((r) => r.status)).toEqual([200, 200]);
    expect(lists).toContainEqual(await json(partner(OWNER_A, 'GET', '/games')));
  });
});

describe('packs', () => {
  const packIds = async (cafe?: string) => (await json<{ packs: { id: string }[] }>(call(null, 'GET', `/content${cafe ? `?cafe=${cafe}` : ''}`))).packs.map((p) => p.id);
  it('a cafe’s packs are only in its own content, and not while it is paused', async () => {
    expect(await packIds()).not.toContain('house-a');
    expect(await packIds(CAFE_B)).not.toContain('house-a');
    expect(await packIds(CAFE_A)).toEqual(expect.arrayContaining(['house-a', 'tod-couples']));
    expect(await packIds('-'.repeat(36))).toEqual(await packIds());
    await pause(CAFE_A);
    expect(await packIds(CAFE_A)).toEqual(await packIds());
  });
  it('shared packs and cafes’ packs can’t be reached from each other’s side', async () => {
    const [shared] = await query((sql) => sql<{ id: number }[]>`SELECT id FROM content_items WHERE pack_id = 'tod-couples' LIMIT 1`);
    const reach = (go: (method: string, path: string, body?: unknown) => Promise<Response>, pack: string, item: number) =>
      Promise.all([
        go('PATCH', `/packs/${pack}`, { name: 'x' }), go('DELETE', `/packs/${pack}`), go('GET', `/packs/${pack}/items`),
        go('POST', `/packs/${pack}/items`, { kind: 'prompt', texts: ['x'] }), go('PATCH', `/items/${item}`, { text: 'x' }), go('DELETE', `/items/${item}`),
      ]).then((all) => all.map((r) => r.status));
    expect(await reach((m, p, b) => partner(OWNER_A, m, p, b), 'tod-couples', shared!.id)).toEqual([400, 404, 200, 404, 404, 404]); // reading is fine
    expect(await reach((m, p, b) => call(ADMIN_ID, m, `/admin/api${p}`, b), 'house-a', itemA)).toEqual(Array(6).fill(404));
    const ids = async (r: Promise<Response>) => (await json<{ packs: { id: string }[] }>(r)).packs.map((p) => p.id);
    expect(await ids(call(ADMIN_ID, 'GET', '/admin/api/packs'))).not.toContain('house-a');
    expect(await ids(partner(OWNER_A, 'GET', '/packs'))).toEqual(expect.arrayContaining(['house-a', 'tod-couples', 'imposter-mixed']));
    expect(await ids(partner(OWNER_B, 'GET', '/packs', undefined, CAFE_B))).not.toContain('house-a');
    // Banter's own answer cards, and packs Banter switched off, aren't a cafe's to show.
    await call(ADMIN_ID, 'PATCH', '/admin/api/packs/nhie-spicy', { enabled: false });
    const a = await ids(partner(OWNER_A, 'GET', '/packs'));
    expect(a).not.toContain('fill-blank-shared');
    expect(a).not.toContain('nhie-spicy');
    expect((await partner(OWNER_A, 'PATCH', '/packs/nhie-spicy', { enabled: true })).status).toBe(404);
    await call(ADMIN_ID, 'PATCH', '/admin/api/packs/nhie-spicy', { enabled: true });
  });
  it('a cafe hides a shared pack from its own guests only; the last pack of a game stays', async () => {
    const set = (id: string, enabled: unknown) => partner(OWNER_A, 'PATCH', `/packs/${id}`, { enabled });
    expect(await json(set('tod-couples', false))).toMatchObject({ id: 'tod-couples', enabled: false, own: false });
    expect(await packIds(CAFE_A)).not.toContain('tod-couples');
    expect(await packIds(CAFE_B)).toContain('tod-couples');
    expect(await packIds()).toContain('tod-couples');
    // The cafe's own pack is too small to play, so it doesn't count as another one.
    const last = await set('tod-singles', false);
    expect([last.status, ((await last.json()) as { error: string }).error]).toEqual([409, expect.stringMatching(/last pack/)]);
    expect((await set('tod-singles', 'no')).status).toBe(400);
    expect((await partner(STAFF_A, 'PATCH', '/packs/tod-couples', { enabled: true })).status).toBe(403);
    await set('tod-couples', true);
    expect(await packIds(CAFE_A)).toContain('tod-couples');
  });
  it('a copy of a shared pack is the cafe’s own, with everything that is switched on in it', async () => {
    const { packs } = await json<{ packs: { id: string; on: number }[] }>(partner(OWNER_A, 'GET', '/packs'));
    const copy = await json<{ id: string }>(partner(OWNER_A, 'POST', '/packs', { game: 'imposter', name: 'Our words', copy: 'imposter-food' }));
    expect(copy).toMatchObject({ own: true, builtin: false, items: packs.find((p) => p.id === 'imposter-food')!.on });
    expect(await packIds(CAFE_A)).toContain(copy.id);
    expect(await packIds()).not.toContain(copy.id);
    // Not into another game, and not another cafe's.
    expect((await partner(OWNER_A, 'POST', '/packs', { game: 'trivia', name: 'x', copy: 'imposter-food' })).status).toBe(404);
    expect((await partner(OWNER_B, 'POST', '/packs', { game: 'imposter', name: 'x', copy: copy.id }, CAFE_B)).status).toBe(404);
  });
});

describe('tables', () => {
  const list = async (who: string) => (await json<{ tables: CafeTable[] }>(partner(who, 'GET', '/tables'))).tables;
  it('adds, renames, gives a new QR; staff never get the QR’s token', async () => {
    const told = vi.spyOn(Floor.prototype, 'tablesChanged');
    const { tables } = await json<{ tables: CafeTable[] }>(partner(OWNER_A, 'POST', '/tables', { labels: ['Patio', 'Bar 1'] }));
    expect(tables.map((t) => [t.label, t.position])).toEqual([['Table 1', 1], ['Table 2', 2], ['Patio', 3], ['Bar 1', 4]]);
    expect(tables[2]!.token).toMatch(/^[\w-]{22}$/);
    expect((await list(STAFF_A)).map((t) => t.token)).toEqual([null, null, null, null]);
    for (const labels of [['New', 'patio'], ['Same', 'same']]) expect((await partner(OWNER_A, 'POST', '/tables', { labels })).status).toBe(409);
    expect(await list(OWNER_A)).toHaveLength(4); // all or none
    expect((await partner(OWNER_A, 'PATCH', `/tables/${TABLES.A1.id}`, { label: 'PATIO' })).status).toBe(409);
    expect((await partner(OWNER_A, 'PATCH', `/tables/${TABLES.A1.id}`, { token: 'x' })).status).toBe(400);
    expect(await json(partner(OWNER_A, 'PATCH', `/tables/${TABLES.A1.id}`, { label: 'Window', seats: 6 }))).toEqual({ id: TABLES.A1.id, label: 'Window', seats: 6, position: 1, token: TABLES.A1.token });
    const fresh = await json<CafeTable>(partner(OWNER_A, 'POST', `/tables/${TABLES.A1.id}/new-qr`));
    expect(fresh.token).toMatch(/^[\w-]{22}$/);
    expect(fresh.token).not.toBe(TABLES.A1.token);
    expect(told).toHaveBeenCalledTimes(3);
  });
  it('a table in use can’t be taken away; one that is free can, and its name is free again', async () => {
    const open = vi.spyOn(Floor.prototype, 'openTables').mockResolvedValue([TABLES.A1.id]);
    const told = vi.spyOn(Floor.prototype, 'tablesChanged');
    const res = await partner(OWNER_A, 'DELETE', `/tables/${TABLES.A1.id}`);
    expect([res.status, await res.json()]).toEqual([409, { error: expect.stringMatching(/people are at this table/) }]);
    expect(told).not.toHaveBeenCalled();
    open.mockResolvedValue([]);
    expect(await json(partner(OWNER_A, 'DELETE', `/tables/${TABLES.A1.id}`))).toEqual({ ok: true });
    expect(told).toHaveBeenCalledTimes(1);
    expect((await list(OWNER_A)).map((t) => t.id)).toEqual([TABLES.A2.id]);
    for (const [m, p, b] of [['DELETE', '', undefined], ['POST', '/new-qr', undefined], ['PATCH', '', { seats: 2 }]] as const) expect((await partner(OWNER_A, m, `/tables/${TABLES.A1.id}${p}`, b)).status).toBe(404);
    expect((await partner(OWNER_A, 'POST', '/tables', { labels: ['Table 1'] })).status).toBe(200);
  });
});

describe('networks', () => {
  type Nets = { networks: { id: string; label: string }[]; here: boolean };
  it('saves the phone’s network as a hash, at most five, even when saved at once', async () => {
    expect((await json<Nets>(partner(STAFF_A, 'GET', '/networks'))).here).toBe(false);
    expect(await json<Nets>(partner(STAFF_A, 'POST', '/networks', { label: ' Guest ' }))).toMatchObject({ here: true, networks: [{ label: 'Bar' }, { label: 'Guest' }] });
    // Bar and Guest are there: of four more, three fit.
    const more = await Promise.all([1, 2, 3, 4].map((n) => partner(OWNER_A, 'POST', '/networks', { label: `N${n}` }, CAFE_A, `198.51.100.${n}`)));
    expect(more.map((r) => r.status).sort()).toEqual([200, 200, 200, 409]);
    const again = await json<Nets>(partner(OWNER_A, 'POST', '/networks', { label: 'Guest 2' })); // already saved: only renamed
    expect([again.networks.length, again.networks.some((n) => n.label === 'Guest 2')]).toEqual([5, true]);
    expect(JSON.stringify(again)).not.toMatch(/hash|203\.0/);
    const rows = await query((sql) => sql`SELECT * FROM cafe_networks WHERE cafe_id = ${CAFE_A}::uuid`);
    expect(JSON.stringify(rows)).not.toMatch(/203\.0|198\.51/);
    expect((await json<Nets>(partner(OWNER_A, 'DELETE', `/networks/${IDS.networkA}`))).networks).toHaveLength(4);
    expect((await partner(OWNER_A, 'POST', '/networks', { label: '' })).status).toBe(400);
  });
});

describe('pictures', () => {
  it('kept and served with the type its bytes show', async () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9, 0x57, 0x45, 0x42, 0x50, 7]);
    const { id } = await json<{ id: string }>(partner(OWNER_A, 'POST', '/images?kind=promo', webp));
    const res = await call(null, 'GET', `/cafes/api/images/${id}`);
    expect([res.status, res.headers.get('Content-Type'), res.headers.get('X-Content-Type-Options'), res.headers.get('Cache-Control')]).toEqual([200, 'image/webp', 'nosniff', 'public, max-age=31536000, immutable']);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(webp);
    expect((await call(null, 'GET', `/cafes/api/images/${CAFE_A}`)).status).toBe(404);
  });
  it('refuses anything else', async () => {
    const text = (s: string) => new TextEncoder().encode(s);
    for (const bad of [text('<svg xmlns="http://www.w3.org/2000/svg"/>'), text('<html>'), text('GIF89a'), new Uint8Array()]) expect((await partner(OWNER_A, 'POST', '/images?kind=logo', bad)).status).toBe(400);
    expect((await partner(OWNER_A, 'POST', '/images?kind=other', PNG)).status).toBe(400);
    const big = new Uint8Array(300_001);
    big.set(PNG);
    expect((await partner(OWNER_A, 'POST', '/images?kind=logo', big)).status).toBe(413);
    expect((await partner(OWNER_A, 'POST', '/images?kind=logo', big.slice(0, 300_000))).status).toBe(200);
  });
});

describe('people and invites', () => {
  const invite = async (role: string, by = OWNER_A) => (await json<{ token: string; expiresAt: string }>(partner(by, 'POST', '/invites', { role }))).token;
  const SIGN = { version: AGREEMENT.version, name: ' Asha Rao ' };
  const accept = (who: string | null, token: string, agree: object | undefined = SIGN) => call(who, 'POST', '/cafes/api/invites/accept', { token, agree });
  const look = (token: string) => json<{ state: string }>(call(null, 'POST', '/cafes/api/invites/look', { token }));

  it('an invite lets one person in, once', async () => {
    const token = await invite('staff');
    expect(await look(token)).toEqual({ cafe: 'Hop House', role: 'staff', state: 'open', agree: false });
    expect(JSON.stringify(await query((sql) => sql`SELECT * FROM cafe_invites`))).not.toContain(token);
    expect((await accept(null, token)).status).toBe(401);
    const both = await Promise.all([accept(PLAYER_ID, token), accept(FRIEND_ID, token)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await both.find((r) => r.ok)!.json()).toEqual({ id: CAFE_A, name: 'Hop House', role: 'staff' });
    expect(await look(token)).toMatchObject({ state: 'used' });
    const { members } = await json<CafePeople>(partner(OWNER_A, 'GET', '/people'));
    expect(members).toHaveLength(3);
    expect(members[0]).toEqual({ userId: OWNER_A, account: '+919000000004', role: 'admin', you: true });
  });
  it('a cafe’s first admin signs the agreement to get in; the words are kept as they were, and nobody after them is asked', async () => {
    const [first, second] = [await invite('admin'), await invite('admin')];
    expect(await look(first)).toMatchObject({ role: 'admin', agree: true });
    for (const bad of [null, { ...SIGN, name: ' ' }, { version: SIGN.version }]) expect((await accept(PLAYER_ID, first, bad as object)).status).toBe(400);
    expect((await accept(PLAYER_ID, first, { ...SIGN, version: 'old' })).status).toBe(409);
    expect(await look(first)).toMatchObject({ state: 'open' }); // refused: not used up
    expect(await json(partner(OWNER_A, 'GET', '/agreement'))).toEqual({ signed: null });
    expect((await accept(PLAYER_ID, first)).status).toBe(200);
    const { signed } = await json<{ signed: SignedAgreement }>(partner(PLAYER_ID, 'GET', '/agreement'));
    expect(signed).toEqual({ cafe: 'Hop House', agreement: AGREEMENT, name: 'Asha Rao', account: expect.stringMatching(/^\+91\d{10}$/), signedAt: expect.stringMatching(/Z$/) });
    expect(await look(second)).toMatchObject({ agree: false });
    expect((await call(FRIEND_ID, 'POST', '/cafes/api/invites/accept', { token: second })).status).toBe(200);
    const { cafes } = await json<{ cafes: { id: string; agreedAt: string }[] }>(call(ADMIN_ID, 'GET', '/admin/api/cafes'));
    expect(cafes.find((c) => c.id === CAFE_A)!.agreedAt).toBe(signed.signedAt);
  });
  it('late, cancelled, made up, or to a paused cafe: refused', async () => {
    const [late, cancelled, paused] = [await invite('staff'), await invite('staff'), await invite('staff')];
    await query((sql) => sql`UPDATE cafe_invites SET expires_at = now() - interval '1 second' WHERE id = (SELECT id FROM cafe_invites WHERE token_hash <> 'some-hash' ORDER BY created_at LIMIT 1)`);
    expect(await look(late)).toMatchObject({ state: 'expired' });
    expect((await accept(PLAYER_ID, late)).status).toBe(410);
    const { invites } = await json<CafePeople>(partner(OWNER_A, 'GET', '/people'));
    expect(invites).toHaveLength(3); // the one from the start too, not the late one
    await partner(OWNER_A, 'DELETE', `/invites/${invites[1]!.id}`);
    expect((await accept(PLAYER_ID, cancelled)).status).toBe(404);
    for (const token of ['nope', '', 7]) expect((await call(PLAYER_ID, 'POST', '/cafes/api/invites/accept', { token })).status).toBe(404);
    expect((await partner(OWNER_A, 'POST', '/invites', { role: 'owner' })).status).toBe(400);
    await pause(CAFE_A);
    expect((await accept(PLAYER_ID, paused)).status).toBe(403);
    expect(await look(paused)).toMatchObject({ state: 'open' });
  });
  it('never lowers a role; raises staff; leaves a super admin’s own role alone', async () => {
    expect(await json(accept(OWNER_A, await invite('staff')))).toMatchObject({ role: 'admin' });
    expect(await json(accept(STAFF_A, await invite('admin')))).toMatchObject({ role: 'admin' });
    await accept(ADMIN_ID, await invite('staff'));
    expect(await json(call(ADMIN_ID, 'GET', '/me'))).toMatchObject({ role: 'admin', cafes: [{ id: CAFE_A, role: 'staff' }] });
  });
  it('a removed person is out at once, and so are the invites they made', async () => {
    const told = vi.spyOn(Floor.prototype, 'dropMember');
    await accept(STAFF_A, await invite('admin'));
    const kept = await invite('admin', STAFF_A);
    expect((await json<CafePeople>(partner(OWNER_A, 'DELETE', `/people/${STAFF_A}`))).members.map((m) => m.userId)).toEqual([OWNER_A]);
    expect(told).toHaveBeenCalledWith(STAFF_A);
    expect((await partner(STAFF_A, 'GET', '')).status).toBe(404);
    expect((await accept(STAFF_A, kept)).status).toBe(404);
    expect((await partner(OWNER_A, 'DELETE', `/people/${OWNER_B}`)).status).toBe(404);
  });
  it('the last admin stays, also when two are removed at once', async () => {
    expect((await partner(OWNER_A, 'DELETE', `/people/${OWNER_A}`)).status).toBe(409);
    expect((await partner(ADMIN_ID, 'DELETE', `/people/${OWNER_A}`)).status).toBe(409);
    await accept(STAFF_A, await invite('admin'));
    const both = await Promise.all([OWNER_A, STAFF_A].map((id) => partner(ADMIN_ID, 'DELETE', `/people/${id}`)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});
