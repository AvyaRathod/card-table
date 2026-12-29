import type { Sql } from 'postgres';
import type { Env } from './index';
import { fail, reply } from './partner';

/** Whether a partner cafe has taken this game off its list. */
export async function cafeHides(sql: Sql, cafeId: string, gameId: string): Promise<boolean> {
  return !!(await sql`SELECT 1 FROM cafe_games WHERE cafe_id = ${cafeId}::uuid AND game_id = ${gameId} AND hidden`).length;
}

/** /cafes/api/*: what anyone may know. Routes are listed in packages/schema/src/cafe.ts. */
export async function cafesApi(_req: Request, _env: Env, _db: () => Sql, _url: URL): Promise<Response> {
  return reply(fail(404, 'not found'));
}
