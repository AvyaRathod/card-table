import type { Numbers } from '@cardtable/schema';
import { SELF } from 'cloudflare:test';
import type { Sql } from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cell } from '../src/numbers';
import { ADMIN_ID, BASE, CAFE_A, CAFE_B, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A, TABLES, asAdmin, testDb, twoCafes } from './helpers';

const { A1, A2, B1 } = TABLES;
let sql: Sql;
beforeAll(async () => void (sql = await testDb()));
afterAll(() => sql.end());
beforeEach(twoCafes);

const ask = async (path: string, who: string | null = OWNER_A) => SELF.fetch(`${BASE}${path}`, { headers: who ? await asAdmin(who) : {} });
const numbers = async (from: string, to: string, cafe = CAFE_A, who = OWNER_A) => (await (await ask(`/partner/api/${cafe}/numbers?from=${from}&to=${to}`, who)).json()) as Numbers;
const MARCH = ['2026-03-02', '2026-03-03'] as const;

type Stay = { n: number; at: string; min: number | null; end?: 'paid' | 'cleared' | 'idle' | 'restarted'; phones: number; people?: number; played?: number; bill?: number | null; status?: string; currency?: string; cafe?: string };
const idOf = (n: number) => `00000000-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`;
/** `at` is the clock on Hop House's wall (India, +05:30). */
const wall = (at: string) => new Date(`2026-${at.replace(' ', 'T')}:00+05:30`);

/** Twenty stays; the range asked for is Monday 2 and Tuesday 3 March. */
const STAYS: Stay[] = [
  { n: 1, at: '03-02 00:00', min: 60, end: 'paid', phones: 2, people: 2, played: 1800, bill: 100_000 }, // the first moment of the range
  { n: 2, at: '03-02 12:00', min: 90, end: 'paid', phones: 4, people: 4, played: 3600, bill: 200_000 },
  { n: 3, at: '03-02 12:30', min: 60, end: 'paid', phones: 3, bill: 90_000 }, // people not counted
  { n: 4, at: '03-02 19:00', min: 120, end: 'paid', phones: 5, people: 6, played: 5400, bill: 450_000 },
  { n: 5, at: '03-02 19:30', min: 60, end: 'cleared', phones: 2 },
  { n: 6, at: '03-02 20:00', min: 30, end: 'idle', phones: 1, played: 600 }, // estimated
  { n: 7, at: '03-02 20:00', min: 45, end: 'restarted', phones: 3, people: 3, played: 900 }, // left out
  { n: 8, at: '03-02 21:00', min: 1, end: 'cleared', phones: 1 }, // left out: short
  { n: 9, at: '03-02 21:00', min: 119 / 60, end: 'paid', phones: 1, people: 1, bill: 99_999 }, // left out, with its bill
  { n: 10, at: '03-02 23:30', min: 60, end: 'paid', phones: 2, people: 3, bill: 60_000 }, // over midnight
  { n: 11, at: '03-03 13:00', min: 60, end: 'paid', phones: 2, people: 2, played: 1200, bill: null }, // paid, no amount entered
  { n: 12, at: '03-03 13:00', min: 60, end: 'cleared', phones: 3, bill: 70_000, status: 'ready' }, // left without paying here
  { n: 13, at: '03-03 18:00', min: 2, end: 'cleared', phones: 1 }, // exactly 2 minutes counts
  { n: 14, at: '03-03 20:00', min: 180, end: 'paid', phones: 6, people: 8, played: 9000, bill: 52_000 }, // corrected below to 520,000
  { n: 15, at: '03-03 23:59', min: 60, end: 'paid', phones: 2, people: 2, bill: 40_000 }, // the last minute of the range
  { n: 16, at: '03-01 23:00', min: 120, end: 'paid', phones: 9, people: 9, played: 60, bill: 900_000 }, // began the day before
  { n: 17, at: '03-04 00:00', min: 60, end: 'paid', phones: 9, people: 9, played: 60, bill: 900_000 }, // the day after
  { n: 18, at: '03-02 12:00', min: 60, end: 'paid', phones: 9, people: 1, played: 60, bill: 10_000, currency: 'EUR', cafe: CAFE_B },
  { n: 19, at: '03-03 21:00', min: 60, end: 'paid', phones: 2, played: 60, bill: 5_000, currency: 'USD' }, // from before the cafe changed its currency
  { n: 20, at: '03-03 22:00', min: null, phones: 2, people: 2, bill: 80_000, status: 'ready' }, // still open
];

async function insert(stays: Stay[]) {
  await sql`INSERT INTO table_sessions ${sql(
    stays.map((s) => ({
      id: idOf(s.n), cafe_id: s.cafe ?? CAFE_A, table_id: s.cafe ? B1.id : s.n % 2 ? A1.id : A2.id, started_at: wall(s.at), ended_at: s.min === null ? null : new Date(wall(s.at).getTime() + s.min * 60_000),
      end_reason: s.end ?? null, end_estimated: s.end === 'idle', opened_by: 'wifi', phones: s.phones, peak_group: s.phones, party_size: s.people ?? null, play_seconds: s.played ?? 0,
    })),
  )}`;
  await sql`INSERT INTO bills ${sql(stays.filter((s) => s.bill !== undefined).map((s) => ({ session_id: idOf(s.n), cafe_id: s.cafe ?? CAFE_A, status: s.status ?? 'paid', amount_minor: s.bill!, currency: s.currency ?? 'INR', updated_by: 'test' })))}`;
}
const game = (n: number, game_id: string, at: string, min: number) => ({ id: crypto.randomUUID(), session_id: idOf(n), game_id, players: 2, started_at: wall(at), ended_at: new Date(wall(at).getTime() + min * 60_000) });

describe('twenty stays, worked out by hand', () => {
  beforeEach(async () => {
    await insert(STAYS);
    await sql`UPDATE bills SET amount_minor = 520000 WHERE session_id = ${idOf(14)}::uuid`;
    await sql`INSERT INTO session_games ${sql([game(1, 'bluff', '03-02 00:10', 20), game(2, 'bluff', '03-02 12:05', 30), game(2, 'charades', '03-02 12:40', 30), game(7, 'bluff', '03-02 20:05', 15), game(16, 'bluff', '03-01 23:10', 60)])}`;
  });

  it('for the two days', async () => {
    const n = await numbers(...MARCH);
    const byHour = Array<number>(24).fill(0);
    // Table-hours in both days together, halved: two of each hour went by.
    byHour[0] = 1.25; // 1 of the stay from the day before, 1 of n1, ½ of n10
    byHour[12] = 0.75; // 1 of n2, ½ of n3
    byHour[13] = 1.5; // ½ of n2, ½ of n3, n11, n12
    byHour[18] = 0.02; // 2 minutes
    byHour[19] = 0.75; // n4, ½ of n5
    byHour[20] = 1.5; // n4, ½ of n5, n6 (½), n14
    byHour[21] = 1; // n14, n19
    byHour[22] = 1; // n14, n20
    byHour[23] = 0.76; // ½ of n10, a minute of n15, n20
    expect(n).toEqual({
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      sessions: 17, // all but 16, 17 and 18
      leftOut: { restarted: 1, short: 2 },
      estimated: 1,
      averageStaySeconds: 4163, // 902 minutes over 13 stays
      averagePhones: 2.64, // 37 over 14
      averageParty: { people: 3.63, sessions: 8 }, // 29 over 8
      playedShare: 0.5, // 7 of 14
      byHour,
      games: [
        { gameId: 'bluff', plays: 3, minutes: 65 },
        { gameId: 'charades', plays: 1, minutes: 30 },
      ],
      bills: {
        paid: 7, // 1, 2, 3, 4, 10, 14, 15
        average: 208_571, // 1,460,000 over 7
        perPerson: 54_800, // 1,370,000 over 25 people
        perTableHour: 139_048, // 1,460,000 over 10½ hours
      },
      offers: [],
      compare: null,
      // Counted in qr.test.ts.
      scans: {
        tables: { scans: 0, joined: 0 }, links: 0, byTable: [A1, A2].map(({ id }, i) => ({ id, label: `Table ${i + 1}`, scans: 0, joined: 0 })), byLink: [],
        byHour: Array(24).fill(0), byDay: MARCH.map((day) => ({ day, scans: 0 })),
      },
    });
  });

  it('one day ends at the cafe’s own midnight', async () => {
    // Two bills over 4 hours: too little for an hourly figure.
    expect((await numbers('2026-03-03', '2026-03-03')).bills).toMatchObject({ paid: 2, perTableHour: null });
    expect((await numbers('2026-03-02', '2026-03-02')).sessions).toBe(10);
    expect((await numbers('2026-03-03', '2026-03-03')).sessions).toBe(7);
    // Nothing at all: no made-up zeros.
    expect(await numbers('2026-01-05', '2026-01-05')).toMatchObject({ sessions: 0, averageStaySeconds: null, averagePhones: null, averageParty: null, playedShare: null, games: [], bills: { paid: 0, average: null, perPerson: null, perTableHour: null }, byHour: Array(24).fill(0) });
    // Days to come.
    expect(await numbers('2099-01-05', '2099-01-06')).toMatchObject({ sessions: 0, byHour: Array(24).fill(0) });
  });

  it('every cafe side by side for the super admin, each in its own currency', async () => {
    const res = await ask(`/admin/api/cafes/numbers?from=${MARCH[0]}&to=${MARCH[1]}`, ADMIN_ID);
    const { cafes } = (await res.json()) as { cafes: (Numbers & { id: string; name: string })[] };
    expect(cafes.map((c) => [c.id, c.name, c.currency, c.sessions, c.bills.paid, c.bills.average])).toEqual([[CAFE_B, 'Blue Door', 'EUR', 1, 1, 10_000], [CAFE_A, 'Hop House', 'INR', 17, 7, 208_571]]);
    expect((await ask('/admin/api/cafes/numbers?from=2026-03-02&to=2026-03-01', ADMIN_ID)).status).toBe(400);
    expect((await ask('/admin/api/cafes/numbers?from=2026-03-02&to=2026-03-03', OWNER_A)).status).toBe(403);
  });

  it('a file of the same stays, with nothing in it a spreadsheet would run', async () => {
    await sql`UPDATE cafe_tables SET label = '=1+1,"x"' WHERE id = ${A2.id}::uuid`;
    const res = await ask(`/partner/api/${CAFE_A}/numbers.csv?from=${MARCH[0]}&to=${MARCH[1]}`);
    expect([res.headers.get('Content-Type'), res.headers.get('Cache-Control')]).toEqual(['text/csv; charset=utf-8', 'no-store']);
    const lines = (await res.text()).split('\r\n');
    expect(lines).toHaveLength(1 + 17 + 1);
    expect(lines[0]).toMatch(/^\uFEFF?Table,Opened,Closed,/);
    expect(lines[1]).toBe('Table 1,2026-03-02 00:00,2026-03-02 01:00,,paid,guest on the Wi-Fi,60,30,Bluff,2,2,0,2,paid,1000.00,INR,');
    expect(lines[2]).toBe('"\'=1+1,""x""",2026-03-02 12:00,2026-03-02 13:30,,paid,guest on the Wi-Fi,90,60,Bluff; Charades,4,4,0,4,paid,2000.00,INR,');
    expect(lines.find((l) => l.includes('nobody was there'))).toContain(',yes,nobody was there,');
    expect(lines.filter((l) => l.endsWith(',yes'))).toHaveLength(3);
    expect(lines.filter((l) => l.includes('still open'))).toHaveLength(1);
  });
});

it('cells: formulas become text, the rest stays', () => {
  expect(['=A1', '+1', '-1', '@x', '\tx', 'Table 7', 'a,b', 'say "hi"', 'a\nb', '', null, 0].map(cell)).toEqual(["'=A1", "'+1", "'-1", "'@x", "'\tx", 'Table 7', '"a,b"', '"say ""hi"""', '"a\nb"', '', '', '0']);
});

it('played against not played: only from 30 paid stays on both sides', async () => {
  const stays = (played: number, many: number, min: number, amount: number, day: number) =>
    sql`WITH s AS (INSERT INTO table_sessions (id, cafe_id, table_id, started_at, ended_at, end_reason, opened_by, play_seconds)
      SELECT gen_random_uuid(), ${CAFE_A}, ${A1.id}, t, t + ${`${min} minutes`}::interval, 'paid', 'staff', ${played} FROM (SELECT ${wall(`04-0${day} 12:00`)}::timestamptz AS t) x, generate_series(1, ${many}::int) RETURNING id)
      INSERT INTO bills (session_id, cafe_id, status, amount_minor, currency, updated_by) SELECT id, ${CAFE_A}, 'paid', ${amount}, 'INR', 'test' FROM s`;
  await stays(60, 30, 60, 60_000, 1);
  await stays(0, 29, 30, 20_000, 1);
  expect((await numbers('2026-04-01', '2026-04-02')).compare).toBeNull();
  await stays(0, 1, 30, 50_000, 2);
  expect((await numbers('2026-04-01', '2026-04-02')).compare).toEqual({
    played: { sessions: 30, averageStaySeconds: 3600, averageBill: 60_000, perTableHour: 60_000 },
    didNot: { sessions: 30, averageStaySeconds: 1800, averageBill: 21_000, perTableHour: 42_000 },
  });
});

it('the night the clocks go forward has no hour 2', async () => {
  // Berlin, 29 March 2026: 01:59 is followed by 03:00. A stay from 01:30 to 03:30 is one hour long.
  await sql`INSERT INTO table_sessions (id, cafe_id, table_id, started_at, ended_at, end_reason, opened_by) VALUES (${idOf(1)}, ${CAFE_B}, ${B1.id}, '2026-03-29T01:30+01:00', '2026-03-29T03:30+02:00', 'cleared', 'staff')`;
  const n = await numbers('2026-03-29', '2026-03-29', CAFE_B, OWNER_B);
  expect([n.averageStaySeconds, n.byHour.slice(0, 5)]).toEqual([3600, [0, 0.5, 0, 0.5, 0]]);
});

it('offers: what happened in these days; one that is on is listed even when nobody saw it', async () => {
  const offer = (n: number, headline: string, state: string, position: number) => ({ id: idOf(n), cafe_id: CAFE_A, headline, trigger_on: 'open', state, position, confirmed_at: new Date(), updated_by: 'test' });
  await insert([STAYS[0]!]);
  await sql`INSERT INTO promotions ${sql([offer(1, 'Free fries', 'paused', 2), offer(2, 'Second round', 'on', 1), offer(3, 'Not yet', 'draft', 0)])}`;
  const event = (kind: string, at: string) => ({ promotion_id: idOf(1), session_id: idOf(1), kind, at: wall(at) });
  await sql`INSERT INTO promotion_events ${sql([event('shown', '03-01 23:59'), event('shown', '03-02 00:00'), event('shown', '03-02 20:00'), event('closed', '03-02 20:01'), event('claimed', '03-03 23:58'), event('redeemed', '03-04 00:01')])}`;
  expect((await numbers(...MARCH)).offers).toEqual([
    { id: idOf(2), headline: 'Second round', shown: 0, closed: 0, claimed: 0, redeemed: 0 },
    { id: idOf(1), headline: 'Free fries', shown: 2, closed: 1, claimed: 1, redeemed: 0 },
  ]);
});

it('for the cafe’s admin only, and for days that make sense', async () => {
  const status = async (query: string, who: string | null, cafe = CAFE_A) => [(await ask(`/partner/api/${cafe}/numbers?${query}`, who)).status, (await ask(`/partner/api/${cafe}/numbers.csv?${query}`, who)).status];
  const ok = 'from=2026-03-02&to=2026-03-02';
  for (const [who, want] of [[null, 401], [PLAYER_ID, 404], [OWNER_B, 404], [STAFF_A, 403], [OWNER_A, 200], [ADMIN_ID, 200]] as const) expect(await status(ok, who)).toEqual([want, want]);
  for (const bad of ['', 'from=2026-03-02', 'from=2026-02-30&to=2026-03-02', 'from=2026-03-02&to=2026-03-01', 'from=2025-01-01&to=2026-01-02', 'from=x&to=y']) expect(await status(bad, OWNER_A)).toEqual([400, 400]);
  expect(await status('from=2025-01-01&to=2025-12-31', OWNER_A)).toEqual([200, 200]);
  await sql`UPDATE cafes SET status = 'paused' WHERE id = ${CAFE_A}::uuid`;
  expect(await status(ok, OWNER_A)).toEqual([200, 200]); // reading stays possible
});
