'use client';
import { useEffect, useState } from 'react';

/**
 * Guest profile and remembered choices, kept on this device only (localStorage).
 * `id` is a random device id used for nearby presence/invites; it is not a secret and not an account.
 */
export type Profile = { id: string; name: string };
/** A game's options as saved: validated by the game registry when read (lobby/config). */
export type SavedOptions = Record<string, unknown>;
export type Prefs = {
  /** Player chose "Play upright anyway": don't show the rotate prompt again. */
  upright?: boolean;
  /** Last game picked on the landing page. */
  lastGame?: string;
  /** Last variation picked per game (home sheet, create, pass-and-play). */
  variants?: Record<string, string>;
  /** Before per-game variations: Last Card's (still read). */
  lastCardVariant?: string;
  /** The first-visit "What should we call you?" sheet was shown (answered or skipped). */
  askedName?: boolean;
  /** Last pass-and-play setup. */
  local?: { game: string; players: number; names: string[]; options?: SavedOptions; /** before the registry */ opts?: unknown };
  /** Last create-room options, per game id. */
  create?: Record<string, { options?: SavedOptions; /** before the registry */ opts?: unknown; timer: string; plays: boolean }>;
  /** Show me to other Card Table users on the same network. Default on. */
  nearbyVisible?: boolean;
  /** Host: seat people who ask to join without asking. Default on. */
  autoAccept?: boolean;
  /** How drunk the group is, 0–10, from the home page's first question; null = skipped. */
  drunk?: number | null;
  /** Games switched off in /admin, as last loaded (GET /games); kept so offline play respects them too. */
  offGames?: string[];
  /** Games in testing, for a signed-in admin only (not in `offGames` then). */
  testingGames?: string[];
  /** Dismissed the one-line "people on your network can see your name" note. */
  nearbyNoted?: boolean;
  /** Home page: light or dark (unset = follow the phone). */
  theme?: 'light' | 'dark';
  /** The online room this phone was last seated in, so the home page can lead back to it. */
  lastRoom?: { code: string; at: number };
  /** Home page group-size filter; null = all games. */
  players?: number | null;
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

/** A random v4 UUID. crypto.randomUUID exists only in secure contexts (https or localhost), so a phone on a LAN http address needs this. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function getProfile(): Profile {
  const p = read<Profile>(PROFILE);
  if (p?.id) return { id: p.id, name: typeof p.name === 'string' ? p.name : '' };
  const fresh = { id: newId(), name: '' };
  write(PROFILE, fresh);
  return fresh;
}

export const setName = (name: string) => write(PROFILE, { ...getProfile(), name: name.trim().slice(0, 40) });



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
