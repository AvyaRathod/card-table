import { type Game, LAST_CARD, findGame, linkOptions, optionsParam } from '@cardtable/templates';
import { type Prefs, getPrefs, setPref } from '../profile';

/**
 * Game setup on this device: what Create and pass-and-play start from (a shared link's options, else the options this
 * game was last played with here), and the links that carry options. Every path then resolves through the registry (resolveGame).
 */

type Input = Record<string, unknown>;
const isInput = (v: unknown): v is Input => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Options remembered for a game: the new `options`, or the old flat `opts` converted. */
export function rememberedInput(gameId: string, saved: { options?: unknown; opts?: unknown } | undefined): Input {
  if (isInput(saved?.options)) return saved.options;
  if (isInput(saved?.opts)) return findGame(gameId)?.game.legacyPrefs(saved.opts) ?? {};
  return {};
}

/** Where a setup starts: a link's options if it carries any (errors shown), else this device's last choice for the game. */
export function startingInput(gameId: string, where: 'create' | 'local', q: URLSearchParams, prefs: Prefs = getPrefs()): { input: Input; error: string | null } {
  const found = findGame(gameId);
  if (!found) return { input: {}, error: `Unknown game "${gameId}".` };
  const link = linkOptions(found.game, q);
  if (!link.ok) return { input: {}, error: link.error };
  // An old id in the link (e.g. t=last-card-stack) stands for options of this game.
  const asked = q.get('t');
  const alias = asked ? findGame(asked) : null;
  const fromLink = { ...(alias?.game.id === found.game.id ? alias.aliasOptions : {}), ...link.input };
  if (Object.keys(fromLink).length) return { input: fromLink, error: null };
  const saved = where === 'local' ? (prefs.local?.game === gameId ? prefs.local : prefs.create?.[gameId]) : prefs.create?.[gameId];
  const input = rememberedInput(gameId, saved);
  // Saved options this version no longer accepts (e.g. a range that shrank) are the device's own leftovers, not the
  // player's request: start from the defaults instead of blocking the game.
  return { input: found.game.parseOptions(input).ok ? input : {}, error: null };
}

/** A link to set up `game` with `options` (only non-default options are carried). */
export function setupLink(path: '/play' | '/create', game: Game, options: Input): string {
  const defaults = isInput(game.defaults) ? game.defaults : {};
  const changed = Object.fromEntries(Object.entries(options).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(defaults[k])));
  const q = new URLSearchParams({ t: game.id });
  if (Object.keys(changed).length) q.set('o', optionsParam(changed));
  return `${path}?${q}`;
}

/** The variation last picked for a game on this device (home sheet, Create, pass-and-play share it); '' = none yet. */
export function lastVariant(game: Game, prefs: Prefs = getPrefs()): string {
  const v = prefs.variants?.[game.id] ?? (game.id === LAST_CARD ? prefs.lastCardVariant : undefined); // shortcut: the one pref saved before per-game variations; drop once old devices have moved on
  return game.variants.some((x) => x.id === v) ? v! : '';
}
export const setLastVariant = (gameId: string, variant: string) => setPref('variants', { ...getPrefs().variants, [gameId]: variant });
