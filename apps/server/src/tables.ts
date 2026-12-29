import type { Sql } from 'postgres';
import type { Env } from './index';
import { fail, reply } from './partner';

/** /tables/api/*: a table's QR and the phones at it. Routes are listed in packages/schema/src/floor.ts. */
export async function tablesApi(_req: Request, _env: Env, _db: () => Sql, _url: URL): Promise<Response> {
  return reply(fail(404, 'not found'));
}

/** /partner/api/:cafeId/floor/*: what staff do at the tables. Must check memberOf itself. */
export async function floorApi(_req: Request, _env: Env, _db: () => Sql, _cafeId: string, _path: string): Promise<Response> {
  return reply(fail(404, 'not found'));
}

/** Daily: details older than 12 months go; sessions keep their totals. */
export async function cleanUp(sql: Sql): Promise<void> {
  await sql`DELETE FROM session_phones WHERE joined_at < now() - interval '12 months'`;
  await sql`DELETE FROM session_games WHERE started_at < now() - interval '12 months'`;
}
