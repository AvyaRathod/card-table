'use client';
import type { Snapshot } from '@cardtable/schema';
import { type Outcome, gameOfDef, xpFor } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { track } from './analytics';
import { isSignedIn } from './auth/auth';
import { experienceAllowed, onConsent } from './consent/consent';
import { userApi } from './lobby/api';
import { newId } from './profile';

/**
 * Experience on this device. Every finished game is kept here as a result until it reaches the signed-in account
 * (POST /me/results, which works out the XP again and skips ids it already has): a guest's games wait here until
 * they sign up or sign in, then join that account's XP. XP only ever goes up.
 */
export type GameResult = Outcome & { id: string; gameId: string; playedAt: string; xp: number };
type Stored = {
  /** Finished games not yet stored on the account. */
  pending: GameResult[];
  /** The account's XP as the server last said (signed in only). */
  accountXp?: number;
  /** Keys of games already counted on this device, so a reload of a finished game doesn't count it twice. */
  seen: string[];
  /** When this device first saw each recent game being played (by game key, ms). */
  started?: Record<string, number>;
};

const KEY = 'cardtable.progress';
const EVENT = 'cardtable:progress';
/** shortcut: a guest's record keeps its last 1000 games (and their XP); sign-in empties it. */
const MAX_PENDING = 1000;
/** A game that ends without a winner (the host ended it, or it never has one) earns XP only if it lasted this long. */
export const MIN_PLAY_MS = 2 * 60_000;

/**
 * Signed out without the cookie banner's "experience" choice: XP is not kept on this phone, only for this visit
 * (sessionStorage: it survives a reload, so a finished game is not counted twice, and goes when the tab closes).
 * Signed in, results stay here only until the account has them.
 */
const store = () => (isSignedIn() || experienceAllowed() ? localStorage : sessionStorage);

function read(): Stored {
  try {
    const s = JSON.parse(store().getItem(KEY) ?? 'null') as Stored | null;
    return { pending: s?.pending ?? [], accountXp: s?.accountXp, seen: s?.seen ?? [], started: s?.started };
  } catch {
    return { pending: [], seen: [] };
  }
}
function write(s: Stored) {
  try {
    store().setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked: this game's XP is not kept.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** On a new cookie choice: experience allowed keeps this visit's XP; declined forgets a signed-out visitor's XP. */
if (typeof window !== 'undefined')
  onConsent((e) => {
    if (isSignedIn() || (e as CustomEvent).detail === 'open') return;
    try {
      const visit = sessionStorage.getItem(KEY);
      if (!experienceAllowed()) localStorage.removeItem(KEY);
      else if (visit) {
        localStorage.setItem(KEY, visit);
        sessionStorage.removeItem(KEY);
      }
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  });

/** XP to show: the account's (when signed in) plus every game still waiting here. */
export function totalXp(s = read()): number {
  return (isSignedIn() ? (s.accountXp ?? 0) : 0) + s.pending.reduce((n, r) => n + r.xp, 0);
}

export type Award = { result: GameResult; before: number; after: number };
const AWARD = 'cardtable:award';

/**
 * Counts a finished game once (by `key`), shows the end-of-game XP award, and sends it to the account when signed in.
 * Returns null if this game was already counted on this device.
 */
export function recordGame(key: string, gameId: string, outcome: Outcome, startedAt?: number): GameResult | null {
  const s = read();
  if (s.seen.includes(key)) return null;
  const result: GameResult = { id: newId(), gameId, ...outcome, playedAt: new Date().toISOString(), xp: xpFor(outcome) };
  const before = totalXp(s);
  write({ ...s, pending: [...s.pending, result].slice(-MAX_PENDING), seen: [...s.seen, key].slice(-50) });
  track('game_finished', { game_id: gameId, won: outcome.won, players: outcome.players, xp: result.xp, signed_in: isSignedIn(), minutes: startedAt ? Math.round((Date.now() - startedAt) / 60_000) : null });
  window.dispatchEvent(new CustomEvent<Award>(AWARD, { detail: { result, before, after: before + result.xp } }));
  void sync();
  return result;
}

/** The deck commitment is unique per game; a game without one falls back to its definition and last event. */
const gameKey = (snap: Snapshot) => snap.deckHash ?? `${snap.def.id}:${snap.seq}`;

/** Remembers when a game was first seen being played here, so ending it straight away earns nothing. True the first time. */
export function noteStarted(snap: Snapshot): boolean {
  const s = read();
  const key = gameKey(snap);
  if (s.started?.[key]) return false;
  write({ ...s, started: Object.fromEntries([...Object.entries(s.started ?? {}), [key, Date.now()]].slice(-20)) });
  return true;
}

/**
 * A finished game as seat `me` played it: a win if the rules name `me` among the winners (`won` overrides, for games
 * that decide it on screen, like Solitaire), not counted for a seat that doesn't play (a host who only runs it).
 */
export function recordFinished(snap: Snapshot, me: string, won?: boolean): GameResult | null {
  const seat = snap.seats.find((s) => s.id === me);
  const game = gameOfDef(snap.def.id);
  if (!seat?.plays || !game) return null;
  const winners = snap.rules?.winners ?? [];
  const startedAt = read().started?.[gameKey(snap)];
  if (won === undefined && !winners.length && startedAt && Date.now() - startedAt < MIN_PLAY_MS) return null;
  return recordGame(`${gameKey(snap)}:${me}`, game.id, { won: won ?? (winners.length ? winners.includes(me) : null), players: snap.seats.filter((s) => s.plays).length }, startedAt);
}

let syncing: Promise<void> | null = null;
/** Sends waiting games to the signed-in account; they stay here if that fails (offline), for the next try. */
export function sync(): Promise<void> {
  if (!isSignedIn()) return Promise.resolve();
  return (syncing ??= (async () => {
    try {
      const sent = read().pending;
      const r = await userApi<{ xp: number }>('POST', '/me/results', { results: sent });
      const done = new Set(sent.map((x) => x.id));
      const now = read();
      write({ ...now, pending: now.pending.filter((x) => !done.has(x.id)), accountXp: r.xp });
    } catch {
      // Offline, or the sign-in ran out: try again later.
    } finally {
      syncing = null;
    }
  })());
}

/** The server's latest total (from the profile page). */
export const setAccountXp = (xp: number) => write({ ...read(), accountXp: xp });

/** Forget the account's number on sign-out; a guest's own games stay. */
export const clearAccountXp = () => write({ ...read(), accountXp: undefined });

/** Re-renders with the XP to show. Null until mounted (SSR-safe). */
export function useXp(): number | null {
  const [xp, setXp] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setXp(totalXp());
    update();
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => (window.removeEventListener(EVENT, update), window.removeEventListener('storage', update));
  }, []);
  return xp;
}

/** Calls `on` for each game counted on this device from now on. */
export function onAward(on: (a: Award) => void): () => void {
  const h = (e: Event) => on((e as CustomEvent<Award>).detail);
  window.addEventListener(AWARD, h);
  return () => window.removeEventListener(AWARD, h);
}
