import { contrast, inkOn, mixHex, nearestReadable, type Theme } from '@cardtable/schema';

/** A cafe's look, ready to put on a page: `attrs` become data-* on <html>, `vars` its --t-* variables. theme.css does the rest. */
export type Look = { attrs: Record<string, string>; vars: Record<string, string> };

/** Read before the first paint by ThemeBoot. */
export const LOOK_KEY = 'cardtable.look';

const TEXT = 4.5;
const readable = (hex: string, on: string[], min = TEXT) => nearestReadable(hex, on, min) ?? inkOn(on[0]!);

/** Lighter or darker only as far as `min` contrast needs, keeping the hue strong: a pastel gets deeper, where mixing in black makes it muddy. */
function vivid(hex: string, on: string[], min = TEXT) {
  if (on.every((bg) => contrast(hex, bg) >= min)) return hex;
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [hi, lo] = [Math.max(...c), Math.min(...c)];
  const l = (hi + lo) / 2;
  const at = (to: number) => {
    // The same mix of channels, stretched round the new lightness; never garish.
    const strength = hi === lo ? 0 : Math.min((hi - lo) / (1 - Math.abs(2 * l - 1)), 0.6) * (1 - Math.abs(2 * to - 1));
    return `#${c.map((v) => Math.round((hi === lo ? to : to + ((v - l) / (hi - lo)) * strength) * 255).toString(16).padStart(2, '0')).join('')}`;
  };
  for (let step = 0.02; step <= 1; step += 0.02)
    for (const to of [l - step, l + step]) if (to >= 0 && to <= 1 && on.every((bg) => contrast(at(to), bg) >= min)) return at(to);
  return readable(hex, on, min);
}
/** "r, g, b", for the see-through layers in the stylesheets. */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');

/** Shades of `bg` that `text` stays readable on. `away` is the end (black or white) that never makes the text harder to read. */
function shades(bg: string, text: string) {
  const away = contrast(text, '#000000') > contrast(bg, '#000000') ? '#000000' : '#ffffff';
  const back = (t: number) => mixHex(bg, away, t);
  const lift = (t: number) => (contrast(text, mixHex(bg, text, t)) >= TEXT ? mixHex(bg, text, t) : back(t));
  return { away, back, lift };
}

/** What one kind of screen (the page, or the card table) needs besides its surfaces. */
function inks(prefix: string, text: string, surfaces: string[], button: string, accent: string) {
  const muted = [0.35, 0.25, 0.15].map((t) => mixHex(text, surfaces[0]!, t)).find((c) => surfaces.every((s) => contrast(c, s) >= TEXT)) ?? text;
  const press = vivid(button, surfaces, 3);
  const mark = vivid(accent, surfaces);
  const good = readable('#4fc983', surfaces);
  return {
    [`${prefix}-text`]: text,
    [`${prefix}-muted`]: muted,
    [`${prefix}-line`]: mixHex(surfaces[0]!, text, 0.24),
    [`${prefix}-button`]: press,
    [`${prefix}-button-ink`]: inkOn(press),
    [`${prefix}-mark`]: mark,
    [`${prefix}-mark-ink`]: inkOn(mark),
    [`${prefix}-halo`]: rgb(mark),
    [`${prefix}-good`]: good,
    [`${prefix}-good-ink`]: inkOn(good),
    [`${prefix}-red`]: readable('#ff6b6b', surfaces),
  };
}

/** Every variable a cafe's look needs. The only place shades are worked out; every pair of words and background stays readable. */
export function deriveTheme(t: Theme): Record<string, string> {
  const page = shades(t.page, t.text);
  const card = shades(t.card, t.text);
  const table = shades(t.table, t.tableText);
  const raise = card.lift(0.06);
  const raise2 = card.lift(0.12);
  const tableEdge = table.back(0.4);
  const table2 = table.back(0.18);
  const table3 = table.back(0.3);
  const gold = readable(t.accent, ['#0c2118', '#1f1a00'], 5);
  return {
    '--t-page': t.page,
    '--t-card': t.card,
    '--t-raise': raise,
    '--t-raise-2': raise2,
    ...inks('--t-page', t.text, [t.page, t.card, raise, raise2], t.button, t.accent),
    '--t-page-shade': rgb(page.away),
    '--t-page-tint': rgb(t.text),
    '--t-page-scheme': page.away === '#000000' ? 'dark' : 'light',
    '--t-accent': t.accent,
    '--t-accent-ink': inkOn(t.accent),
    '--t-table': t.table,
    '--t-table-2': table2,
    '--t-table-3': table3,
    '--t-table-edge': tableEdge,
    ...inks('--t-table', t.tableText, [t.table, table2, table3], t.button, t.accent),
    '--t-table-shade': rgb(table.away),
    '--t-table-tint': rgb(t.tableText),
    '--t-table-scheme': table.away === '#000000' ? 'dark' : 'light',
    '--t-gold': gold,
    '--t-back': t.cardBack,
    '--t-back-2': mixHex(t.cardBack, t.cardBackDetail, 0.08),
    '--t-back-detail': t.cardBackDetail,
    '--t-back-line': rgb(t.cardBackDetail),
  };
}

export function lookOf(t: Theme, logo?: string | null): Look {
  const back = t.cardBackPattern === 'logo' && !logo ? 'plain' : t.cardBackPattern;
  return {
    attrs: { cafe: t.gameColours, back, corners: t.corners, font: t.font },
    vars: { ...deriveTheme(t), ...(back === 'logo' && { '--t-logo': `url("${logo}")` }) },
  };
}

/**
 * Put a look on a page (`root` is its <html>), or take it off (null). A look with anything unexpected in it is not used at all.
 * ThemeBoot also runs this one's source text before the first paint, so it uses nothing from outside itself.
 */
export function applyLook(root: HTMLElement, look: Look | null): void {
  const doc = root.ownerDocument;
  const attrs: Record<string, string[]> = {
    cafe: ['own', 'cafe'],
    back: ['lattice', 'plain', 'logo'],
    corners: ['sharp', 'soft', 'round'],
    font: ['bricolage', 'inter', 'poppins', 'playfair', 'space-grotesk'],
  };
  const colour = /^(#[0-9a-f]{6}|\d{1,3}, \d{1,3}, \d{1,3}|light|dark)$/;
  const picture = /^url\("(((https?:\/\/[\w.:-]+)?\/cafes\/api\/images\/[\w-]+)|(blob:https?:\/\/[\w.:/-]+)|(data:image\/(png|jpeg|webp);base64,[\w+/=]+))"\)$/;
  for (const a of Object.keys(attrs)) root.removeAttribute('data-' + a);
  for (const name of Array.from(root.style)) if (name.startsWith('--t-')) root.style.removeProperty(name);
  doc.querySelectorAll('[data-cafe-look]').forEach((e) => e.remove());
  if (!look) return;
  const vars = Object.entries(look.vars);
  if (!Object.keys(attrs).every((a) => attrs[a]!.includes(look.attrs[a]!))) return;
  if (!vars.every(([name, v]) => (name === '--t-logo' ? picture.test(v) : /^--t-[a-z0-9-]+$/.test(name) && colour.test(v)))) return;
  for (const a of Object.keys(attrs)) root.setAttribute('data-' + a, look.attrs[a]!);
  for (const [name, v] of vars) root.style.setProperty(name, v);
  // The phone's status bar takes the first theme-color that fits.
  const bar = doc.createElement('meta');
  bar.name = 'theme-color';
  bar.content = look.vars['--t-page']!;
  bar.setAttribute('data-cafe-look', '');
  doc.head.prepend(bar);
  // Bricolage is on every page already; the others load only for a cafe that uses them.
  const family = ({ inter: 'Inter', poppins: 'Poppins', playfair: 'Playfair+Display', 'space-grotesk': 'Space+Grotesk' } as Record<string, string>)[look.attrs.font!];
  if (!family) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=' + family + ':wght@500;700&display=swap';
  link.setAttribute('data-cafe-look', '');
  doc.head.append(link);
}

/**
 * The base address is always Banter's own. Opened from outside (typed, bookmark, app icon), it forgets the cafe page seen
 * before in this tab; reached by a link inside a cafe's pages ("All games"), it answers with the cafe's page to go to instead
 * (and keeps `search`, the game to open).
 * `own`: the cafe whose own address this is; its page is the home page there.
 * A phone sitting at a cafe's table keeps the cafe. ThemeBoot runs its source text, so it uses nothing from outside itself.
 */
export function homeFor(path: string, from: string, origin: string, search = '', own: string | null = null): string | null {
  if (path !== '/') return null;
  const seat = JSON.parse(localStorage.getItem('cardtable.table') || 'null');
  if (seat && Date.now() - seat.at < 12 * 3600000) return null;
  if (own) return '/c' + search + '#' + own;
  const page = JSON.parse(sessionStorage.getItem('cardtable.cafe') || 'null');
  const inside = from.startsWith(origin + '/') && !/^\/(admin|partner|staff|invite|about|venues)?(\/|$)/.test(from.slice(origin.length));
  if (page && inside) return '/c' + search + '#' + page.cafe.slug;
  sessionStorage.removeItem('cardtable.cafe');
  sessionStorage.removeItem('cardtable.look');
  return null;
}

/** Pages people work on keep Banter's own look, so every cafe's team sees the same screens. */
export const WORK = /^\/(admin|partner|staff|invite)(\/|$)/;

/** Put a cafe's look on the whole app, or (null) go back to Banter's own. `logo`: image address, for card backs. Remembered in this tab. */
export function setTheme(theme: Theme | null, logo?: string | null): void {
  const look = theme && lookOf(theme, logo);
  applyLook(document.documentElement, look);
  try {
    if (look) sessionStorage.setItem(LOOK_KEY, JSON.stringify(look));
    else sessionStorage.removeItem(LOOK_KEY);
  } catch {
    // Storage full or blocked: the look still applies until the page is closed.
  }
}
