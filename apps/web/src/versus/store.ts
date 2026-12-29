import type { VersusSummary } from '@cardtable/schema';
import type { SavedGame } from '../net/inProcess';

/** What this phone keeps of one challenge: who it is there, and the game in progress or the result to send. */
export type Local = {
  player: string;
  name: string;
  /** When the game was started (the timer runs from here, closed or not). */
  startedAt?: number;
  undos?: number;
  saved?: SavedGame;
  result?: VersusSummary;
};

const PREFIX = 'cardtable-versus:';

export function read(code: string): Local | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + code) ?? 'null') as Local | null;
  } catch {
    return null;
  }
}

export function write(code: string, value: Local) {
  try {
    localStorage.setItem(PREFIX + code, JSON.stringify(value));
  } catch {}
}

/** The challenges made or joined on this phone. */
export function codes(): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
  } catch {
    return [];
  }
}
