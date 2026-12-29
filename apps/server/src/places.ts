import { type CafeNetwork, CafeTableEdit, CafeTablesAdd, type CafeTable, type CafeRole } from '@cardtable/schema';
import type { Sql } from 'postgres';
import type { Fail } from './content';
import type { Env } from './index';
import { networkHash } from './nearby';
import { UUID, fail, locked, newToken, orClash, problem } from './cafe-help';

// A cafe's tables (what their QR codes hold) and the networks it calls its own.

/** The cafe's live side; it is told when the tables or the people change. */
export const floorOf = (env: Env, cafeId: string) => env.FLOOR.get(env.FLOOR.idFromName(cafeId));

/** Staff don't get the tokens: a token is all it takes to print a table's QR. */
const TABLE = (sql: Sql, role: CafeRole) => sql`id, label, seats, position, ${role === 'admin' ? sql`token` : sql`NULL`} AS token`;

export const tables = (sql: Sql, cafeId: string, role: CafeRole) =>
  sql<CafeTable[]>`SELECT ${TABLE(sql, role)} FROM cafe_tables WHERE cafe_id = ${cafeId}::uuid AND archived_at IS NULL ORDER BY position, created_at, label`;

const taken = fail(409, 'two tables can’t have the same name');

/** New tables after the last one; all or none. */
export async function addTables(env: Env, sql: Sql, cafeId: string, body: unknown): Promise<{ tables: CafeTable[] } | Fail> {
  const b = CafeTablesAdd.safeParse(body);
  if (!b.success) return problem(b.error);
  const added = await orClash(
    locked(sql, cafeId, (tx) => tx`
      INSERT INTO cafe_tables (cafe_id, label, token, position)
      SELECT ${cafeId}::uuid, t.label, t.token, (SELECT COALESCE(MAX(position), 0) FROM cafe_tables WHERE cafe_id = ${cafeId}::uuid AND archived_at IS NULL) + t.n::int
      FROM unnest(${b.data.labels}::text[], ${b.data.labels.map(newToken)}::text[]) WITH ORDINALITY AS t(label, token, n)`),
  );
  if (!added) return taken;
  await floorOf(env, cafeId).tablesChanged();
  return { tables: [...(await tables(sql, cafeId, 'admin'))] };
}

const noTable = fail(404, 'no such table');

export async function editTable(env: Env, sql: Sql, cafeId: string, id: string, body: unknown): Promise<CafeTable | Fail> {
  const b = CafeTableEdit.safeParse(body);
  if (!b.success) return problem(b.error);
  if (!Object.keys(b.data).length) return fail(400, 'nothing to change');
  return change(env, sql, cafeId, id, b.data);
}

/** The old QR stops working; whoever is at the table stays. */
export const newQr = (env: Env, sql: Sql, cafeId: string, id: string) => change(env, sql, cafeId, id, { token: newToken() });

async function change(env: Env, sql: Sql, cafeId: string, id: string, to: CafeTableEdit & { token?: string }): Promise<CafeTable | Fail> {
  if (!UUID.test(id)) return noTable;
  const rows = await orClash(sql<CafeTable[]>`
    UPDATE cafe_tables SET ${sql(to)} WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND archived_at IS NULL RETURNING ${TABLE(sql, 'admin')}`);
  if (!rows) return taken;
  if (!rows[0]) return noTable;
  await floorOf(env, cafeId).tablesChanged();
  return rows[0];
}

/** Off the list, but kept for the reports. */
export async function archiveTable(env: Env, sql: Sql, cafeId: string, id: string): Promise<{ ok: true } | Fail> {
  if (!UUID.test(id)) return noTable;
  const floor = floorOf(env, cafeId);
  if ((await floor.openTables()).includes(id)) return fail(409, 'people are at this table; close it on the staff page first');
  const r = await sql`UPDATE cafe_tables SET archived_at = now() WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND archived_at IS NULL`;
  if (!r.count) return noTable;
  await floor.tablesChanged();
  return { ok: true };
}

const NETWORKS_MAX = 5;
/** The hash index.ts and tables.ts make too, so the same phone matches everywhere. */
const hashFor = (req: Request, env: Env) => networkHash(req.headers.get('CF-Connecting-IP'), env.NEARBY_SALT ?? 'cardtable-dev-salt');

/** `here`: the asking phone is on one of them. The hashes themselves are never sent. */
export async function networks(req: Request, env: Env, sql: Sql, cafeId: string): Promise<{ networks: CafeNetwork[]; here: boolean }> {
  const rows = await sql<{ id: string; label: string; addedAt: Date; hash: string }[]>`
    SELECT id, label, created_at AS "addedAt", hash FROM cafe_networks WHERE cafe_id = ${cafeId}::uuid ORDER BY created_at, id`;
  const mine = await hashFor(req, env);
  return { networks: rows.map((n) => ({ id: n.id, label: n.label, addedAt: n.addedAt.toISOString() })), here: rows.some((n) => n.hash === mine) };
}

/** Saves the network this request comes from; one already saved only gets the new label. */
export async function addNetwork(req: Request, env: Env, sql: Sql, cafeId: string, body: unknown, by: string): Promise<{ ok: true } | Fail> {
  const raw = (body as { label?: unknown } | null)?.label;
  const label = typeof raw === 'string' ? raw.trim() : '';
  if (!label || label.length > 40) return fail(400, 'a network’s name is 1-40 characters');
  const hash = await hashFor(req, env);
  return locked<{ ok: true } | Fail>(sql, cafeId, async (tx) => {
    const others = await tx`SELECT 1 FROM cafe_networks WHERE cafe_id = ${cafeId}::uuid AND hash <> ${hash}`;
    if (others.length >= NETWORKS_MAX) return fail(409, `a cafe can save ${NETWORKS_MAX} networks; remove one first`);
    await tx`
      INSERT INTO cafe_networks (cafe_id, hash, label, added_by) VALUES (${cafeId}::uuid, ${hash}, ${label}, ${by})
      ON CONFLICT (cafe_id, hash) DO UPDATE SET label = excluded.label`;
    return { ok: true };
  });
}

export async function removeNetwork(sql: Sql, cafeId: string, id: string): Promise<{ ok: true } | Fail> {
  const r = UUID.test(id) ? await sql`DELETE FROM cafe_networks WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid` : { count: 0 };
  return r.count ? { ok: true } : fail(404, 'no such network');
}
