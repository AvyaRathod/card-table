import { type JSONWebKeySet, type JWTVerifyGetKey, createLocalJWKSet, createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './index';

let remote: { team: string; keys: JWTVerifyGetKey } | null = null;
const keysFor = (env: Env, team: string): JWTVerifyGetKey => {
  if (env.ACCESS_JWKS) return createLocalJWKSet(JSON.parse(env.ACCESS_JWKS) as JSONWebKeySet);
  if (remote?.team !== team) remote = { team, keys: createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`)) };
  return remote.keys;
};

/**
 * The signed-in admin's email, or null. Cloudflare Access puts the login in front of /admin and signs every request
 * that gets through (Cf-Access-Jwt-Assertion); this checks that signature, the issuer (our team), the audience (our
 * Access application) and expiry, then that the email is in ADMIN_EMAILS. Fails closed when any of it is unset.
 */
export async function adminEmail(req: Request, env: Env): Promise<string | null> {
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  const team = env.ACCESS_TEAM_DOMAIN;
  const admins = (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!token || !team || !env.ACCESS_AUD || !admins.length) return null;
  try {
    const { payload } = await jwtVerify(token, keysFor(env, team), { issuer: `https://${team}`, audience: env.ACCESS_AUD, algorithms: ['RS256'] });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    return admins.includes(email) ? email : null;
  } catch {
    return null;
  }
}

export type GameSetting = { gameId: string; enabled: boolean; updatedAt: string; updatedBy: string };

/** Every game the admin has switched (a game with no row is on). */
export async function gameSettings(db: D1Database): Promise<GameSetting[]> {
  const { results } = await db
    .prepare('SELECT game_id AS gameId, enabled, updated_at AS updatedAt, updated_by AS updatedBy FROM game_settings ORDER BY game_id')
    .all<{ gameId: string; enabled: number; updatedAt: string; updatedBy: string }>();
  return results.map((r) => ({ ...r, enabled: r.enabled === 1 }));
}

export async function gameIsOff(db: D1Database, gameId: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 FROM game_settings WHERE game_id = ? AND enabled = 0').bind(gameId).first()) !== null;
}

export async function setGame(db: D1Database, gameId: string, enabled: boolean, by: string): Promise<GameSetting> {
  const updatedAt = new Date().toISOString();
  await db
    .prepare(
      'INSERT INTO game_settings (game_id, enabled, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4) ' +
        'ON CONFLICT (game_id) DO UPDATE SET enabled = ?2, updated_at = ?3, updated_by = ?4',
    )
    .bind(gameId, enabled ? 1 : 0, updatedAt, by)
    .run();
  return { gameId, enabled, updatedAt, updatedBy: by };
}
