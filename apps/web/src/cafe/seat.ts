'use client';
import type { CafePublic, GuestClientMsg, GuestMsg, LoyaltyGain, Night, TableLook, TableSeat } from '@cardtable/schema';
import { useSyncExternalStore } from 'react';
import { saveSeat } from '../lobby/db';
import { SERVER_URL, WsTransport } from '../net/ws';
import { getProfile } from '../profile';

// This phone's place at a cafe's table, and the live link to it.
//
//   const { seat, table, online, over } = useTable();
//     seat    where this phone sits (kept on the phone, 12 hours at most); null = not at a table
//     table   the newest GuestMsg 'table' (code, phones, Wi-Fi, bill, offers…); null until the first one after a page load
//     online  the link is up; it comes back by itself after sleep or a change of network
//     going   on the way to another room of the table: this one's goodbye is no news
//     over    the table has just ended for this phone, and why; CafeShell shows it, closeOver() puts it away
//   sendTable(msg)          over the socket (dropped while offline; `solo` is sent again after every reconnect)
//   tableCall(path, body)   POST /tables/api/<path> as this phone, for things that must be checked or answered
//
// Every user of the hook on a page shares one socket. A phone without a seat opens none and asks for nothing.

export type Seat = { cafeId: string; tableId: string; label: string; phone: string; code: string; /** null = in none of the table's rooms. */ room: string | null; host: boolean; cafe: CafePublic; at: number };
type TableMsg = Extract<GuestMsg, { type: 'table' }>;
type Over = { why: Extract<GuestMsg, { type: 'over' }>['why']; label: string; cafe: string; loyalty?: LoyaltyGain; night?: Night };
type State = { seat: Seat | null; table: TableMsg | null; online: boolean; over: Over | null; going: boolean };

/** A cafe's look and a table seat last this long at most. */
export const VISIT_MS = 12 * 3_600_000;
const KEY = 'cardtable.table';
/** The cafe page or table QR last opened in this tab (look.ts). */
export const PAGE = 'cardtable.cafe';
const EVENT = 'cardtable:cafe';
const EMPTY: State = { seat: null, table: null, online: false, over: null, going: false };

/** `status` 0 = the server could not be reached. */
export class TableError extends Error {
  constructor(
    public status: number,
    message: string,
    public waitSeconds?: number,
  ) {
    super(message);
  }
}
/** The phone is at the table, but the host took it out of the room. */
export const isOut = (e: unknown) => e instanceof TableError && e.status === 410;
/** What to tell a guest when something failed for no reason of theirs. */
export const troubleText = (e: unknown) => (isOut(e) ? 'The host took you out of the game. To sit down again, scan the QR on your table and ask your friends for the table code.' : e instanceof TableError && e.status === 409 ? e.message : e instanceof TableError && e.status === 0 ? 'Could not reach the server. Check your internet and try again.' : 'That didn’t work. Try again, or ask a member of staff.');

async function post<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${SERVER_URL}/tables/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new TableError(0, 'offline');
  const r = (await res.json().catch(() => ({}))) as T & { error?: string; waitSeconds?: number };
  if (!res.ok) throw new TableError(res.status, r.error ?? `server error ${res.status}`, r.waitSeconds);
  return r;
}
/** `scan`: only when the code was just scanned, so it is counted (scan.ts). */
export const lookAtTable = (token: string, scan?: string) => {
  const phone = tableSeat()?.phone;
  return post<TableLook>('look', { token, ...(phone && { phone }), ...(scan && { scan }) });
};
export const openTable = (body: object) => post<TableSeat>('open', body);
export const joinTable = (body: object) => post<TableSeat>('join', body);
export async function tableCall<T>(path: string, body: object = {}): Promise<T> {
  const seat = tableSeat();
  if (!seat) throw new TableError(403, 'not at a table');
  return post<T>(path, { cafeId: seat.cafeId, phone: seat.phone, ...body });
}

/** Going to another page. Same page and hash (a new seat in the same room) needs a reload to start again. */
export const nav = {
  go(url: string, replace = false) {
    if (location.pathname + location.hash === url) location.reload();
    else if (replace) location.replace(url);
    else location.assign(url);
  },
};

// ---- The seat, as kept on the phone ----

let memo: { raw: string; seat: Seat } | null = null;
export function tableSeat(): Seat | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    if (memo?.raw !== raw) memo = { raw, seat: JSON.parse(raw) as Seat };
    return Date.now() - memo.seat.at < VISIT_MS ? memo.seat : null;
  } catch {
    return null;
  }
}

/** The seat or the cafe's look changed (look.ts listens too). */
export const changed = () => window.dispatchEvent(new Event(EVENT));
export function onCafeChange(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb); // another tab
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export function writeSeat(seat: Seat | null) {
  try {
    if (seat) localStorage.setItem(KEY, JSON.stringify(seat));
    else {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(PAGE); // leaving the table takes the cafe's look along
    }
  } catch {
    // Storage blocked: rooms can't work either, and the scan page has said so.
  }
  changed();
}

/** Sit down: remember the table, and the room seat that came with it, then go to the room. */
export async function sit(t: TableSeat, cafe: CafePublic) {
  if (t.room) await saveSeat({ code: t.room.code, name: getProfile().name, token: t.room.seatToken });
  writeSeat({ cafeId: t.cafeId, tableId: t.tableId, label: t.label, phone: t.phone, code: t.code, room: t.room?.code ?? null, host: !!t.room?.host, cafe, at: Date.now() });
  nav.go(t.room ? `/room#${t.room.code}` : '/', true); // home lists the rooms
}

/** To this phone's room, with a new seat in it: the room it knew may be over, or another one by now. `to`: another room of the table, a 'new' one, or 'none': out of the room and its game. */
export async function goToRoom(replace = false, to?: string) {
  set({ going: true });
  try {
    const { room } = await tableCall<Pick<TableSeat, 'room'>>('room', to ? { to } : {});
    if (room) await saveSeat({ code: room.code, name: getProfile().name, token: room.seatToken });
    const seat = tableSeat();
    if (seat) writeSeat({ ...seat, room: room?.code ?? null, host: !!room?.host });
    nav.go(room ? `/room#${room.code}` : '/', replace); // home lists the rooms
  } catch (e) {
    set({ going: false });
    throw e;
  }
}
/** The next room is on screen. */
export const arrived = () => set({ going: false });

export async function leaveTable() {
  await tableCall('leave').catch((e: TableError) => {
    if (e.status !== 403 && e.status !== 404) throw e; // those two: not at the table any more, which is what was asked
  });
  writeSeat(null);
}

// ---- The live link ----

let state = EMPTY;
const subs = new Set<() => void>();
let ws: WebSocket | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let attempt = 0;
let hiddenAt = 0;
/** The one-phone game being played. */
let solo: string | null = null;

const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  subs.forEach((cb) => cb());
};

function drop() {
  clearTimeout(timer);
  const old = ws;
  ws = null; // first, so its close is not taken for a lost connection
  if (!old) return;
  old.onopen = old.onmessage = null;
  old.close();
}

function connect() {
  drop();
  const { seat } = state;
  if (!seat) return;
  const s = new WebSocket(`${SERVER_URL.replace(/^http/, 'ws')}/tables/api/ws?cafe=${seat.cafeId}`);
  ws = s;
  s.onopen = () => {
    s.send(JSON.stringify({ type: 'hello', phone: seat.phone } satisfies GuestClientMsg));
    if (solo) s.send(JSON.stringify({ type: 'solo', game: solo } satisfies GuestClientMsg));
  };
  s.onmessage = (e) => {
    let m: GuestMsg;
    try {
      m = JSON.parse(String(e.data)) as GuestMsg;
    } catch {
      return;
    }
    if (m.type === 'table') {
      attempt = 0;
      set({ table: m, online: true });
    } else if (m.type === 'over') {
      const over = { why: m.why, label: state.table?.label ?? seat.label, cafe: seat.cafe.name, loyalty: m.loyalty, night: m.night };
      writeSeat(null);
      if (m.why !== 'left') set({ over });
    }
  };
  s.onclose = () => {
    if (ws !== s) return;
    ws = null;
    set({ online: false });
    timer = setTimeout(connect, WsTransport.delay(attempt++, Math.random));
  };
}

/** The seat on the phone changed (sat down, left, another tab): follow it. */
function sync() {
  const seat = tableSeat();
  const other = seat?.phone !== state.seat?.phone;
  if (seat === state.seat) return;
  set({ seat, ...(other && { table: null, online: false, ...(seat && { over: null }) }) });
  if (other) connect();
}

/** Back in front or on another network: the old socket may be dead without knowing it, so start a new one. */
function wake(e: Event) {
  if (document.visibilityState === 'hidden') return void (hiddenAt = Date.now());
  if (e.type === 'online' || !ws || Date.now() - hiddenAt > 5000) {
    attempt = 0;
    connect();
  }
}

/** Going to another page: the browser may keep this one, socket and all, for the Back button (see WsTransport.leave). */
function leave() {
  drop();
  set({ online: false });
}
const back = (e: PageTransitionEvent) => {
  if (e.persisted) connect();
};

let stopFollowing = () => {};
function subscribe(cb: () => void) {
  subs.add(cb);
  if (subs.size === 1) {
    state = { ...EMPTY, seat: tableSeat() };
    stopFollowing = onCafeChange(sync);
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    connect();
  }
  return () => {
    subs.delete(cb);
    if (subs.size) return;
    stopFollowing();
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', back);
    drop();
    state = EMPTY; // or the next screen's first frame shows a table that may be over
  };
}

export const useTable = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);
export const closeOver = () => set({ over: null });
export function sendTable(msg: GuestClientMsg) {
  if (msg.type === 'solo') solo = msg.game;
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}
