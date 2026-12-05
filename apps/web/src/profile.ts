'use client';
import type { AnswerMode, FillBlankOptions, LastCardVariant, MafiaOptions, NhieMode, TodMode } from '@cardtable/templates';
import { useEffect, useState } from 'react';

/**
 * Guest profile and remembered choices, kept on this device only (localStorage).
 * `id` is a random device id used for nearby presence/invites; it is not a secret and not an account.
 */
export type Profile = { id: string; name: string };
/** Game options a player can set before a game; see lobby/GameOptions. */
export type GameOpts = { rounds: number; decks: 1 | 2; /** Kaali Teeri partner cards; 0 = by player count. */ partners?: number; jd: { rounds: 'taash' | 'down' | 'downUp'; maxCards: number; scoring: 'taash' | 'tenPlusBid' }; /** Fill the Blank; `answers` = which answer cards (server snapshots the shared ones). */ fb?: FillBlankOptions & { answers?: AnswerMode }; /** Last Card variation. */ lc?: LastCardVariant; /** Truth or Dare mode. */ tod?: TodMode; /** Never Have I Ever deck. */ nhie?: NhieMode; /** Mafia role counts. */ mafia?: MafiaOptions };
export type Prefs = {
  /** Player chose "Play upright anyway": don't show the rotate prompt again. */
  upright?: boolean;
  /** Last game picked on the landing page. */
  lastGame?: string;
  /** Last Last Card variation picked (home sheet, create, pass-and-play). */
  lastCardVariant?: string;
  /** The first-visit "What should we call you?" sheet was shown (answered or skipped). */
  askedName?: boolean;
  /** Last pass-and-play setup. */
  local?: { game: string; players: number; names: string[]; opts: GameOpts };
  /** Last create-room options, per game id. */
  create?: Record<string, { opts: GameOpts; timer: string; plays: boolean }>;
  /** Show me to other Card Table users on the same network. Default on. */
  nearbyVisible?: boolean;
  /** How drunk the group is, 0–10, from the home page's first question; null = skipped. */
  drunk?: number | null;
  /** Dismissed the one-line "people on your network can see your name" note. */
  nearbyNoted?: boolean;
  [k: string]: unknown;
};

const PROFILE = 'cardtable.profile';
const PREFS = 'cardtable.prefs';
const EVENT = 'cardtable:storage';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode / storage blocked: the choice just isn't remembered.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function getProfile(): Profile {
  const p = read<Profile>(PROFILE);
  if (p?.id) return { id: p.id, name: typeof p.name === 'string' ? p.name : '' };
  const fresh = { id: crypto.randomUUID(), name: '' };
  write(PROFILE, fresh);
  return fresh;
}

export const setName = (name: string) => write(PROFILE, { ...getProfile(), name: name.trim().slice(0, 40) });

/** The admin key for editing the shared Fill the Blank cards (/admin), on this device only. Empty string = forgotten. */
const ADMIN_KEY = 'cardtable.adminKey';
export const getAdminKey = () => read<string>(ADMIN_KEY) ?? '';
export const setAdminKey = (k: string) => write(ADMIN_KEY, k);

/**
 * The "How drunk is the group?" question was answered or skipped in this tab (sessionStorage: asked again on the next
 * visit, since the answer changes through the night). Arriving by a join link also counts, so joiners are never asked.
 */
const DRUNK_ASKED = 'cardtable.drunkAsked';
export function drunkAsked(): boolean {
  try {
    return sessionStorage.getItem(DRUNK_ASKED) === '1';
  } catch {
    return true; // storage blocked: don't nag on every page load
  }
}
export function setDrunkAsked() {
  try {
    sessionStorage.setItem(DRUNK_ASKED, '1');
  } catch {
    // Storage blocked: nothing to remember.
  }
}

export const getPrefs = (): Prefs => read<Prefs>(PREFS) ?? {};
export const setPref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => write(PREFS, { ...getPrefs(), [k]: v });

/** Re-renders when the profile or prefs change in this tab or another one. Null until mounted (SSR-safe). */
function useStored<T>(get: () => T): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    const update = () => setV(get());
    update();
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, [get]);
  return v;
}

export const useProfile = () => useStored(getProfile);
export const usePrefs = () => useStored(getPrefs);
