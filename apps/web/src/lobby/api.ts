import { accessToken, signOutLocal } from '../auth/auth';
import { SERVER_URL } from '../net/ws';
import { setPref } from '../profile';

const CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** Upper-cases and strips spaces/dashes; null unless it is 6 symbols of the room alphabet (no 0/O/1/I). */
export function normalizeCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return CODE.test(code) ? code : null;
}

/** POST /rooms: a registered game and its options; the server builds the definition (and snapshots Fill the Blank's shared cards). `turnSeconds` (5–3600) turns on the turn timer; `gmTimeoutSeconds` (0–3600, server default 60) = how long the GM may be gone before a vote. The GM then connects with hello{seatToken: gmToken}. */
export async function createRoom(
  game: string,
  options: unknown,
  name: string,
  plays: boolean,
  opts: { turnSeconds?: number; gmTimeoutSeconds?: number } = {},
  server = SERVER_URL,
): Promise<{ code: string; gmToken: string }> {
  const res = await fetch(`${server}/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game, options, name, plays, ...opts }) });
  const body = (await res.json().catch(() => ({}))) as { code?: string; gmToken?: string; error?: string };
  if (!res.ok || !body.code || !body.gmToken) throw new Error(body.error ?? `server error ${res.status}`);
  return { code: body.code, gmToken: body.gmToken };
}

/** POST /rooms for a game night: a room with no game yet; the host picks each one with `nextGame`. */
export async function createNight(name: string, server = SERVER_URL): Promise<{ code: string; gmToken: string }> {
  const res = await fetch(`${server}/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ night: true, name }) }).catch(() => null);
  if (!res) throw new Error('Could not reach the server.');
  const body = (await res.json().catch(() => ({}))) as { code?: string; gmToken?: string; error?: string };
  if (!res.ok || !body.code || !body.gmToken) throw new Error(body.error ?? `server error ${res.status}`);
  return { code: body.code, gmToken: body.gmToken };
}

/** POST /rooms/CODE/next: the host takes everyone back to the lobby, for the same game again or (`next`) another one. */
export async function nextGame(code: string, gmToken: string, next: { game?: string; options?: unknown; turnSeconds?: number } = {}, server = SERVER_URL): Promise<void> {
  const res = await fetch(`${server}/rooms/${code}/next`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gmToken, ...next }) }).catch(() => null);
  if (!res) throw new Error('Could not reach the server.');
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `server error ${res.status}`);
}

/** Link a friend opens to join. Hash, not a path segment: the static export can't serve dynamic routes. */
export const joinLink = (code: string, origin = location.origin) => `${origin}/join#${code}`;

export type SharedCard = { id: string; text: string };

/** The shared Fill the Blank answer cards (public, read only). */
export async function cardsApi(server = SERVER_URL): Promise<SharedCard[]> {
  const res = await fetch(`${server}/cards`);
  const r = (await res.json().catch(() => ({}))) as { cards?: SharedCard[]; error?: string };
  if (!res.ok || !r.cards) throw new Error(r.error ?? `server error ${res.status}`);
  return r.cards;
}

/** GET /games: the games switched off in /admin, kept in prefs (`offGames`) for screens and offline play. Offline: keeps the last list. */
export async function refreshOffGames(server = SERVER_URL): Promise<void> {
  const r = (await fetch(`${server}/games`).then((res) => res.json(), () => null).catch(() => null)) as { off?: unknown } | null;
  if (Array.isArray(r?.off)) setPref('offGames', r.off.filter((g): g is string => typeof g === 'string'));
}

export type GameSetting = { gameId: string; enabled: boolean; updatedAt: string; updatedBy: string };

type Method = 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
/** /admin/api: the signed-in calls below, for admins (the server checks the role). */
export const adminApi = <T>(method: Method, path: string, body?: unknown, server = SERVER_URL) => userApi<T>(method, `/admin/api${path}`, body, server);

/** A call as the signed-in user: sends the Supabase access token from the sign-in (auth/auth.ts); the server verifies it. */
export async function userApi<T>(method: Method, path: string, body?: unknown, server = SERVER_URL): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${server}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${(await accessToken()) ?? ''}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('Could not reach the server.');
  }
  const r = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 401) signOutLocal(); // expired or unknown: the page asks for a fresh sign-in
  if (!res.ok) throw new Error(r.error ?? `server error ${res.status}`);
  return r;
}

export type Me = { id: string; email: string; role: 'player' | 'admin' };
/** Who is signed in, by the server's reading of the token and the database; null when signed out or expired. */
export async function me(server = SERVER_URL): Promise<Me | null> {
  const token = await accessToken();
  if (!token) return null;
  const res = await fetch(`${server}/me`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (res?.status === 401) signOutLocal();
  return res?.ok ? ((await res.json()) as Me) : null;
}
