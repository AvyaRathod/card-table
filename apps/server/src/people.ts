import { AGREEMENT, AgreementSign, type CafeMembership, type CafePeople, CafeRole, type InviteView, type SignedAgreement } from '@cardtable/schema';
import type { Sql } from 'postgres';
import type { User } from './admin';
import type { Fail } from './content';
import { UUID, fail, locked, newToken, problem } from './cafe-help';

// Who works for a cafe, and the links that let them in.

const DAY = 86_400_000;
const INVITE_DAYS = 7;

/** SHA-256 hex: what the database keeps of an invite's token. */
const hashOf = async (token: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const tokenIn = (body: unknown) => {
  const token = (body as { token?: unknown } | null)?.token;
  return typeof token === 'string' && token.length <= 64 ? token : null;
};

export async function people(sql: Sql, cafeId: string, me: string): Promise<CafePeople> {
  const [members, invites] = await Promise.all([
    sql<CafePeople['members']>`
      SELECT m.user_id AS "userId", COALESCE(p.email, '') AS email, m.role, m.user_id = ${me}::uuid AS you
      FROM cafe_members m JOIN profiles p ON p.id = m.user_id WHERE m.cafe_id = ${cafeId}::uuid ORDER BY m.role, email, m.user_id`,
    sql<{ id: string; role: CafeRole; expiresAt: Date }[]>`
      SELECT id, role, expires_at AS "expiresAt" FROM cafe_invites
      WHERE cafe_id = ${cafeId}::uuid AND used_at IS NULL AND expires_at > now() ORDER BY created_at, id`,
  ]);
  return { members: [...members], invites: invites.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString() })) };
}

/** Takes someone off the cafe, with the open invites they made: a link kept back must not let them in again. */
export async function removeMember(sql: Sql, cafeId: string, userId: string): Promise<{ ok: true } | Fail> {
  if (!UUID.test(userId)) return fail(404, 'no such person');
  return locked<{ ok: true } | Fail>(sql, cafeId, async (tx) => {
    const members = await tx<{ id: string; role: CafeRole }[]>`SELECT user_id AS id, role FROM cafe_members WHERE cafe_id = ${cafeId}::uuid`;
    const them = members.find((m) => m.id === userId);
    if (!them) return fail(404, 'no such person');
    if (them.role === 'admin' && members.filter((m) => m.role === 'admin').length === 1) return fail(409, 'a cafe needs at least one admin; invite another first');
    await tx`DELETE FROM cafe_invites WHERE cafe_id = ${cafeId}::uuid AND created_by = ${userId} AND used_at IS NULL`;
    await tx`DELETE FROM cafe_members WHERE cafe_id = ${cafeId}::uuid AND user_id = ${userId}::uuid`;
    return { ok: true };
  });
}

/** The token is only ever in this answer. */
export async function invite(sql: Sql, cafeId: string, body: unknown, by: User): Promise<{ token: string; expiresAt: string } | Fail> {
  const role = CafeRole.safeParse((body as { role?: unknown } | null)?.role);
  if (!role.success) return fail(400, 'role is admin or staff');
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_DAYS * DAY);
  await sql`INSERT INTO cafe_invites (cafe_id, role, token_hash, expires_at, created_by) VALUES (${cafeId}::uuid, ${role.data}, ${await hashOf(token)}, ${expires}, ${by.id})`;
  return { token, expiresAt: expires.toISOString() };
}

export async function cancelInvite(sql: Sql, cafeId: string, id: string): Promise<{ ok: true } | Fail> {
  const r = UUID.test(id) ? await sql`DELETE FROM cafe_invites WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND used_at IS NULL` : { count: 0 };
  return r.count ? { ok: true } : fail(404, 'no such invite');
}

export async function lookAtInvite(sql: Sql, body: unknown): Promise<InviteView | Fail> {
  const token = tokenIn(body);
  const [row] = token
    ? await sql<InviteView[]>`
        SELECT c.name AS cafe, i.role, CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.expires_at <= now() THEN 'expired' ELSE 'open' END AS state,
          i.role = 'admin' AND NOT EXISTS (SELECT 1 FROM cafe_agreements a WHERE a.cafe_id = c.id) AS agree
        FROM cafe_invites i JOIN cafes c ON c.id = i.cafe_id WHERE i.token_hash = ${await hashOf(token)}`
    : [];
  return row ?? fail(404, 'this invite doesn’t exist; ask for a new link');
}

/** Lets the signed-in user in, once. Their app-wide role is left alone, and a cafe admin stays one. */
export async function acceptInvite(sql: Sql, body: unknown, user: User): Promise<CafeMembership | Fail> {
  const found = await lookAtInvite(sql, body);
  if ('ok' in found) return found;
  if (found.state === 'expired') return fail(410, 'this invite has expired; ask for a new link');
  const signed = found.agree && found.state === 'open' ? AgreementSign.safeParse((body as { agree?: unknown }).agree) : null;
  if (signed && !signed.success) return problem(signed.error);
  if (signed && signed.data.version !== AGREEMENT.version) return fail(409, 'the agreement has changed; open your invite link again to read it');
  const hash = await hashOf(tokenIn(body)!);
  return sql.begin<CafeMembership | Fail>(async (tx) => {
    // Marking it used is the check: of two people at once, the second waits here and then finds nothing.
    const [won] = await tx<CafeMembership[]>`
      UPDATE cafe_invites i SET used_at = now(), used_by = ${user.id}::uuid FROM cafes c
      WHERE i.token_hash = ${hash} AND i.used_at IS NULL AND i.expires_at > now() AND c.id = i.cafe_id AND c.status = 'active'
      RETURNING c.id, c.name, i.role`;
    if (!won) {
      const unused = await tx`SELECT 1 FROM cafe_invites WHERE token_hash = ${hash} AND used_at IS NULL`;
      return unused.length ? fail(403, 'this cafe is paused; ask Card Table') : fail(409, 'this invite has already been used; ask for a new link');
    }
    if (signed)
      await tx`INSERT INTO cafe_agreements (cafe_id, cafe_name, agreement, name, user_id, email)
        VALUES (${won.id}::uuid, ${won.name}, ${tx.json(AGREEMENT)}, ${signed.data.name}, ${user.id}::uuid, ${user.email})`;
    const [member] = await tx<{ role: CafeRole }[]>`
      INSERT INTO cafe_members AS m (cafe_id, user_id, role) VALUES (${won.id}::uuid, ${user.id}::uuid, ${won.role})
      ON CONFLICT (cafe_id, user_id) DO UPDATE SET role = CASE WHEN m.role = 'admin' THEN 'admin' ELSE excluded.role END RETURNING m.role`;
    return { ...won, role: member!.role };
  });
}

/** The first agreement signed for this cafe: the one that let its first admin in. */
export async function signedAgreement(sql: Sql, cafeId: string): Promise<{ signed: SignedAgreement | null }> {
  const [row] = await sql<(Omit<SignedAgreement, 'signedAt'> & { signedAt: Date })[]>`
    SELECT cafe_name AS cafe, agreement, name, email, signed_at AS "signedAt" FROM cafe_agreements WHERE cafe_id = ${cafeId}::uuid ORDER BY signed_at LIMIT 1`;
  return { signed: row ? { ...row, signedAt: row.signedAt.toISOString() } : null };
}
