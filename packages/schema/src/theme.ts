import { z } from 'zod';

/** Lower case #rrggbb only: a cafe's colour is never anything a stylesheet could read as more than a colour. */
export const Hex = z.string().regex(/^#[0-9a-f]{6}$/, 'a colour like #1a2b3c');

/** A cafe's look. Everything else (hover, borders, muted text…) is worked out from it (apps/web/src/theme). No theme = Card Table's own look. */
export const Theme = z.strictObject({
  v: z.literal(1),
  /** Home, lobby and sheets: the page, the panels on it, and their text. */
  page: Hex,
  card: Hex,
  text: Hex,
  /** The main button, and highlights. */
  button: Hex,
  accent: Hex,
  /** The card table and the words on it. */
  table: Hex,
  tableText: Hex,
  cardBack: Hex,
  cardBackDetail: Hex,
  cardBackPattern: z.enum(['lattice', 'plain', 'logo']),
  font: z.enum(['bricolage', 'inter', 'poppins', 'playfair', 'space-grotesk']),
  corners: z.enum(['sharp', 'soft', 'round']),
  /** Party, quiz, bluff and stage games: their own colours, or the cafe's. */
  gameColours: z.enum(['own', 'cafe']),
  poweredBy: z.literal(true),
});
export type Theme = z.infer<typeof Theme>;
export type ThemeColour = { [K in keyof Theme]: Theme[K] extends `#${string}` ? K : string extends Theme[K] ? K : never }[keyof Theme];

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** `t` of the way from `a` to `b` (0 = a, 1 = b). */
export const mixHex = (a: string, b: string, t: number) => {
  const to = channels(b);
  return toHex(channels(a).map((v, i) => v + (to[i]! - v) * t));
};

const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** WCAG contrast ratio, 1 to 21. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** Black or white, whichever reads better on `bg`. */
export const inkOn = (bg: string) => (contrast('#ffffff', bg) >= contrast('#111111', bg) ? '#ffffff' : '#111111');

/** The colour nearest `hex` (towards black or white) with at least `min` contrast on every one of `on`; null = none. */
export function nearestReadable(hex: string, on: string[], min: number): string | null {
  for (let t = 0; t <= 1.0001; t += 0.05)
    for (const end of ['#000000', '#ffffff']) {
      const c = mixHex(hex, end, Math.min(t, 1));
      if (on.every((bg) => contrast(c, bg) >= min)) return c;
    }
  return null;
}

/** `fix`: the nearest value of `field` that passes, when there is one. */
export type ThemeProblem = { field: ThemeColour; text: string; fix: string | null };

/** Why this look can't be published (words too hard to read); empty = fine. Checked on the phone and again by the server. */
export function themeProblems(t: Theme): ThemeProblem[] {
  const rules: { field: ThemeColour; on: ThemeColour[]; min: number; text: string }[] = [
    { field: 'text', on: ['page', 'card'], min: 4.5, text: 'The text is hard to read on the page or on the panels.' },
    { field: 'tableText', on: ['table'], min: 4.5, text: 'The words on the card table are hard to read.' },
    { field: 'button', on: ['page', 'card'], min: 3, text: 'The button is hard to see on the page or on the panels.' },
    { field: 'cardBack', on: ['table'], min: 1.25, text: 'Face-down cards are hard to see on the card table.' },
  ];
  return rules.flatMap(({ field, on, min, text }) => (on.every((bg) => contrast(t[field], t[bg]) >= min) ? [] : [{ field, text, fix: nearestReadable(t[field], on.map((bg) => t[bg]), min) }]));
}
