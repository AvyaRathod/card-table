import { ALL_GAMES, type GameId, resolveGame } from '@cardtable/templates';
import { GAME_UI } from '../games/registry';
import { getPrefs } from '../profile';
import { startingInput } from './config';
import { getContent } from './content';

export type Pick = { game: GameId; options: unknown; turnSeconds?: number };

/**
 * A random online game that `players` people can start right now, with the options it was last played with here. Prefers
 * one not in `played` (game names, e.g. tonight's), and never `current` again unless nothing else fits.
 */
export function randomGame(players: number, played: readonly string[] = [], current?: string, random = Math.random): Pick | null {
  const off = getPrefs().offGames ?? [];
  const n = Math.max(2, players); // alone in the room: friends are still on their way
  const fit = ALL_GAMES.flatMap((g) => {
    if (!g.online || off.includes(g.id)) return [];
    const { input } = startingInput(g.id, 'create', new URLSearchParams());
    const r = resolveGame(g.id, input, 'online', getContent());
    if (!r.ok || GAME_UI[g.id].blocked(input, null) || n < r.def.players.min || n > r.def.players.max) return [];
    return [{ game: g.id, options: r.options, name: r.def.name }];
  });
  const other = fit.filter((g) => g.game !== current);
  const pool = [other.filter((g) => !played.includes(g.name)), other, fit].find((p) => p.length);
  const g = pool?.[Math.floor(random() * pool.length)];
  return g ? { game: g.game, options: g.options } : null;
}

/** One online game, ready to start for `players` people with the options it was last played with here; null if it can't start. */
export function readyGame(id: GameId, players: number): Pick | null {
  if (getPrefs().offGames?.includes(id)) return null;
  const g = ALL_GAMES.find((x) => x.id === id);
  if (!g?.online) return null;
  const { input } = startingInput(id, 'create', new URLSearchParams());
  const r = resolveGame(id, input, 'online', getContent());
  const n = Math.max(2, players);
  if (!r.ok || GAME_UI[id].blocked(input, null) || n < r.def.players.min || n > r.def.players.max) return null;
  return { game: id, options: r.options };
}
