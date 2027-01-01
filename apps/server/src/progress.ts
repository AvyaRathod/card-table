import { findGame, nameOfGame, xpFor } from '@cardtable/templates';
import type { Sql } from 'postgres';
import type { User } from './admin';
import { newToken } from './cafe-help';
import type { Fail } from './content';

// Player progress (finished games, XP) and friends, for the profile page (supabase/migrations/…_progress_friends.sql).

const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;

type Person = { id: string; name: string; xp: number };
export type Profile = {
  id: string;
  name: string;
  friendCode: string;
  xp: number;
  /** Per game: how often played and won (won counts only games that have winners). */
  games: { gameId: string; played: number; wins: number; competitive: boolean }[];
  recent: { id: string; gameId: string; won: boolean | null; players: number; xp: number; playedAt: Date }[];
  friends: Person[];
  /** Requests waiting for this user's answer, and the ones they sent. */
  incoming: Person[];
  outgoing: Person[];
  /** For each game with winners that this user has played: them and their friends, most wins first. */
  leaderboards: Record<string, { id: string; name: string; wins: number; played: number }[]>;
};

/**
 * Stores finished games sent by the phone (POST /me/results; its own record while signed out included, so a guest's XP joins the account).
 * The server works out each game's XP itself; an id already stored is skipped, so a retried upload counts once.
 * shortcut: results are what the phone reports (a client could claim wins); move to server-side results from the Room DO
 * if friends' leaderboards ever carry stakes.
 */
export async function addResults(sql: Sql, user: User, body: unknown): Promise<{ ok: true; added: number; xp: number } | Fail> {
  const list = (body as { results?: unknown } | null)?.results;
  if (!Array.isArray(list) || list.length > 500) return fail(400, 'send {results: [...]} (at most 500)');
  const now = Date.now();
  const rows = [];
  for (const r of list as Record<string, unknown>[]) {
    const at = typeof r?.playedAt === 'string' ? Date.parse(r.playedAt) : Number.NaN;
    // A game since taken out still counts: refusing it would hold up everything else the phone has to send.
    const gameId = typeof r?.gameId === 'string' && nameOfGame(r.gameId) !== null ? (findGame(r.gameId)?.game.id ?? r.gameId) : null;
    if (
      typeof r?.id !== 'string' || !UUID.test(r.id) || !gameId ||
      !(r.won === null || typeof r.won === 'boolean') ||
      !Number.isInteger(r.players) || (r.players as number) < 1 || (r.players as number) > 64 ||
      !(at > now - 365 * DAY && at < now + DAY)
    )
      return fail(400, 'a result needs id (uuid), gameId, won (true/false/null), players (1-64) and playedAt (within the last year)');
    const outcome = { won: r.won as boolean | null, players: r.players as number };
    rows.push({ id: r.id, user_id: user.id, game_id: gameId, won: outcome.won, players: outcome.players, xp: xpFor(outcome), played_at: new Date(at) });
  }
  const added = rows.length ? (await sql`INSERT INTO game_results ${sql(rows)} ON CONFLICT (id) DO NOTHING`).count : 0;
  const [t] = await sql<{ xp: number }[]>`SELECT COALESCE(SUM(xp), 0)::int AS xp FROM game_results WHERE user_id = ${user.id}::uuid`;
  return { ok: true, added, xp: t!.xp };
}

export async function setName(sql: Sql, user: User, body: unknown): Promise<{ ok: true } | Fail> {
  const name = (body as { name?: unknown } | null)?.name;
  if (typeof name !== 'string' || name.trim().length > 40) return fail(400, 'a name is at most 40 characters');
  await sql`UPDATE profiles SET display_name = ${name.trim() || null} WHERE id = ${user.id}::uuid`;
  return { ok: true };
}

// What friends see of each other: a name (never the email) and XP.
const PERSON = (sql: Sql) =>
  sql`p.id, COALESCE(p.display_name, 'Player') AS name, (SELECT COALESCE(SUM(xp), 0)::int FROM game_results g WHERE g.user_id = p.id) AS xp`;

export async function profile(sql: Sql, user: User): Promise<Profile> {
  const me = user.id;
  const [[row], games, recent, links] = await Promise.all([
    sql<{ name: string | null; friendCode: string; xp: number }[]>`
      SELECT display_name AS name, friend_code AS "friendCode", (SELECT COALESCE(SUM(xp), 0)::int FROM game_results WHERE user_id = ${me}::uuid) AS xp
      FROM profiles WHERE id = ${me}::uuid`,
    sql<Profile['games']>`
      SELECT game_id AS "gameId", COUNT(*)::int AS played, (COUNT(*) FILTER (WHERE won))::int AS wins, bool_or(won IS NOT NULL) AS competitive
      FROM game_results WHERE user_id = ${me}::uuid GROUP BY game_id ORDER BY played DESC, game_id`,
    sql<Profile['recent']>`
      SELECT id, game_id AS "gameId", won, players, xp, played_at AS "playedAt"
      FROM game_results WHERE user_id = ${me}::uuid ORDER BY played_at DESC LIMIT 20`,
    sql<(Person & { status: string; mine: boolean })[]>`
      SELECT ${PERSON(sql)}, f.status, f.requester = ${me}::uuid AS mine
      FROM friendships f JOIN profiles p ON p.id = CASE WHEN f.requester = ${me}::uuid THEN f.addressee ELSE f.requester END
      WHERE ${me}::uuid IN (f.requester, f.addressee) ORDER BY name`,
  ]);
  const person = ({ id, name, xp }: Person) => ({ id, name, xp });
  const friends = links.filter((l) => l.status === 'accepted').map(person);
  const competitive = games.filter((g) => g.competitive).map((g) => g.gameId);
  const ids = [me, ...friends.map((f) => f.id)];
  const board = competitive.length
    ? await sql<{ gameId: string; id: string; name: string; wins: number; played: number }[]>`
        SELECT g.game_id AS "gameId", p.id, COALESCE(p.display_name, 'Player') AS name,
          (COUNT(*) FILTER (WHERE g.won))::int AS wins, COUNT(*)::int AS played
        FROM game_results g JOIN profiles p ON p.id = g.user_id
        WHERE g.won IS NOT NULL AND g.user_id = ANY(${ids}::uuid[]) AND g.game_id = ANY(${competitive}::text[])
        GROUP BY g.game_id, p.id ORDER BY wins DESC, played DESC, name`
    : [];
  const leaderboards: Profile['leaderboards'] = {};
  for (const { gameId, ...entry } of board) (leaderboards[gameId] ??= []).push(entry);
  return {
    id: me,
    name: row?.name ?? '',
    friendCode: row?.friendCode ?? '',
    xp: row?.xp ?? 0,
    games,
    recent,
    friends,
    incoming: links.filter((l) => l.status === 'pending' && !l.mine).map(person),
    outgoing: links.filter((l) => l.status === 'pending' && l.mine).map(person),
    leaderboards,
  };
}

/** Add a friend by their code: a request they accept, or straight to friends if they had already asked you. */
export async function addFriend(sql: Sql, user: User, body: unknown): Promise<{ ok: true; status: 'pending' | 'accepted' } | Fail> {
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== 'string' || !/^[0-9a-f]{10}$/i.test(code.trim())) return fail(400, 'a friend code is 10 letters and numbers');
  const [them] = await sql<{ id: string }[]>`SELECT id FROM profiles WHERE friend_code = ${code.trim().toUpperCase()}`;
  if (!them) return fail(404, 'no one has that code');
  if (them.id === user.id) return fail(400, 'that is your own code');
  const accepted = await sql`UPDATE friendships SET status = 'accepted' WHERE requester = ${them.id}::uuid AND addressee = ${user.id}::uuid`;
  if (accepted.count) return { ok: true, status: 'accepted' };
  const [mine] = await sql<{ status: 'pending' | 'accepted' }[]>`
    INSERT INTO friendships (requester, addressee) VALUES (${user.id}::uuid, ${them.id}::uuid)
    ON CONFLICT (requester, addressee) DO UPDATE SET status = friendships.status RETURNING status`;
  return { ok: true, status: mine!.status };
}

/**
 * The secret for this player's friend QR, and how many friends they have (the page showing it asks every few seconds, and sees a new one that way).
 * It works until 10 minutes after the last ask. Not the friend code: that one is passed around, and only sends a request.
 */
export async function friendQr(sql: Sql, user: User): Promise<{ token: string; friends: number }> {
  const [row] = await sql<{ token: string; friends: number }[]>`
    UPDATE profiles SET friend_qr = CASE WHEN friend_qr_until > now() THEN friend_qr ELSE ${newToken()} END, friend_qr_until = now() + interval '10 minutes'
    WHERE id = ${user.id}::uuid
    RETURNING friend_qr AS token, (SELECT count(*)::int FROM friendships WHERE status = 'accepted' AND ${user.id}::uuid IN (requester, addressee)) AS friends`;
  return row!;
}

/** They scanned a friend QR: friends at once, as its owner chose to show it. */
export async function scanFriend(sql: Sql, user: User, body: unknown): Promise<{ ok: true; name: string } | Fail> {
  const token = (body as { token?: unknown } | null)?.token;
  const [them] = typeof token === 'string' ? await sql<{ id: string; name: string }[]>`SELECT id, COALESCE(display_name, 'Player') AS name FROM profiles WHERE friend_qr = ${token} AND friend_qr_until > now()` : [];
  if (!them) return fail(404, 'This QR code has run out. Ask your friend to open theirs again, then scan it.');
  if (them.id === user.id) return fail(400, 'This is your own QR code. Let a friend scan it.');
  const asked = await sql`
    UPDATE friendships SET status = 'accepted' WHERE (requester = ${user.id}::uuid AND addressee = ${them.id}::uuid) OR (requester = ${them.id}::uuid AND addressee = ${user.id}::uuid)`;
  if (!asked.count) await sql`INSERT INTO friendships (requester, addressee, status) VALUES (${user.id}::uuid, ${them.id}::uuid, 'accepted') ON CONFLICT (requester, addressee) DO UPDATE SET status = 'accepted'`;
  return { ok: true, name: them.name };
}

export async function acceptFriend(sql: Sql, user: User, id: string): Promise<{ ok: true } | Fail> {
  if (!UUID.test(id)) return fail(404, 'no such request');
  const r = await sql`UPDATE friendships SET status = 'accepted' WHERE requester = ${id}::uuid AND addressee = ${user.id}::uuid AND status = 'pending'`;
  return r.count ? { ok: true } : fail(404, 'no such request');
}

/** Unfriend, decline a request, or take back one you sent. */
export async function removeFriend(sql: Sql, user: User, id: string): Promise<{ ok: true } | Fail> {
  if (!UUID.test(id)) return fail(404, 'no such friend');
  const r = await sql`
    DELETE FROM friendships WHERE (requester = ${user.id}::uuid AND addressee = ${id}::uuid) OR (requester = ${id}::uuid AND addressee = ${user.id}::uuid)`;
  return r.count ? { ok: true } : fail(404, 'no such friend');
}
