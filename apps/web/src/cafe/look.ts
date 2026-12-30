'use client';
import type { CafePublic } from '@cardtable/schema';
import { useSyncExternalStore } from 'react';
import { SERVER_URL } from '../net/ws';
import { getPrefs } from '../profile';
import { PAGE, VISIT_MS, changed, onCafeChange, tableSeat, writeSeat } from './seat';

// Whose look this phone wears, and whose games it lists: the cafe of its table, else (on the room page) the room's cafe,
// else a cafe page opened in this tab in the last 12 hours, else nobody's. The base address forgets that last one (homeFor in theme.ts).

/** This tab's room and its cafe, null = asked, none: {code, cafe}. */
const ROOM = 'cardtable.roomCafe';

const memo: Record<string, { raw: string; value: unknown }> = {};
/** Parsed once for each text, so React gets the same object until it changes. */
function read<T>(store: () => Storage, key: string): T | null {
  try {
    const raw = store().getItem(key);
    if (!raw) return null;
    if (memo[key]?.raw !== raw) memo[key] = { raw, value: JSON.parse(raw) };
    return memo[key]!.value as T;
  } catch {
    return null;
  }
}
function write(store: () => Storage, key: string, value: unknown) {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the look isn't remembered.
  }
  changed();
}
const session = () => sessionStorage;

/** Kept under PAGE. */
type PageCafe = { cafe: CafePublic; at: number };
const pageCafe = () => {
  const p = read<PageCafe>(session, PAGE);
  return p && Date.now() - p.at < VISIT_MS ? p : null;
};
const roomCafe = (code: string | null) => {
  const r = read<{ code: string; cafe: CafePublic | null }>(session, ROOM);
  return r && r.code === code ? r : null;
};
const onRoomPage = () => (/^\/room\/?$/.test(location.pathname) ? location.hash.slice(1).toUpperCase() : null);

export const getCafe = (): CafePublic | null => tableSeat()?.cafe ?? roomCafe(onRoomPage())?.cafe ?? pageCafe()?.cafe ?? null;
/** The cafe whose look and games this phone has now; null for everyone else, and until mounted. */
export const useCafe = () => useSyncExternalStore(onCafeChange, getCafe, () => null);

/** A cafe's page or table QR was opened. Sitting at another cafe's table wins. */
export function rememberCafe(cafe: CafePublic) {
  const seat = tableSeat();
  if (!seat || seat.cafeId === cafe.id) write(session, PAGE, { cafe, at: Date.now() });
}
export const forgetCafe = () => write(session, PAGE, null);

/** The newest look and games of the cafe this phone is at; a cafe that is gone or paused is let go. No cafe: asks nothing. */
export async function refreshCafe(server = SERVER_URL) {
  const seat = tableSeat();
  const id = seat?.cafeId ?? pageCafe()?.cafe.id;
  if (!id) return;
  const res = await fetch(`${server}/cafes/api/by-id/${id}`).catch(() => null);
  if (res?.status === 404 && !seat) return forgetCafe();
  const cafe = res?.ok ? ((await res.json().catch(() => null)) as CafePublic | null) : null;
  if (!cafe?.games) return;
  // Read again: the guest may have left, or sat down, while we asked.
  const now = tableSeat();
  const page = pageCafe();
  if (now?.cafeId === id) writeSeat({ ...now, cafe });
  else if (page?.cafe.id === id) write(session, PAGE, { ...page, cafe });
}

/** Room `code` is a table's (known), or may be (`cafe` left out: ask). Keeps its look on the room page. */
export async function lookOfRoom(code: string, cafe?: CafePublic, server = SERVER_URL) {
  if (cafe) return write(session, ROOM, { code, cafe });
  if (roomCafe(code)) return;
  const res = await fetch(`${server}/cafes/api/of-room/${code}`).catch(() => null);
  const r = res?.ok ? ((await res.json().catch(() => null)) as { cafe?: CafePublic | null } | null) : null;
  if (r) write(session, ROOM, { code, cafe: r.cafe ?? null });
}

/**
 * Whose question packs this page may use. An online room gets a cafe's own packs only if it is that cafe's room: the
 * server refuses them in any other.
 */
export function packsCafe(): string | null {
  const room = onRoomPage() ?? (/^\/create\/?$/.test(location.pathname) ? (new URLSearchParams(location.search).get('room') ?? '') : null);
  if (room === null) return getCafe()?.id ?? null;
  const seat = tableSeat();
  return seat?.room === room ? seat.cafeId : (roomCafe(room)?.cafe?.id ?? null);
}

/** Games not to offer here: switched off everywhere, or hidden by the cafe. */
export const offGames = (): string[] => [...(getPrefs().offGames ?? []), ...(getCafe()?.games.hidden ?? [])];

export const imageUrl = (id: string) => `${SERVER_URL}/cafes/api/images/${id}`;
