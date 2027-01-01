import { type BillEdit, BillFix, type BillStatus, type BillView, type RecentBill } from '@cardtable/schema';
import type { Sql } from 'postgres';
import { UUID, bodyOf, fail, problem, reply } from './cafe-help';
import { type Fail, isFail } from './content';
import type { Env } from './index';
import { settlePoints } from './loyalty';
import { memberOf } from './partner';

// A table's bill. While its group is there it lives with the table in the Floor, which writes it to the `bills` table;
// once paid, only its amount can still be corrected here.
// Never put an amount in a log or an error: only the cafe's own people see it, and the guests if the cafe wants that.

/** Times in ms. `at` and `by`: the last change; `by` is the account (a mobile number) of someone on the cafe's team, or 'guest'. */
export type Bill = { status: BillStatus; amount: number | null; currency: string; requestedAt: number | null; readyAt: number | null; paidAt: number | null; at: number; by: string };
/** A row for Postgres; null = the guests took their question back. */
export type BillWrite = { row: 'bill'; sessionId: string; bill: Bill | null };

const newBill = (currency: string, by: string): Bill => ({ status: 'requested', amount: null, currency, requestedAt: null, readyAt: null, paidAt: null, at: Date.now(), by });
export const askedBill = (currency: string): Bill => ({ ...newBill(currency, 'guest'), requestedAt: Date.now() });
/** What staff said. The first `readyAt` stays; a bill keeps the currency it began with. */
export function staffBill(old: Bill | undefined, edit: BillEdit, currency: string, by: string): Bill {
  const now = Date.now();
  const bill: Bill = { ...(old ?? newBill(currency, by)), status: edit.status, at: now, by };
  if (edit.amount !== undefined) bill.amount = edit.amount;
  if (edit.status === 'ready') bill.readyAt ??= now;
  else bill.paidAt = now;
  return bill;
}
/** `amounts`: false for guests of a cafe that keeps them off phones. */
export const billView = (b: Bill | undefined, amounts: boolean): BillView | null => (b ? { status: b.status, amount: amounts ? b.amount : null, currency: b.currency } : null);

export async function writeBill(sql: Sql, cafeId: string, { sessionId, bill: b }: BillWrite) {
  if (!b) return void (await sql`DELETE FROM bills WHERE session_id = ${sessionId}::uuid AND cafe_id = ${cafeId}::uuid`);
  const time = (ms: number | null) => (ms === null ? null : new Date(ms));
  // A row sent a second time must not undo a correction made in between.
  await sql`
    INSERT INTO bills (session_id, cafe_id, status, amount_minor, currency, requested_at, ready_at, paid_at, updated_at, updated_by)
    VALUES (${sessionId}, ${cafeId}, ${b.status}, ${b.amount}, ${b.currency}, ${time(b.requestedAt)}, ${time(b.readyAt)}, ${time(b.paidAt)}, ${time(b.at)}, ${b.by})
    ON CONFLICT (session_id) DO UPDATE SET status = excluded.status, amount_minor = excluded.amount_minor, currency = excluded.currency, requested_at = excluded.requested_at,
      ready_at = excluded.ready_at, paid_at = excluded.paid_at, updated_at = excluded.updated_at, updated_by = excluded.updated_by
    WHERE bills.updated_at <= excluded.updated_at`;
}

/** Paid bills of stays that ended less than 24 hours ago, the newest first. */
async function recent(sql: Sql, cafeId: string, sessionId?: string): Promise<RecentBill[]> {
  const rows = await sql<(Omit<RecentBill, 'paidAt'> & { paidAt: Date })[]>`
    SELECT b.session_id AS "sessionId", t.label AS table, b.paid_at AS "paidAt", b.amount_minor::float8 AS amount, b.currency
    FROM bills b JOIN table_sessions s ON s.id = b.session_id JOIN cafe_tables t ON t.id = s.table_id
    WHERE b.cafe_id = ${cafeId}::uuid AND b.status = 'paid' AND s.ended_at > now() - interval '24 hours' ${sessionId ? sql`AND b.session_id = ${sessionId}::uuid` : sql``}
    ORDER BY b.paid_at DESC, b.session_id`;
  return rows.map((r) => ({ ...r, paidAt: r.paidAt.toISOString() }));
}

async function fix(sql: Sql, cafeId: string, sessionId: string, body: unknown, by: string): Promise<RecentBill | Fail> {
  const b = BillFix.safeParse(body);
  if (!b.success) return problem(b.error);
  const none = fail(404, 'There is no such paid bill.');
  if (!UUID.test(sessionId)) return none;
  const done = await sql.begin(async (tx) => {
    const r = await tx`
    UPDATE bills b SET amount_minor = ${b.data.amount}, updated_at = GREATEST(now(), b.updated_at + interval '1 millisecond'), updated_by = ${by}
    FROM table_sessions s WHERE s.id = b.session_id AND b.session_id = ${sessionId}::uuid AND b.cafe_id = ${cafeId}::uuid AND b.status = 'paid' AND s.ended_at > now() - interval '24 hours'`;
    if (r.count) await settlePoints(tx, cafeId, sessionId);
    return r;
  });
  if (done.count) return (await recent(sql, cafeId, sessionId))[0] ?? none;
  const late = await sql`SELECT 1 FROM bills WHERE session_id = ${sessionId}::uuid AND cafe_id = ${cafeId}::uuid AND status = 'paid'`;
  return late.length ? fail(409, 'This table closed more than 24 hours ago, so its bill can’t be changed any more.') : none;
}

/** /partner/api/:cafeId/bills/*: staff correct what was paid. */
export async function billsApi(req: Request, env: Env, db: () => Sql, cafeId: string, path: string): Promise<Response> {
  const me = await memberOf(req, env, db, cafeId, 'staff');
  if (isFail(me)) return reply(me);
  const id = path.slice('/bills/'.length);
  if (req.method === 'GET' && id === 'recent') return reply({ bills: await recent(db(), cafeId) });
  if (req.method === 'PATCH') return reply(await fix(db(), cafeId, id, await bodyOf(req), me.user.phone));
  return reply(fail(404, 'not found'));
}
