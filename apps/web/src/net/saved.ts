import { type GameId, gameById } from '@cardtable/templates';
import type { InProcessTransport, SavedGame } from './inProcess';

// Local games saved on this device (games registered with `saves`), one per game. Storage can throw or be full
// (private mode, blocked site data): the game still plays, it just isn't saved.

const key = (game: GameId) => `cardtable-saved:${game}`;

/** The saved game, if it was saved by this version of the game's rules (an older save is dropped). */
export function loadSaved(game: GameId): SavedGame | null {
  try {
    const d = JSON.parse(localStorage.getItem(key(game)) ?? 'null') as { version?: number; game?: SavedGame } | null;
    const g = d?.game;
    if (d?.version === gameById(game).version && g?.def?.id && g.now?.state?.zones && Array.isArray(g.undo) && g.initial) return g;
  } catch {}
  clearSaved(game);
  return null;
}

/** Save the game as it is now; a finished game is cleared instead. */
export function writeSaved(game: GameId, t: InProcessTransport) {
  const g = t.save();
  if (g.now.rs?.phase === 'over' || g.now.state.phase === 'ended') return clearSaved(game);
  try {
    localStorage.setItem(key(game), JSON.stringify({ version: gameById(game).version, game: g }));
  } catch {}
}

export function clearSaved(game: GameId) {
  try {
    localStorage.removeItem(key(game));
  } catch {}
}
