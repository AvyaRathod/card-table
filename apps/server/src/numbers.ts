import { COMPARE_MIN, type EndReason, type Numbers, type OpenedBy, type BillStatus, minorUnits } from '@cardtable/schema';
import { nameOfGame } from '@cardtable/templates';
import type { Sql } from 'postgres';
import { fail, reply } from './cafe-help';
import { type Fail, isFail } from './content';
import type { Env } from './index';
import { memberOf } from './partner';

// What happened at a cafe's tables, from table_sessions, session_games, bills, promotion_events and qr_scans.

/** Stays shorter than this are left out of averages: a mistake, not a visit. */
const SHORT_SECONDS = 120;
type Range = { from: string; to: string };

/** A day that exists: `2026-02-30` is none. */
const isDay = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
function rangeOf(url: URL): Range | Fail {
  const [from, to] = [url.searchParams.get('from'), url.searchParams.get('to')];
  if (!isDay(from) || !isDay(to)) return fail(400, 'Pick a first and a last day.');
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) return fail(400, 'The first day must come before the last day.');
  return days > 366 ? fail(400, 'Pick a year at most.') : { from, to };
}

/** The first moment of the range and the first one after it, where the cafe is. */
const span = (sql: Sql, { from, to }: Range) => sql`
  (SELECT ${from}::text::date::timestamp AT TIME ZONE c.timezone AS lo, (${to}::text::date + 1)::timestamp AT TIME ZONE c.timezone AS hi) d`;

/**
 * One row a cafe, each in its own currency and by its own clock. A stay belongs to the day it began; only `byHour` also
 * looks at stays that began before the range and were still going on. `counts` = part of the averages.
 */
const report = (sql: Sql, range: Range, cafeId?: string) => sql<{ id: string; name: string; numbers: Numbers }[]>`
  SELECT c.id, c.name, n.numbers FROM cafes c CROSS JOIN LATERAL (
    WITH span AS (SELECT lo, hi, LEAST(hi, now()) AS seen FROM ${span(sql, range)}),
    timed AS (
      SELECT s.*, s.started_at >= span.lo AS mine, COALESCE(s.ended_at, now()) AS until, EXTRACT(EPOCH FROM COALESCE(s.ended_at, now()) - s.started_at) AS seconds
      FROM table_sessions s, span
      WHERE s.cafe_id = c.id AND s.started_at < span.hi AND (s.started_at >= span.lo OR COALESCE(s.ended_at, now()) > span.lo)
    ),
    visits AS (
      SELECT t.*, t.end_reason IS DISTINCT FROM 'restarted' AND t.seconds >= ${SHORT_SECONDS} AS counts,
        -- The list of games is deleted after a year; the play time stays.
        t.play_seconds > 0 OR EXISTS (SELECT 1 FROM session_games g WHERE g.session_id = t.id) AS played,
        CASE WHEN b.status = 'paid' AND b.currency = c.currency AND t.ended_at IS NOT NULL THEN b.amount_minor END AS amount
      FROM timed t LEFT JOIN bills b ON b.session_id = t.id
    ),
    totals AS (
      SELECT COUNT(*) AS sessions,
        COUNT(*) FILTER (WHERE end_reason = 'restarted') AS restarted,
        COUNT(*) FILTER (WHERE end_reason IS DISTINCT FROM 'restarted' AND NOT counts) AS short,
        COUNT(*) FILTER (WHERE end_estimated) AS estimated,
        ROUND(AVG(seconds) FILTER (WHERE counts AND ended_at IS NOT NULL)) AS stay,
        -- The most at once: a phone that left and came back counts twice in phones.
        ROUND(AVG(peak_group) FILTER (WHERE counts), 2) AS phones,
        ROUND(AVG(party_size) FILTER (WHERE counts), 2) AS people,
        COUNT(party_size) FILTER (WHERE counts) AS parties,
        ROUND(AVG(played::int) FILTER (WHERE counts), 4) AS played,
        COUNT(amount) FILTER (WHERE counts) AS paid,
        ROUND(AVG(amount) FILTER (WHERE counts)) AS bill,
        ROUND(SUM(amount) FILTER (WHERE counts AND party_size IS NOT NULL) / SUM(party_size) FILTER (WHERE counts AND amount IS NOT NULL)) AS per_person,
        -- Not before there are 5 hours to go by: one bill after a few minutes would read as a fortune an hour.
        CASE WHEN SUM(seconds) FILTER (WHERE counts AND amount IS NOT NULL) >= 5 * 3600 THEN
          ROUND(SUM(amount) FILTER (WHERE counts) * 3600 / SUM(seconds) FILTER (WHERE counts AND amount IS NOT NULL)) END AS per_hour
      FROM visits WHERE mine
    ),
    sides AS (
      SELECT CASE WHEN played THEN 'played' ELSE 'didNot' END AS side, json_build_object('sessions', COUNT(*), 'averageStaySeconds', ROUND(AVG(seconds)),
        'averageBill', ROUND(AVG(amount)), 'perTableHour', ROUND(SUM(amount) * 3600 / SUM(seconds))) AS numbers
      FROM visits WHERE mine AND counts AND amount IS NOT NULL GROUP BY played HAVING COUNT(*) >= ${COMPARE_MIN}
    ),
    used AS (
      SELECT EXTRACT(HOUR FROM h AT TIME ZONE c.timezone)::int AS hour, SUM(EXTRACT(EPOCH FROM LEAST(until, h + interval '1 hour', seen) - GREATEST(started_at, h, lo))) AS seconds
      FROM visits, span, generate_series(date_trunc('hour', GREATEST(started_at, lo), c.timezone), LEAST(until, seen), interval '1 hour') h
      WHERE counts GROUP BY 1
    ),
    passed AS (
      SELECT EXTRACT(HOUR FROM h AT TIME ZONE c.timezone)::int AS hour, SUM(EXTRACT(EPOCH FROM LEAST(h + interval '1 hour', seen) - h)) AS seconds
      FROM span, generate_series(lo, seen - interval '1 millisecond', interval '1 hour') h GROUP BY 1
    ),
    games AS (
      SELECT g.game_id, COUNT(*) AS plays, ROUND(SUM(GREATEST(0, EXTRACT(EPOCH FROM COALESCE(g.ended_at, v.until) - g.started_at))) / 60) AS minutes
      FROM session_games g JOIN visits v ON v.id = g.session_id WHERE v.mine GROUP BY 1
    ),
    offers AS (
      SELECT p.position, p.created_at, p.id, p.headline, COUNT(*) FILTER (WHERE e.kind = 'shown') AS shown, COUNT(*) FILTER (WHERE e.kind = 'closed') AS closed,
        COUNT(*) FILTER (WHERE e.kind = 'claimed') AS claimed, COUNT(*) FILTER (WHERE e.kind = 'redeemed') AS redeemed
      FROM promotions p CROSS JOIN span LEFT JOIN promotion_events e ON e.promotion_id = p.id AND e.at >= span.lo AND e.at < span.hi
      WHERE p.cafe_id = c.id GROUP BY p.id HAVING p.state = 'on' OR COUNT(e.id) > 0
    ),
    scans AS (
      SELECT q.table_id, q.link_id, q.joined, q.at AT TIME ZONE c.timezone AS local FROM qr_scans q, span WHERE q.cafe_id = c.id AND q.at >= span.lo AND q.at < span.hi
    ),
    by_table AS (
      SELECT t.id, t.label, t.position, COUNT(s.table_id) AS scans, COUNT(*) FILTER (WHERE s.joined) AS joined
      FROM cafe_tables t LEFT JOIN scans s ON s.table_id = t.id WHERE t.cafe_id = c.id GROUP BY t.id HAVING t.archived_at IS NULL OR COUNT(s.table_id) > 0
    ),
    by_link AS (
      SELECT l.id, l.label, l.created_at, COUNT(s.link_id) AS scans
      FROM cafe_links l LEFT JOIN scans s ON s.link_id = l.id WHERE l.cafe_id = c.id GROUP BY l.id HAVING l.archived_at IS NULL OR COUNT(s.link_id) > 0
    ),
    by_hour AS (SELECT EXTRACT(HOUR FROM local)::int AS hour, COUNT(*) AS scans FROM scans GROUP BY 1),
    by_day AS (SELECT local::date AS day, COUNT(*) AS scans FROM scans GROUP BY 1)
    SELECT json_build_object(
      'currency', c.currency, 'timezone', c.timezone, 'sessions', sessions, 'leftOut', json_build_object('restarted', restarted, 'short', short), 'estimated', estimated,
      'averageStaySeconds', stay, 'averagePhones', phones, 'averageParty', CASE WHEN parties > 0 THEN json_build_object('people', people, 'sessions', parties) END, 'playedShare', played,
      'byHour', (SELECT json_agg(COALESCE(ROUND(used.seconds / NULLIF(passed.seconds, 0), 2), 0) ORDER BY hour) FROM generate_series(0, 23) AS hour LEFT JOIN used USING (hour) LEFT JOIN passed USING (hour)),
      'games', (SELECT COALESCE(json_agg(json_build_object('gameId', game_id, 'plays', plays, 'minutes', minutes) ORDER BY plays DESC, minutes DESC, game_id), '[]') FROM games),
      'bills', json_build_object('paid', paid, 'average', bill, 'perPerson', per_person, 'perTableHour', per_hour),
      'offers', (SELECT COALESCE(json_agg(json_build_object('id', id, 'headline', headline, 'shown', shown, 'closed', closed, 'claimed', claimed, 'redeemed', redeemed) ORDER BY position, created_at), '[]') FROM offers),
      'compare', (SELECT json_object_agg(side, numbers) FROM sides HAVING COUNT(*) = 2),
      'scans', json_build_object(
        'tables', (SELECT json_build_object('scans', COUNT(table_id), 'joined', COUNT(*) FILTER (WHERE joined)) FROM scans), 'links', (SELECT COUNT(link_id) FROM scans),
        'byTable', (SELECT COALESCE(json_agg(json_build_object('id', id, 'label', label, 'scans', scans, 'joined', joined) ORDER BY scans DESC, position, label, id), '[]') FROM by_table),
        'byLink', (SELECT COALESCE(json_agg(json_build_object('id', id, 'label', label, 'scans', scans) ORDER BY scans DESC, created_at, id), '[]') FROM by_link),
        'byHour', (SELECT json_agg(COALESCE(by_hour.scans, 0) ORDER BY hour) FROM generate_series(0, 23) AS hour LEFT JOIN by_hour USING (hour)),
        'byDay', (SELECT COALESCE(json_agg(json_build_object('day', to_char(d, 'YYYY-MM-DD'), 'scans', COALESCE(by_day.scans, 0)) ORDER BY d), '[]')
          FROM generate_series(${range.from}::text::date::timestamp, LEAST(${range.to}::text::date::timestamp, now() AT TIME ZONE c.timezone), interval '1 day') d LEFT JOIN by_day ON by_day.day = d::date)
      )
    ) AS numbers FROM totals
  ) n ${cafeId ? sql`WHERE c.id = ${cafeId}::uuid` : sql``} ORDER BY c.name, c.id`;

/** GET /admin/api/cafes/numbers: every cafe side by side, never added up. The caller has checked the role. */
export async function allNumbers(sql: Sql, url: URL): Promise<Response> {
  const range = rangeOf(url);
  if (isFail(range)) return reply(range);
  return reply({ cafes: (await report(sql, range)).map(({ id, name, numbers }) => ({ id, name, ...numbers })) });
}

/** /partner/api/:cafeId/numbers and numbers.csv: for the cafe's admin. */
export async function numbersApi(req: Request, env: Env, db: () => Sql, cafeId: string, path: string, url: URL): Promise<Response> {
  const me = await memberOf(req, env, db, cafeId, 'admin');
  if (isFail(me)) return reply(me);
  if (req.method !== 'GET') return reply(fail(404, 'not found'));
  const range = rangeOf(url);
  if (isFail(range)) return reply(range);
  if (path === '/numbers') return reply((await report(db(), range, cafeId))[0]!.numbers);
  return new Response(await csv(db(), range, cafeId), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tables-${range.from}-to-${range.to}.csv"`, 'Cache-Control': 'no-store' } });
}

/** One cell. A spreadsheet runs text that starts with one of these as a formula; the ' in front makes it text. */
export const cell = (v: string | number | null) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** 124050 → "1240.50", by moving the point, never by dividing. */
const major = (minor: string, currency: string) => {
  const digits = String(minorUnits(currency)).length - 1;
  const s = minor.padStart(digits + 1, '0');
  return digits ? `${s.slice(0, -digits)}.${s.slice(-digits)}` : s;
};

const ENDED: Record<EndReason, string> = { paid: 'paid', cleared: 'closed by staff', idle: 'nobody was there', restarted: 'restarted by staff' };
const OPENED: Record<OpenedBy, string> = { wifi: 'guest on the Wi-Fi', location: 'guest by location', staff_code: 'guest with a staff code', staff: 'staff' };
const BILL: Record<BillStatus, string> = { requested: 'asked for', ready: 'ready', paid: 'paid' };
const HEAD = ['Table', 'Opened', 'Closed', 'Closing time is an estimate', 'How it closed', 'Opened by', 'Minutes open', 'Minutes played', 'Games', 'Phones', 'Most phones at once', 'Friends from elsewhere', 'People', 'Bill', 'Amount', 'Currency', 'Left out of averages'];

async function csv(sql: Sql, range: Range, cafeId: string): Promise<string> {
  type Row = { label: string; opened: string; closed: string | null; estimated: boolean; reason: EndReason | null; by: OpenedBy; minutes: number | null; played: number; games: string[]; phones: number; peak: number; remote: number; party: number | null; bill: BillStatus | null; amount: string | null; currency: string | null; out: boolean };
  const rows = await sql<Row[]>`
    SELECT t.label, to_char(s.started_at AT TIME ZONE c.timezone, 'YYYY-MM-DD HH24:MI') AS opened, to_char(s.ended_at AT TIME ZONE c.timezone, 'YYYY-MM-DD HH24:MI') AS closed,
      s.end_estimated AS estimated, s.end_reason AS reason, s.opened_by AS by, ROUND(EXTRACT(EPOCH FROM s.ended_at - s.started_at) / 60)::int AS minutes, ROUND(s.play_seconds / 60.0)::int AS played,
      ARRAY(SELECT g.game_id FROM session_games g WHERE g.session_id = s.id GROUP BY g.game_id ORDER BY MIN(g.started_at)) AS games,
      s.phones, s.peak_group AS peak, s.remote_players AS remote, s.party_size AS party, b.status AS bill, b.amount_minor::text AS amount, b.currency,
      s.end_reason IS NOT DISTINCT FROM 'restarted' OR EXTRACT(EPOCH FROM COALESCE(s.ended_at, now()) - s.started_at) < ${SHORT_SECONDS} AS out
    FROM cafes c CROSS JOIN LATERAL ${span(sql, range)} JOIN table_sessions s ON s.cafe_id = c.id AND s.started_at >= d.lo AND s.started_at < d.hi
      JOIN cafe_tables t ON t.id = s.table_id LEFT JOIN bills b ON b.session_id = s.id
    WHERE c.id = ${cafeId}::uuid ORDER BY s.started_at, s.id`;
  const lines = rows.map((r) => [
    r.label, r.opened, r.closed ?? 'still open', r.estimated ? 'yes' : '', r.reason && ENDED[r.reason], OPENED[r.by], r.minutes, r.played, r.games.map((g) => nameOfGame(g) ?? g).join('; '),
    r.phones, r.peak, r.remote, r.party, r.bill && BILL[r.bill], r.amount && major(r.amount, r.currency!), r.amount && r.currency, r.out ? 'yes' : '',
  ]);
  // The mark in front makes Excel read it as UTF-8.
  return `\uFEFF${[HEAD, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}
