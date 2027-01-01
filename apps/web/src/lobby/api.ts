import type { CafeMembership } from '@cardtable/schema';
import { accessToken, isSignedIn, signOutLocal } from '../auth/auth';
import { SERVER_URL } from '../net/ws';
import { getProfile, setName, setPref } from '../profile';

const CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** Upper-cases and strips spaces/dashes; null unless it is 6 symbols of the room alphabet (no 0/O/1/I). */
export function normalizeCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return CODE.test(code) ? code : null;
}

/** Signed in: says who is asking, so an admin may host a game that is still in testing. */
const jsonHeaders = async () => {
  const token = await accessToken();
  return { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) };
};

/** POST /rooms: a registered game and its options; the server builds the definition (and snapshots Fill the Blank's shared cards). `turnSeconds` (5–3600) turns on the turn timer; `gmTimeoutSeconds` (0–3600, server default 60) = how long the GM may be gone before a vote. The GM then connects with hello{seatToken: gmToken}. */
export async function createRoom(
  game: string,
  options: unknown,
  name: string,
  plays: boolean,
  opts: { turnSeconds?: number; gmTimeoutSeconds?: number } = {},
  server = SERVER_URL,
): Promise<{ code: string; gmToken: string }> {
  const res = await fetch(`${server}/rooms`, { method: 'POST', headers: await jsonHeaders(), body: JSON.stringify({ game, options, name, plays, ...opts }) });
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
  const res = await fetch(`${server}/rooms/${code}/next`, { method: 'POST', headers: await jsonHeaders(), body: JSON.stringify({ gmToken, ...next }) }).catch(() => null);
  if (!res) throw new Error('Could not reach the server.');
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `server error ${res.status}`);
}

/** What this phone is in a room: `table` = at the cafe's table the room belongs to; null = not in it (any more). */
export type RoomRole = 'host' | 'player' | 'table' | null;
async function seatCall<T>(code: string, what: 'seat' | 'quit', seatToken: string): Promise<T> {
  const res = await fetch(`${SERVER_URL}/rooms/${code}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seatToken }) }).catch(() => null);
  if (!res) throw new Error('Could not reach the server.');
  const r = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(r.error ?? `server error ${res.status}`);
  return r;
}
export const roomRole = async (code: string, seatToken: string) => (await seatCall<{ role: RoomRole }>(code, 'seat', seatToken)).role;
/** The host closes the room for everyone; anyone else leaves it. */
export const quitRoom = (code: string, seatToken: string) => seatCall<{ ok: true }>(code, 'quit', seatToken);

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

/**
 * GET /games: the games hidden in /admin, kept in prefs (`offGames`) for screens and offline play. Offline: keeps the
 * last list. A signed-in admin also gets the ones in testing (`testingGames`), which stay hidden from everyone else.
 */
export async function refreshOffGames(server = SERVER_URL): Promise<void> {
  const r = (await fetch(`${server}/games`).then((res) => res.json(), () => null).catch(() => null)) as { off?: unknown; testing?: unknown } | null;
  if (!Array.isArray(r?.off)) return;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((g): g is string => typeof g === 'string') : []);
  const testing = ids(r.testing);
  const mine = testing.length && isSignedIn() && (await me(server))?.role === 'admin' ? testing : [];
  setPref('testingGames', mine); // first, so a game in testing never shows unmarked
  setPref('offGames', ids(r.off).filter((g) => !mine.includes(g)));
}

/** `live` = everyone; `testing` = only admins see and host it; `off` = nobody. */
export type Stage = 'live' | 'testing' | 'off';
export type GameSetting = { gameId: string; stage: Stage; updatedAt: string; updatedBy: string };
/** A game's go-live checklist: the ticked checks (admin/checklist.ts) and what testing found. */
export type GameChecks = { gameId: string; done: string[]; note: string; updatedAt: string; updatedBy: string };
export type PlayCount = { gameId: string; games: number; finished: number; rounds: number; players: number };
export type Period = 'week' | 'month' | 'all';
export type Stats = Record<Period, { accounts: number; games: PlayCount[] }>;

type Method = 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
/** /admin/api: the signed-in calls below, for admins (the server checks the role). */
export const adminApi = <T>(method: Method, path: string, body?: unknown, server = SERVER_URL) => userApi<T>(method, `/admin/api${path}`, body, server);

/** A call as the signed-in user: sends the token from the sign-in (auth/auth.ts); the server verifies it. */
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

export type Me = { id: string; /** Mobile number. */ phone: string; /** Null = not given yet (absent from an older server). */ name?: string | null; role: 'player' | 'admin'; /** Partner cafes this account works for (absent from an older server). */ cafes?: CafeMembership[] };
/** Who is signed in, by the server's reading of the token and the database; null when signed out or expired. */
export async function me(server = SERVER_URL): Promise<Me | null> {
  const token = await accessToken();
  if (!token) return null;
  const res = await fetch(`${server}/me`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (res?.status === 401) signOutLocal();
  return res?.ok ? ((await res.json()) as Me) : null;
}
/** Each cafe's address has its own storage: there, a signed-in player's name comes from the account instead of being asked again. */
export async function nameFromAccount(): Promise<void> {
  if (!isSignedIn() || getProfile().name) return;
  const name = (await me())?.name;
  if (name && !getProfile().name) setName(name);
}
