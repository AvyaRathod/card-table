import { type JSONWebKeySet, type JWTVerifyGetKey, createLocalJWKSet, createRemoteJWKSet, jwtVerify } from 'jose';
import type { Sql } from 'postgres';
import type { Env } from './index';

let remote: { url: string; keys: JWTVerifyGetKey } | null = null;
const keysFor = (env: Env, url: string): JWTVerifyGetKey => {
  if (env.SUPABASE_JWKS) return createLocalJWKSet(JSON.parse(env.SUPABASE_JWKS) as JSONWebKeySet);
  if (remote?.url !== url) remote = { url, keys: createRemoteJWKSet(new URL(`${url}/auth/v1/.well-known/jwks.json`)) };
  return remote.keys;
};

export type Role = 'player' | 'admin';
export type User = { id: string; email: string; role: Role };

/**
 * The signed-in user, or null. The web app signs in with Supabase Auth and sends its access token as
 * `Authorization: Bearer`; this checks the signature (the project's published keys), the issuer (our project), the
 * audience and expiry, then reads the user's role from public.profiles (every sign-up is a player; admins are promoted
 * in SQL). Fails closed when any of it is missing.
 */
export async function currentUser(req: Request, env: Env, db: () => Sql): Promise<User | null> {
  const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  if (!token || !url) return null;
  let sub: string;
  try {
    const { payload } = await jwtVerify(token, keysFor(env, url), { issuer: `${url}/auth/v1`, audience: 'authenticated', algorithms: ['ES256', 'RS256'] });
    if (typeof payload.sub !== 'string') return null;
    sub = payload.sub;
  } catch {
    return null;
  }
  const [row] = await db()<{ email: string | null; role: Role }[]>`SELECT email, role FROM profiles WHERE id = ${sub}::uuid`;
  return row ? { id: sub, email: row.email ?? '', role: row.role } : null;
}

export type GameSetting = { gameId: string; enabled: boolean; updatedAt: Date; updatedBy: string };

/** Every game the admin has switched (a game with no row is on). */
export async function gameSettings(sql: Sql): Promise<GameSetting[]> {
  return sql<GameSetting[]>`SELECT game_id AS "gameId", enabled, updated_at AS "updatedAt", updated_by AS "updatedBy" FROM game_settings ORDER BY game_id`;
}

export async function gameIsOff(sql: Sql, gameId: string): Promise<boolean> {
  return (await sql`SELECT 1 FROM game_settings WHERE game_id = ${gameId} AND NOT enabled`).length > 0;
}

export async function setGame(sql: Sql, gameId: string, enabled: boolean, by: string): Promise<GameSetting> {
  const [row] = await sql<GameSetting[]>`
    INSERT INTO game_settings (game_id, enabled, updated_at, updated_by) VALUES (${gameId}, ${enabled}, now(), ${by})
    ON CONFLICT (game_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by
    RETURNING game_id AS "gameId", enabled, updated_at AS "updatedAt", updated_by AS "updatedBy"`;
  return row!;
}
