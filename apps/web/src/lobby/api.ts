import type { GameDef } from '@cardtable/schema';
import { SERVER_URL } from '../net/ws';

const CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** Upper-cases and strips spaces/dashes; null unless it is 6 symbols of the room alphabet (no 0/O/1/I). */
export function normalizeCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return CODE.test(code) ? code : null;
}

/** POST /rooms. `turnSeconds` (5–3600) turns on the turn timer; `gmTimeoutSeconds` (0–3600, server default 60) = how long the GM may be gone before a vote. The GM then connects with hello{seatToken: gmToken}. */
export async function createRoom(
  def: GameDef,
  name: string,
  plays: boolean,
  opts: { turnSeconds?: number; gmTimeoutSeconds?: number } = {},
  server = SERVER_URL,
): Promise<{ code: string; gmToken: string }> {
  const res = await fetch(`${server}/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ def, name, plays, ...opts }) });
  const body = (await res.json().catch(() => ({}))) as { code?: string; gmToken?: string; error?: string };
  if (!res.ok || !body.code || !body.gmToken) throw new Error(body.error ?? `server error ${res.status}`);
  return { code: body.code, gmToken: body.gmToken };
}

/** Link a friend opens to join. Hash, not a path segment: the static export can't serve dynamic routes. */
export const joinLink = (code: string, origin = location.origin) => `${origin}/join#${code}`;
