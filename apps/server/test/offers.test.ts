import type { GuestMsg, Offer, OfferEdit, OfferView, RedeemView, StaffTable, TableSeat } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import postgres, { type Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Floor } from '../src/floor';
import { type LiveOffer, type OfferSession, type TableOffer, GAP_MS, dueOffer, give, nextOffer } from '../src/table-offers';
import { cleanUp } from '../src/tables';
import { BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, STAFF_A, TABLES, act, asAdmin, connect, testDb, twoCafes } from './helpers';

const MIN = 60_000;
const edit = (o: Partial<OfferEdit> = {}): OfferEdit => ({
  headline: 'Free fries', text: 'With any pitcher', terms: 'One a table', imageId: null, trigger: { on: 'open' }, minGroup: null, maxGroup: null, from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], hours: null, perSession: 1, totalCap: null, ...o,
});

describe('when an offer is due', () => {
  const live = (o: Partial<LiveOffer> = {}): LiveOffer => ({ ...edit(), id: 'a', redeemed: 0, ...o });
  const at = (iso: string) => Date.parse(iso);
  const NOW = at('2026-12-30T12:00:00Z'); // a Wednesday
  const table = (s: Partial<OfferSession> = {}): OfferSession => ({ phones: 4, playMs: 0, playing: false, finished: 0, offers: [], ...s });
  const given = (o: Partial<TableOffer> = {}): TableOffer => ({ ...give([], live(), NOW)[0]!, ...o });
  const due = (o: LiveOffer | LiveOffer[], s = table(), now = NOW, tz = 'UTC') => dueOffer([o].flat(), s, now, tz)?.id ?? null;
  const next = (o: LiveOffer | LiveOffer[], s = table(), now = NOW, tz = 'UTC') => nextOffer([o].flat(), s, now, tz);

  it('after exactly 30 minutes of play, and says when that will be', () => {
    const o = live({ trigger: { on: 'minutes', minutes: 30 } });
    expect(due(o, table({ playMs: 30 * MIN - 1, playing: true }))).toBeNull();
    expect(due(o, table({ playMs: 30 * MIN, playing: true }))).toBe('a');
    expect(next(o, table({ playMs: 20 * MIN, playing: true }))).toBe(NOW + 10 * MIN);
    expect(next(o, table({ playMs: 20 * MIN }))).toBeNull(); // the clock stands still
  });

  it('after so many finished games', () => {
    const o = live({ trigger: { on: 'games', games: 2 } });
    expect([1, 2, 3].map((finished) => due(o, table({ finished })))).toEqual([null, 'a', 'a']);
  });

  it('for the group as it is now: one that shrank gets nothing, an empty table neither', () => {
    const o = live({ minGroup: 4, maxGroup: 6 });
    expect([3, 4, 6, 7].map((phones) => due(o, table({ phones })))).toEqual([null, 'a', 'a', null]);
    expect(due(live(), table({ phones: 0 }))).toBeNull();
  });

  it('in the cafe’s own hours, days and dates, over midnight too', () => {
    const evening = live({ hours: { start: 17 * 60, end: 20 * 60 } });
    const kolkata = (iso: string) => due(evening, table(), at(iso), 'Asia/Kolkata');
    expect([kolkata('2026-12-30T11:29:59Z'), kolkata('2026-12-30T11:30:00Z'), kolkata('2026-12-30T14:29:00Z'), kolkata('2026-12-30T14:30:00Z')]).toEqual([null, 'a', 'a', null]);
    expect(next(evening, table(), at('2026-12-30T11:00:20Z'), 'Asia/Kolkata')).toBe(at('2026-12-30T11:30:00Z'));
    // Friday 22:00 to 02:00 is still Friday's at 1 on Saturday morning, and not Thursday's at 1 on Friday.
    const night = live({ hours: { start: 22 * 60, end: 2 * 60 }, days: [5], until: '2027-01-01' });
    expect([due(night, table(), at('2027-01-01T01:00:00Z')), due(night, table(), at('2027-01-01T22:00:00Z')), due(night, table(), at('2027-01-02T01:59:00Z')), due(night, table(), at('2027-01-02T02:00:00Z')), due(night, table(), at('2027-01-02T22:00:00Z'))]).toEqual([null, 'a', 'a', null, null]);
    expect(next(night, table(), at('2027-01-01T01:00:00Z'))).toBe(at('2027-01-01T22:00:00Z'));
    const dated = live({ from: '2026-12-31', until: '2026-12-31' });
    expect([due(dated), due(dated, table(), at('2026-12-31T23:59:00Z')), due(dated, table(), at('2027-01-01T00:00:00Z'))]).toEqual([null, 'a', null]);
    expect(next(dated)).toBe(at('2026-12-31T00:00:00Z'));
    expect(next(live({ days: [6] }))).toBeNull(); // not within a day; asked again before then
  });

  it('when the clocks change', () => {
    // Berlin, 28 March 2027: 02:00 becomes 03:00. 04:00 comes an hour sooner, and 02:30 never does.
    const from = at('2027-03-27T23:00:00Z'); // midnight there
    expect(next(live({ hours: { start: 4 * 60, end: 5 * 60 } }), table(), from, 'Europe/Berlin')).toBe(at('2027-03-28T02:00:00Z'));
    expect(next(live({ hours: { start: 2 * 60 + 30, end: 5 * 60 } }), table(), from, 'Europe/Berlin')).toBe(at('2027-03-28T01:00:00Z'));
    // 31 October 2027: 03:00 becomes 02:00, so 04:00 comes an hour later.
    expect(next(live({ hours: { start: 4 * 60, end: 5 * 60 } }), table(), at('2027-10-30T22:00:00Z'), 'Europe/Berlin')).toBe(at('2027-10-31T03:00:00Z'));
  });

  it('two at once: the first in the cafe’s order, the other half an hour later', () => {
    const both = [live({ id: 'b' }), live()];
    expect(due(both)).toBe('b');
    const s = table({ offers: give([], both[0]!, NOW) });
    expect([due(both, s, NOW + GAP_MS - 1), due(both, s, NOW + GAP_MS)]).toEqual([null, 'a']);
    expect(next(both, s, NOW)).toBe(NOW + GAP_MS);
  });

  it('never past its limit, never again at a table that has not used it, and again after it did', () => {
    expect([due(live({ totalCap: 5, redeemed: 4 })), due(live({ totalCap: 5, redeemed: 5 }))]).toEqual(['a', null]);
    const twice = live({ perSession: 2, trigger: { on: 'minutes', minutes: 30 } });
    const later = NOW + 3 * GAP_MS;
    expect(due(twice, table({ playMs: 90 * MIN, offers: [given({ closedBy: ['p'] })] }), later)).toBeNull();
    const used = given({ redeemed: true, used: 1 });
    expect([59, 60].map((m) => due(twice, table({ playMs: m * MIN, offers: [used] }), later))).toEqual([null, 'a']);
    expect(due({ ...twice, perSession: 1 }, table({ playMs: 90 * MIN, offers: [used] }), later)).toBeNull();
  });
});

const { A1, A2, B1 } = TABLES;
let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(() => sql.end());
const floor = (cafe = CAFE_A) => env.FLOOR.get(env.FLOOR.idFromName(cafe));
const sent = (cafe = CAFE_A) => vi.waitFor(() => runInDurableObject(floor(cafe), (f: Floor) => expect(f as unknown as object).toMatchObject({ flushing: false, waiting: false })), 5000);
beforeEach(async () => {
  for (const cafe of [CAFE_A, CAFE_B]) {
    await runInDurableObject(floor(cafe), async (f) => void (await Promise.all((await f.openTables()).map((id) => f.staff(id, { do: 'clear' })))));
    await sent(cafe);
    await runInDurableObject(floor(cafe), (_f, s) => s.storage.deleteAll());
    await evictDurableObject(floor(cafe), { webSockets: 'close' });
  }
  await twoCafes();
});

type Answer<T> = { status: number; error?: string } & T;
const call = async <T>(method: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Answer<T>> => {
  const res = await SELF.fetch(`${BASE}${path}`, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return { status: res.status, ...((await res.json()) as T) };
};
const partner = async <T = Offer>(method: string, path: string, body?: unknown, who = OWNER_A, cafe = CAFE_A) => call<T>(method, `/partner/api/${cafe}${path}`, body, await asAdmin(who));
const open = (token = A1.token) => call<TableSeat>('POST', '/tables/api/open', { token, name: 'Asha', proof: token === B1.token ? { by: 'location', lat: 52.52, lng: 13.405, accuracy: 20 } : { by: 'location', lat: 12.9716, lng: 77.5946, accuracy: 20 } });
const join = (code: string) => call<TableSeat>('POST', '/tables/api/join', { token: A1.token, name: 'Ben', code });
const say = (seat: TableSeat, id: string, what: string) => call<{ ok?: true }>('POST', `/tables/api/offers/${id}/${what}`, { cafeId: seat.cafeId, phone: seat.phone });
const look = (code: string, who = STAFF_A, cafe = CAFE_A) => partner<RedeemView>('POST', '/redeem/look', { code }, who, cafe);
const redeem = (code: string, who = STAFF_A, cafe = CAFE_A) => partner<RedeemView>('POST', '/redeem', { code }, who, cafe);
async function on(o: Partial<OfferEdit> = {}, who = OWNER_A, cafe = CAFE_A) {
  const made = await partner('POST', '/offers', edit(o), who, cafe);
  expect(made).toMatchObject({ status: 200, state: 'draft' });
  expect(await partner('POST', `/offers/${made.id}/state`, { state: 'on', allowed: true }, who, cafe)).toMatchObject({ status: 200, state: 'on' });
  return made.id;
}
/** A phone's live link: `offers()` waits for a list that passes. */
async function phone(seat: TableSeat) {
  const res = await SELF.fetch(`${BASE}/tables/api/ws?cafe=${seat.cafeId}`, { headers: { Upgrade: 'websocket' } });
  const ws = res.webSocket!;
  ws.accept();
  const got: Extract<GuestMsg, { type: 'table' }>[] = [];
  ws.addEventListener('message', (e) => void got.push(JSON.parse(e.data as string)));
  ws.send(JSON.stringify({ type: 'hello', phone: seat.phone }));
  return { send: (m: object) => ws.send(JSON.stringify(m)), offers: (ok: (o: OfferView[]) => boolean) => vi.waitFor(() => (expect(got.length > 0 && ok(got.at(-1)!.offers)).toBe(true), got.at(-1)!.offers), 5000) };
}
/** As if `ms` had gone by for this table; then the alarm rings. */
async function later(ms: number, table = A1.id) {
  await runInDurableObject(floor(), async (f, s) => {
    const back = (v: unknown): unknown => (typeof v === 'number' && v > 1e12 ? v - ms : Array.isArray(v) ? v.map(back) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)])) : v);
    const { tables } = f as unknown as { tables: Map<string, unknown> };
    tables.set(table, back(tables.get(table)));
    await s.storage.setAlarm(Date.now() + MIN);
  });
  await runDurableObjectAlarm(floor());
}
const events = async (id: string) => (await sql<{ kind: string }[]>`SELECT kind FROM promotion_events WHERE promotion_id = ${id}::uuid ORDER BY id`).map((e) => e.kind);

describe('the cafe’s list', () => {
  it('makes, changes, orders, switches on, pauses and deletes offers', async () => {
    const a = await partner('POST', '/offers', edit({ hours: { start: 1020, end: 60 }, days: [5, 1], from: '2027-01-01', trigger: { on: 'minutes', minutes: 30 }, minGroup: 4 }));
    expect(a).toMatchObject({ status: 200, state: 'draft', hours: { start: 1020, end: 60 }, days: [1, 5], from: '2027-01-01', until: null, trigger: { on: 'minutes', minutes: 30 }, minGroup: 4, results: { shown: 0, closed: 0, claimed: 0, redeemed: 0 } });
    const b = await partner('POST', '/offers', edit({ headline: 'Two for one' }));
    expect(await partner('PATCH', `/offers/${a.id}`, { headline: 'Free nachos', trigger: { on: 'open' } })).toMatchObject({ status: 200, headline: 'Free nachos', trigger: { on: 'open' }, minGroup: 4 });
    const list = async () => (await partner<{ offers: Offer[] }>('GET', '/offers')).offers.map((o) => o.headline);
    expect(await list()).toEqual(['Free nachos', 'Two for one']);
    expect((await partner<{ offers: Offer[] }>('PUT', '/offers/order', { ids: [b.id, a.id] })).offers.map((o) => o.id)).toEqual([b.id, a.id]);
    expect(await partner('POST', `/offers/${a.id}/state`, { state: 'on' })).toMatchObject({ status: 400 }); // the box isn't ticked
    expect((await partner('POST', `/offers/${a.id}/state`, { state: 'paused' })).state).toBe('draft');
    expect((await partner('POST', `/offers/${a.id}/state`, { state: 'on', allowed: true })).state).toBe('on');
    expect(await sql`SELECT confirmed_by, confirmed_at IS NOT NULL AS at FROM promotions WHERE id = ${a.id}::uuid`).toMatchObject([{ confirmed_by: 'owner-a@example.com', at: true }]);
    expect((await partner('POST', `/offers/${a.id}/state`, { state: 'paused' })).state).toBe('paused');
    expect(await partner('DELETE', `/offers/${a.id}`)).toMatchObject({ status: 200, ok: true });
    expect(await list()).toEqual(['Two for one']);
  });

  it('refuses what makes no sense, and pictures of another cafe', async () => {
    const no = async (o: Partial<OfferEdit>) => expect((await partner('POST', '/offers', edit(o))).status).toBe(400);
    await no({ headline: ' ' });
    await no({ minGroup: 5, maxGroup: 2 });
    await no({ from: '2027-02-01', until: '2027-01-01' });
    await no({ from: '2027-02-31' });
    await no({ hours: { start: 600, end: 600 } });
    const [img] = await sql<{ id: string }[]>`INSERT INTO cafe_images (cafe_id, kind, mime, bytes) VALUES (${CAFE_B}::uuid, 'promo', 'image/png', '\\x00') RETURNING id`;
    await no({ imageId: img!.id });
    // An old one that no offer uses is cleaned up; one in use stays.
    const [mine] = await sql<{ id: string }[]>`INSERT INTO cafe_images (cafe_id, kind, mime, bytes) VALUES (${CAFE_A}::uuid, 'promo', 'image/png', '\\x00') RETURNING id`;
    expect((await partner('POST', '/offers', edit({ imageId: mine!.id }))).imageId).toBe(mine!.id);
    await sql`UPDATE cafe_images SET created_at = now() - interval '2 days'`;
    await cleanUp(sql);
    expect((await sql`SELECT id FROM cafe_images`).map((r) => r.id)).toEqual([mine!.id]);
  });

  it('is for this cafe’s admin only', async () => {
    const id = await on();
    for (const [method, path, body] of [['GET', '/offers'], ['POST', '/offers', edit()], ['PATCH', `/offers/${id}`, { headline: 'x' }], ['DELETE', `/offers/${id}`], ['POST', `/offers/${id}/state`, { state: 'paused' }], ['PUT', '/offers/order', { ids: [id] }]] as const) {
      expect((await partner(method, path, body, STAFF_A)).status).toBe(403);
      expect((await partner(method, path, body, OWNER_B)).status).toBe(404);
    }
    // Another cafe's id under one's own.
    expect((await partner('PATCH', `/offers/${id}`, { headline: 'x' }, OWNER_B, CAFE_B)).status).toBe(404);
    expect((await partner('DELETE', `/offers/${id}`, undefined, OWNER_B, CAFE_B)).status).toBe(404);
    expect((await partner('POST', `/offers/${id}/state`, { state: 'paused' }, OWNER_B, CAFE_B)).status).toBe(404);
    expect((await partner<{ offers: Offer[] }>('GET', '/offers')).offers).toMatchObject([{ id, headline: 'Free fries', state: 'on' }]);
  });
});

describe('at the table', () => {
  it('comes due by itself after the minutes played, one phone’s cross closes only its own, and is counted once', async () => {
    const id = await on({ trigger: { on: 'minutes', minutes: 30 } });
    const seat = await open();
    const ben = await join(seat.code);
    const [a, b] = [await phone(seat), await phone(ben)];
    a.send({ type: 'solo', game: 'charades' });
    await vi.waitFor(async () => expect(await runInDurableObject(floor(), (f) => (f as unknown as { tables: Map<string, { session: { playingSince?: number } }> }).tables.get(A1.id)!.session.playingSince)).toBeTruthy());
    await sent();
    await runDurableObjectAlarm(floor()); // the one that made sure the rows were sent
    const rings = await runInDurableObject(floor(), (_, s) => s.storage.getAlarm());
    expect(Math.abs(rings! - Date.now() - 30 * MIN)).toBeLessThan(5000);
    await later(29 * MIN);
    await a.offers((o) => o.length === 0);
    await later(MIN);
    expect(await a.offers((o) => o.length === 1)).toMatchObject([{ id, headline: 'Free fries', terms: 'One a table', image: null, closed: false, claim: null, redeemed: false }]);
    await say(seat, id, 'shown');
    await say(ben, id, 'shown');
    await say(seat, id, 'closed');
    await a.offers((o) => o[0]!.closed);
    await b.offers((o) => !o[0]!.closed);
    await say(ben, id, 'closed');
    await b.offers((o) => o[0]!.closed);
    await sent();
    expect(await events(id)).toEqual(['shown', 'closed']);
    expect((await say({ ...seat, phone: 'nobody-0123456789abcde'.slice(0, 22) }, id, 'claim')).status).toBe(404);
  });

  it('counts games finished in the room', async () => {
    const id = await on({ trigger: { on: 'games', games: 1 } });
    const seat = await open();
    const a = await phone(seat);
    const host = await connect(seat.room.code);
    host.send({ type: 'hello', roomCode: seat.room.code, seatToken: seat.room.seatToken, lastSeq: 0 });
    await host.next('welcome');
    for (let i = 0; i < 2; i++) {
      const ben = await join(seat.code);
      const c = await connect(ben.room.code);
      c.send({ type: 'hello', roomCode: ben.room.code, seatToken: ben.room.seatToken, lastSeq: 0 });
      await c.next('welcome');
    }
    await call('POST', `/rooms/${seat.room.code}/next`, { gmToken: seat.room.seatToken, game: 'most-likely-to' });
    host.send(act('go', { type: 'start' }));
    await host.until('started');
    await a.offers((o) => o.length === 0);
    host.send(act('end', { type: 'end' }));
    await a.offers((o) => o[0]?.id === id);
  });

  it('two phones claiming at once get one code, which staff see before they use it, once', async () => {
    const id = await on();
    const seat = await open();
    const ben = await join(seat.code);
    const [a, b] = [await phone(seat), await phone(ben)];
    expect((await Promise.all([say(seat, id, 'claim'), say(ben, id, 'claim')])).map((r) => r.status)).toEqual([200, 200]);
    const code = (await a.offers((o) => !!o[0]?.claim))[0]!.claim!.code;
    expect((await b.offers((o) => !!o[0]?.claim))[0]!.claim!.code).toBe(code);
    await sent();
    const claims = await sql`SELECT code_hash, redeemed_at FROM promotion_claims`;
    expect(claims).toHaveLength(1);
    expect(JSON.stringify(claims)).not.toContain(code);
    expect((await partner('DELETE', `/offers/${id}`)).status).toBe(409);

    await partner<StaffTable>('POST', `/floor/tables/${A1.id}/party`, { size: 5 }, STAFF_A);
    expect(await look(code.toLowerCase())).toMatchObject({ status: 200, headline: 'Free fries', table: 'Table 1', phones: 2, partySize: 5, redeemed: false });
    expect([(await look(code, OWNER_B)).status, (await redeem(code, OWNER_B, CAFE_B)).status]).toEqual([404, 404]); // no staff here; another cafe
    expect((await sql`SELECT redeemed FROM promotions WHERE id = ${id}::uuid`)[0]!.redeemed).toBe(0);
    const both = await Promise.all([redeem(code), redeem(code, OWNER_A)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)).toMatchObject({ redeemed: true });
    expect(await redeem(code)).toMatchObject({ status: 409, error: expect.stringContaining('used already') });
    await a.offers((o) => o[0]!.redeemed && !o[0]!.claim);
    expect((await say(ben, id, 'claim')).status).toBe(409);
    expect((await partner<{ offers: Offer[] }>('GET', '/offers')).offers[0]!.results).toEqual({ shown: 1, closed: 0, claimed: 1, redeemed: 1 });
    expect((await partner('DELETE', `/offers/${id}`)).status).toBe(409);
    expect((await partner('PATCH', `/offers/${id}`, { totalCap: 1 })).status).toBe(200);
  });

  it('a code that ran out is refused like a wrong one, and the table can claim again', async () => {
    const id = await on();
    const seat = await open();
    const a = await phone(seat);
    await say(seat, id, 'claim');
    const old = (await a.offers((o) => !!o[0]?.claim))[0]!.claim!.code;
    await later(15 * MIN);
    const late = await redeem(old);
    expect(late.status).toBe(404);
    expect((await redeem(old === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA')).error).toBe(late.error);
    await say(seat, id, 'claim');
    const code = (await a.offers((o) => !!o[0]?.claim && o[0].claim.code !== old))[0]!.claim!.code;
    expect((await redeem(code)).status).toBe(200);
    await sent();
    expect(await events(id)).toEqual(['shown', 'claimed', 'redeemed']);
  });

  it('ten wrong codes a minute, for each member of staff', async () => {
    for (let i = 0; i < 10; i++) expect((await look('ABCDEF')).status).toBe(404);
    expect([(await look('ABCDEF')).status, (await look('ABCDEF', OWNER_A)).status, (await look('ABC')).status]).toEqual([429, 404, 400]);
  });

  it('paused: phones stop offering it, a code already given still works', async () => {
    const id = await on();
    const [one, two] = [await open(), await open(A2.token)];
    const [a, b] = [await phone(one), await phone(two)];
    await say(one, id, 'claim');
    const code = (await a.offers((o) => !!o[0]?.claim))[0]!.claim!.code;
    await b.offers((o) => o.length === 1);
    await partner('POST', `/offers/${id}/state`, { state: 'paused' });
    await b.offers((o) => o.length === 0);
    expect((await say(two, id, 'claim')).status).toBe(409);
    expect((await redeem(code)).status).toBe(200);
  });

  it('without the database: says so, changes nothing, and works once it is back', async () => {
    const id = await on();
    const seat = await open();
    const a = await phone(seat);
    await say(seat, id, 'claim');
    const code = (await a.offers((o) => !!o[0]?.claim))[0]!.claim!.code;
    await sent();
    const real = await runInDurableObject(floor(), (f: Floor) => {
      const was = f.openDb;
      f.openDb = () => postgres('postgresql://nobody@127.0.0.1:1/none', { max: 1, connect_timeout: 1 });
      return () => void (f.openDb = was);
    });
    expect(await redeem(code)).toMatchObject({ status: 503, error: expect.stringContaining('nothing was changed') });
    await runInDurableObject(floor(), real);
    expect((await a.offers(() => true))[0]!.redeemed).toBe(false);
    expect((await redeem(code)).status).toBe(200);
  });

  it('twenty tables for the last five of a limit: exactly five', async () => {
    const id = await on({ totalCap: 5 });
    const tokens = Array.from({ length: 20 }, (_, i) => `many-${String(i).padStart(2, '0')}-0123456789abcd`);
    await sql`INSERT INTO cafe_tables ${sql(tokens.map((token, i) => ({ cafe_id: CAFE_A, label: `Many ${i}`, token, position: 10 + i })))}`;
    const seats = await Promise.all(tokens.map((t) => open(t)));
    await Promise.all(seats.map((s) => say(s, id, 'claim')));
    const codes = await runInDurableObject(floor(), (f) => [...(f as unknown as { tables: Map<string, { session?: { offers: TableOffer[] } }> }).tables.values()].flatMap((t) => t.session?.offers[0]?.claim?.code ?? []));
    expect(codes).toHaveLength(20);
    await sent();
    // Straight at the Floor: twenty different people, all at once.
    const answers = await Promise.all(codes.map((c, i) => floor().redeem(c, { id: `u${i}`, email: `u${i}@example.com` }, true)));
    expect(answers.filter((r) => 'redeemed' in r && r.redeemed)).toHaveLength(5);
    const [row] = await sql`SELECT redeemed, (SELECT COUNT(*)::int FROM promotion_claims WHERE redeemed_at IS NOT NULL) AS claims FROM promotions WHERE id = ${id}::uuid`;
    expect(row).toMatchObject({ redeemed: 5, claims: 5 });
    const left = codes.filter((_, i) => !('redeemed' in answers[i]!))[0]!;
    expect(await look(left)).toMatchObject({ status: 409, error: expect.stringContaining('as often as the cafe allows') });
    expect((await say(seats[0]!, id, 'claim')).status).toBeGreaterThanOrEqual(200);
  }, 30_000);
});
