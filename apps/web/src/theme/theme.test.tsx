import { contrast, mixHex, type Theme, Theme as ThemeSchema, themeProblems } from '@cardtable/schema';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveTheme, homeFor, LOOK_KEY, lookOf, setTheme } from './theme';
import { ThemeBoot } from './ThemeBoot';
import { ThemePreview } from './ThemePreview';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const pastel: Theme = {
  v: 1, page: '#fdf3f0', card: '#ffffff', text: '#4a2c3a', button: '#c2476b', accent: '#f7b5c4', table: '#cfe8dc', tableText: '#1f3a30',
  cardBack: '#c2476b', cardBackDetail: '#ffe3ea', cardBackPattern: 'lattice', font: 'poppins', corners: 'round', gameColours: 'cafe', poweredBy: true,
};
const neon: Theme = {
  v: 1, page: '#0b0b14', card: '#17172a', text: '#f2f2ff', button: '#ff2e93', accent: '#39ff14', table: '#1a0b3b', tableText: '#ffffff',
  cardBack: '#ff2e93', cardBackDetail: '#39ff14', cardBackPattern: 'logo', font: 'space-grotesk', corners: 'sharp', gameColours: 'own', poweredBy: true,
};
const LOGO = 'https://x.test/cafes/api/images/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
const html = document.documentElement;
/** What a reload does: run ThemeBoot's script on a page with nothing on it. */
const boot = () => {
  const { container } = render(<ThemeBoot />);
  new Function(container.querySelector('script')!.innerHTML)();
};
const clean = () => (html.removeAttribute('style'), Object.keys(html.dataset).forEach((k) => delete html.dataset[k]), document.head.replaceChildren());
beforeEach(() => history.replaceState(null, '', '/play')); // on / the look is taken off, see homeFor
afterEach(() => (cleanup(), clean(), localStorage.clear(), sessionStorage.clear()));

describe('deriveTheme', () => {
  it('keeps every pair of words and background readable, for any look that may be published', () => {
    // Fixed run of made-up looks: the same ones every time.
    let s = 7;
    const hex = () => `#${((s = (s * 48271) % 2147483647) % 0xffffff).toString(16).padStart(6, '0')}`;
    const looks = [pastel, neon];
    while (looks.length < 80) {
      const t = { ...neon, page: hex(), text: hex(), button: hex(), accent: hex(), table: hex(), tableText: hex(), cardBack: hex() };
      t.card = mixHex(t.page, hex(), 0.3);
      // What the editor offers: the nearest colour that passes.
      for (const p of themeProblems(t)) if (p.fix) t[p.field] = p.fix;
      if (!themeProblems(t).length) looks.push(t);
    }
    const bad: string[] = [];
    for (const t of looks) {
      const v = deriveTheme(t);
      const check = (ink: string, on: string[], min: number) => on.forEach((bg) => contrast(v[ink]!, v[bg]!) >= min || bad.push(`${ink} on ${bg} of ${JSON.stringify(t)}`));
      const page = ['--t-page', '--t-card', '--t-raise', '--t-raise-2'];
      const table = ['--t-table', '--t-table-2', '--t-table-3', '--t-table-edge'];
      check('--t-page-text', page, 4.5);
      check('--t-page-muted', page, 4.5);
      check('--t-table-text', table, 4.5);
      check('--t-table-muted', table.slice(0, 3), 4.5);
      check('--t-page-button', page.slice(0, 2), 3);
      for (const k of ['page-button', 'page-mark', 'page-good', 'table-button', 'table-mark', 'table-good', 'accent']) check(`--t-${k}-ink`, [`--t-${k}`], 4.3);
    }
    expect(bad).toEqual([]);
  });
});

describe('setTheme', () => {
  it('puts the look on <html>, a reload puts the same one on before paint, and null leaves nothing behind', () => {
    expect(ThemeSchema.parse(neon)).toEqual(neon);
    setTheme(neon, LOGO);
    const [style, data, head] = [html.getAttribute('style'), { ...html.dataset }, document.head.innerHTML];
    expect(style).toContain('--t-table: #1a0b3b');
    expect(data).toEqual({ cafe: 'own', back: 'logo', corners: 'sharp', font: 'space-grotesk' });
    expect(head).toContain('Space+Grotesk');
    clean();
    boot();
    expect([html.getAttribute('style'), { ...html.dataset }, document.head.innerHTML]).toEqual([style, data, head]);
    setTheme(null);
    expect([html.getAttribute('style') || null, { ...html.dataset }, document.head.innerHTML, sessionStorage.getItem(LOOK_KEY)]).toEqual([null, {}, '', null]);
  });

  it('loads no extra font for the app’s own, and draws a plain back when there is no logo', () => {
    setTheme({ ...neon, font: 'bricolage' }, null);
    expect(document.head.querySelector('link')).toBeNull();
    expect(html.dataset.back).toBe('plain');
  });

  it('a stored look with anything unexpected in it is not used at all', () => {
    const good = lookOf(neon, LOGO);
    const bad = [
      { ...good, vars: { ...good.vars, '--t-page': 'url(https://evil.test)' } },
      { ...good, vars: { ...good.vars, '--felt': '#000000' } },
      { ...good, vars: { ...good.vars, '--t-logo': 'url("https://evil.test/a.png")' } },
      { ...good, vars: { ...good.vars, '--t-logo': `url("${LOGO}"), url("https://evil.test")` } },
      { ...good, attrs: { ...good.attrs, font: 'comic' } },
      { attrs: good.attrs },
      'x',
    ];
    for (const look of bad) {
      sessionStorage.setItem(LOOK_KEY, JSON.stringify(look));
      boot();
      expect([html.getAttribute('style') || null, { ...html.dataset }, document.head.innerHTML], JSON.stringify(look).slice(0, 80)).toEqual([null, {}, '']);
    }
    sessionStorage.setItem(LOOK_KEY, '{broken');
    expect(boot).not.toThrow();
  });
});

it('the base address is Banter’s: a cafe page seen before is forgotten, unless a link inside it led here', () => {
  const O = 'https://x.test';
  const seen = () => (sessionStorage.setItem('cardtable.cafe', JSON.stringify({ cafe: { slug: 'hop-house' }, at: Date.now() })), sessionStorage.setItem(LOOK_KEY, '{}'));
  for (const from of ['', 'https://google.test/', `${O}/admin`, `${O}/about`]) {
    seen();
    expect(homeFor('/', from, O), from).toBeNull();
    expect([sessionStorage.getItem('cardtable.cafe'), sessionStorage.getItem(LOOK_KEY)], from).toEqual([null, null]);
  }
  seen();
  expect(homeFor('/play', '', O)).toBeNull();
  expect(homeFor('/', `${O}/play?t=trivia`, O)).toBe('/c#hop-house');
  expect(homeFor('/', `${O}/games/goose`, O, '?t=goose')).toBe('/c?t=goose#hop-house');
  // On a cafe's own address the home page is that cafe's, wherever the visit came from.
  expect(homeFor('/', '', O, '?t=goose', 'mine')).toBe('/c?t=goose#mine');
  expect(homeFor('/play', '', O, '', 'mine')).toBeNull();
  localStorage.setItem('cardtable.table', JSON.stringify({ at: Date.now() }));
  expect(homeFor('/', '', O)).toBeNull();
  expect(sessionStorage.getItem('cardtable.cafe')).not.toBeNull(); // at a table: the cafe stays
  localStorage.removeItem('cardtable.table');
  sessionStorage.clear();
});

describe('ThemePreview', () => {
  it('shows home, lobby and table in frames of their own, and leaves the page alone', () => {
    const before = html.outerHTML.length;
    const { container, rerender } = render(<ThemePreview theme={neon} logo={LOGO} name="Hop House" />);
    const frames = [...container.querySelectorAll('iframe')].map((f) => f.contentDocument!);
    expect(frames.map((d) => d.documentElement.dataset.cafe)).toEqual(['own', 'own', 'own']);
    expect(frames[0]!.body.textContent).toContain('Hop House');
    expect(frames[1]!.body.textContent).toContain('Start Hearts');
    expect(frames[2]!.body.querySelector('.hand-fan')).toBeTruthy();
    expect({ ...html.dataset }).toEqual({});
    expect(document.querySelector('.home, .play, .bt')).toBeNull();
    rerender(<ThemePreview theme={null} name="Hop House" />);
    expect(frames.map((d) => d.documentElement.dataset.cafe)).toEqual([undefined, undefined, undefined]);
    cleanup();
    expect(html.outerHTML.length).toBe(before);
  });
});
