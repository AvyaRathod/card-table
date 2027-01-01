import { type JSONWebKeySet, type JWTPayload, type JWTVerifyGetKey, createLocalJWKSet, createRemoteJWKSet, jwtVerify } from 'jose';
import type { Sql } from 'postgres';
import type { Env } from './index';

let remote: { url: string; keys: JWTVerifyGetKey } | null = null;
const keysFor = (env: Env, url: string): JWTVerifyGetKey => {
  if (env.NEON_AUTH_JWKS) return createLocalJWKSet(JSON.parse(env.NEON_AUTH_JWKS) as JSONWebKeySet);
  if (remote?.url !== url) remote = { url, keys: createRemoteJWKSet(new URL(`${url}/.well-known/jwks.json`)) };
  return remote.keys;
};

export type Role = 'player' | 'admin';
export type User = { id: string; email: string; role: Role };

/**
 * The signed-in user, or null. The web app signs in through login.ts and sends Neon Auth's token as `Authorization: Bearer`;
 * this checks the signature (the published keys), who it is from and for (our Neon branch) and expiry, then finds the
 * profile, which holds the role (every sign-up is a player; admins are promoted in SQL). Fails closed when any of it is missing.
 */
export async function currentUser(req: Request, env: Env, db: () => Sql): Promise<User | null> {
  const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
  const url = env.NEON_AUTH_URL?.replace(/\/+$/, '');
  if (!token || !url) return null;
  const from = new URL(url).origin;
  let claims: JWTPayload;
  try {
    claims = (await jwtVerify(token, keysFor(env, url), { issuer: from, audience: from, algorithms: ['EdDSA'] })).payload;
  } catch {
    return null;
  }
  const { sub, email, emailVerified } = claims;
  if (typeof sub !== 'string') return null;
  const [row] = await db()<Row[]>`SELECT id, email, role FROM profiles WHERE auth_id = ${sub}::uuid`;
  const found = row ?? (emailVerified === true && typeof email === 'string' ? await claimProfile(db(), sub, email) : null);
  return found ? { id: found.id, email: found.email ?? '', role: found.role } : null;
}

type Row = { id: string; email: string | null; role: Role };
/** First time here: the profile with this email address (from before Neon), or a new one. Only for a confirmed address: a profile may be an admin's or a cafe owner's. */
async function claimProfile(sql: Sql, authId: string, email: string): Promise<Row | null> {
  const [row] = await sql<Row[]>`
    INSERT INTO profiles (id, auth_id, email) VALUES (${authId}::uuid, ${authId}::uuid, ${email})
    ON CONFLICT (lower(email)) DO UPDATE SET auth_id = excluded.auth_id RETURNING id, email, role`;
  return row ?? null;
}

/** Where a game is in its life. `testing`: only admins can see and host it (others join by the room's link). `off`: nobody. */
export const STAGES = ['live', 'testing', 'off'] as const;
export type Stage = (typeof STAGES)[number];
export type GameSetting = { gameId: string; stage: Stage; updatedAt: Date; updatedBy: string };

const setting = (sql: Sql) => sql`game_id AS "gameId", CASE WHEN enabled THEN 'live' WHEN testing THEN 'testing' ELSE 'off' END AS stage, updated_at AS "updatedAt", updated_by AS "updatedBy"`;

/** Every game the admin has changed (a game with no row is live). */
export async function gameSettings(sql: Sql): Promise<GameSetting[]> {
  return sql<GameSetting[]>`SELECT ${setting(sql)} FROM game_settings ORDER BY game_id`;
}

export async function gameStage(sql: Sql, gameId: string): Promise<Stage> {
  const [row] = await sql<GameSetting[]>`SELECT ${setting(sql)} FROM game_settings WHERE game_id = ${gameId}`;
  return row?.stage ?? 'live';
}

export async function setGame(sql: Sql, gameId: string, stage: Stage, by: string): Promise<GameSetting> {
  const [row] = await sql<GameSetting[]>`
    INSERT INTO game_settings (game_id, enabled, testing, updated_at, updated_by) VALUES (${gameId}, ${stage === 'live'}, ${stage === 'testing'}, now(), ${by})
    ON CONFLICT (game_id) DO UPDATE SET enabled = excluded.enabled, testing = excluded.testing, updated_at = excluded.updated_at, updated_by = excluded.updated_by
    RETURNING ${setting(sql)}`;
  return row!;
}

/** The go-live checklist of a game: the ids ticked (the web app's admin/checklist.ts holds the list) and what testing found. */
export type GameChecks = { gameId: string; done: string[]; note: string; updatedAt: Date; updatedBy: string };
const checks = (sql: Sql) => sql`game_id AS "gameId", done, note, updated_at AS "updatedAt", updated_by AS "updatedBy"`;

/** Every game with something ticked or noted. */
export const gameChecks = (sql: Sql): Promise<GameChecks[]> => sql<GameChecks[]>`SELECT ${checks(sql)} FROM game_checks ORDER BY game_id`;

/** One tick or the note, never the whole row: two admins ticking at once must not undo each other. */
export type ChecksEdit = { item: string; done: boolean } | { note: string };
export function parseChecksEdit(body: unknown): ChecksEdit | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.note === 'string' && b.note.length <= 2000) return { note: b.note.trim() };
  if (typeof b.item === 'string' && /^[a-z-]{1,32}$/.test(b.item) && typeof b.done === 'boolean') return { item: b.item, done: b.done };
  return null;
}

export async function editChecks(sql: Sql, gameId: string, edit: ChecksEdit, by: string): Promise<GameChecks> {
  const [row] = await ('note' in edit
    ? sql<GameChecks[]>`
        INSERT INTO game_checks (game_id, note, updated_by) VALUES (${gameId}, ${edit.note}, ${by})
        ON CONFLICT (game_id) DO UPDATE SET note = excluded.note, updated_at = now(), updated_by = excluded.updated_by
        RETURNING ${checks(sql)}`
    : sql<GameChecks[]>`
        INSERT INTO game_checks (game_id, done, updated_by) VALUES (${gameId}, ${edit.done ? [edit.item] : []}::text[], ${by})
        ON CONFLICT (game_id) DO UPDATE SET done = array_remove(game_checks.done, ${edit.item}::text) || excluded.done, updated_at = now(), updated_by = excluded.updated_by
        RETURNING ${checks(sql)}`);
  return row!;
}

/** A game in an online room, as counted for the admin. `rounds` so far, the one being played included. */
export type Play = { id: string; gameId: string; players: number; rounds: number; startedAt: number; /** The partner cafe whose table it was played at. */ cafeId?: string };

/** Save a play's count so far. Each save carries the whole row, so one that got lost is made good by the next. */
export async function savePlay(sql: Sql, p: Play, ended: boolean): Promise<void> {
  await sql`
    INSERT INTO game_plays (id, game_id, players, rounds, started_at, ended_at, cafe_id)
    VALUES (${p.id}, ${p.gameId}, ${p.players}, ${p.rounds}, ${new Date(p.startedAt)}, ${ended ? new Date() : null}, ${p.cafeId ?? null})
    ON CONFLICT (id) DO UPDATE SET rounds = greatest(game_plays.rounds, excluded.rounds), ended_at = coalesce(game_plays.ended_at, excluded.ended_at)`;
}

/** Counts over a time: `players` adds up the seats of every game, so one person in two games counts twice. */
export type PlayCount = { gameId: string; games: number; finished: number; rounds: number; players: number };
export type Stats = Record<'week' | 'month' | 'all', { accounts: number; games: PlayCount[] }>;

/** What was played in online rooms, and accounts made, in the last 7 days, the last 30 and ever; most played first. */
export async function stats(sql: Sql): Promise<Stats> {
  const since = async (days: number | null) => {
    const from = days === null ? new Date(0) : new Date(Date.now() - days * 86_400_000);
    const [games, accounts] = await Promise.all([
      sql<PlayCount[]>`
        SELECT game_id AS "gameId", count(*)::int AS games, count(ended_at)::int AS finished, sum(rounds)::int AS rounds, sum(players)::int AS players
        FROM game_plays WHERE started_at >= ${from} GROUP BY game_id ORDER BY games DESC, game_id`,
      sql<{ n: number }[]>`SELECT count(*)::int AS n FROM profiles WHERE created_at >= ${from}`,
    ]);
    return { accounts: accounts[0]!.n, games: [...games] };
  };
  const [week, month, all] = await Promise.all([since(7), since(30), since(null)]);
  return { week, month, all };
}
