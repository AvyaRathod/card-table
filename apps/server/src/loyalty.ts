import { type LoyaltyGain, type LoyaltyShare, sharePoints } from '@cardtable/schema';
import type { Sql, TransactionSql } from 'postgres';
import type { Env } from './index';

// A cafe's loyalty programme. Who is signed in at which table lives in the Floor; members and their points in the database.
// Never put a phone number or a code in a log or an error.

export const CODE_MS = 10 * 60_000;
/** Codes sent: not again right away, and only so many to one phone at a table or to one number. */
export const CODE_LIMITS = [{ max: 1, ms: 30_000 }, { max: 5, ms: 60 * 60_000 }];
export const CODE_TRIES = 5;
/** A code on its way to a phone at a table, by storage key `otp:<phone id>`. */
export type Otp = { number: string; code: string; until: number; wrong: number };
/** Signed in on a phone; `points` from before this stay. */
export type Member = { id: string; name: string; points: number };
export type PointsWrite = { row: 'points'; sessionId: string; members: string[]; spend: number };

/** Only in test mode so far: there is no text message service yet, and showing codes on screen would let anyone claim any number. */
export const canSendCodes = (env: Env) => env.LOYALTY_TEST_CODES === '1';
/**
 * The one place a text message service goes. In test mode nothing is sent and the code is shown on the phone that asked.
 * shortcut: limits are per phone and per number only; cap a cafe's messages per day before a paid service is connected.
 */
export async function sendCode(env: Env, _number: string, code: string): Promise<{ testCode?: string }> {
  if (!canSendCodes(env)) throw new Error('no text message service');
  return { testCode: code };
}

/** What was typed, as +<country><number>; null = not a phone number. Without a country code it is read as Indian where people pay in rupees. */
export function phoneNumber(typed: string, currency: string): string | null {
  const n = typed.replace(/[\s().-]/g, '');
  if (n.startsWith('+91') || (currency === 'INR' && !n.startsWith('+'))) {
    const local = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(n)?.[1];
    return local ? `+91${local}` : null;
  }
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** The member with this number, made now if a name came along; null = nobody yet. A member keeps the name they joined with. */
export async function signIn(sql: Sql, cafeId: string, number: string, name?: string): Promise<Member | null> {
  if (name) await sql`INSERT INTO loyalty_members (cafe_id, phone, name) VALUES (${cafeId}::uuid, ${number}, ${name}) ON CONFLICT (cafe_id, phone) DO NOTHING`;
  const [row] = await sql<Member[]>`
    SELECT m.id, m.name, (SELECT COALESCE(sum(points), 0)::float8 FROM loyalty_points p WHERE p.cafe_id = m.cafe_id AND p.member_id = m.id) AS points
    FROM loyalty_members m WHERE m.cafe_id = ${cafeId}::uuid AND m.phone = ${number}`;
  return row ? { ...row } : null;
}
export const forget = (sql: Sql, cafeId: string, memberId: string) => sql`DELETE FROM loyalty_members WHERE cafe_id = ${cafeId}::uuid AND id = ${memberId}::uuid`;

type Seated = { id: string; name: string; member?: Member };
/** The members at a table, each once however many phones they use. */
export const membersOf = (phones: Seated[]): string[] => [...new Set(phones.flatMap((p) => (p.member ? [p.member.id] : [])))];

/** Who gets a paid bill's points: the row to write, and what to tell each phone (by id) that is signed in. */
export function award(phones: Seated[], how: LoyaltyShare | undefined, spend: number, amount: number | null, sessionId: string): { row: PointsWrite; told: Record<string, LoyaltyGain> } | null {
  const all = membersOf(phones);
  if (!all.length) return null;
  const draw = how === 'random' && all.length > 1;
  const members = draw ? [all[crypto.getRandomValues(new Uint32Array(1))[0]! % all.length]!] : all;
  const shares = sharePoints(amount, spend, members.length);
  const drawn = draw ? phones.find((p) => p.member?.id === members[0])!.name : null;
  const told = Object.fromEntries(phones.flatMap((p) => (p.member ? [[p.id, { mine: amount === null ? null : (shares[members.indexOf(p.member.id)] ?? 0), drawn }]] : [])));
  return { row: { row: 'points', sessionId, members, spend }, told };
}

/** Members who left the programme in the meantime are left out. Sent twice, it counts once. */
export const writePoints = (sql: Sql, cafeId: string, w: PointsWrite) =>
  sql.begin(async (tx) => {
    await tx`
      INSERT INTO loyalty_points (cafe_id, session_id, member_id, place, spend_minor)
      SELECT m.cafe_id, ${w.sessionId}::uuid, m.id, x.place, ${w.spend} FROM unnest(${w.members}::uuid[]) WITH ORDINALITY AS x (id, place)
      JOIN loyalty_members m ON m.id = x.id AND m.cafe_id = ${cafeId}::uuid
      ON CONFLICT (session_id, member_id) DO NOTHING`;
    await settlePoints(tx, cafeId, w.sessionId);
  });

/** Shares out what the bill says now. The lock on the bill keeps a correction and the first count from missing each other. */
export async function settlePoints(tx: TransactionSql, cafeId: string, sessionId: string) {
  const [bill] = await tx<{ amount: number | null }[]>`SELECT amount_minor::float8 AS amount FROM bills WHERE session_id = ${sessionId}::uuid AND cafe_id = ${cafeId}::uuid AND status = 'paid' FOR UPDATE`;
  const rows = await tx<{ id: string; spend: number }[]>`SELECT member_id AS id, spend_minor::float8 AS spend FROM loyalty_points WHERE session_id = ${sessionId}::uuid AND cafe_id = ${cafeId}::uuid ORDER BY place`;
  if (!rows.length) return;
  const shares = sharePoints(bill?.amount ?? null, rows[0]!.spend, rows.length);
  for (const [i, r] of rows.entries()) await tx`UPDATE loyalty_points SET points = ${shares[i]!} WHERE session_id = ${sessionId}::uuid AND member_id = ${r.id}::uuid`;
}
