// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { ALL_GAMES } from '@cardtable/templates';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import GamePage, { generateMetadata } from '../app/(site)/games/[id]/page';
import { GET as llms } from '../app/llms.txt/route';
import sitemap from '../app/sitemap';
import { GAME_PAGES } from './gamePages';

afterEach(cleanup);
const words = (id: keyof typeof GAME_PAGES) => [...GAME_PAGES[id].also, ...GAME_PAGES[id].about, ...GAME_PAGES[id].faq.flat()].join(' ');
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('the games’ public pages', () => {
  it('no other maker’s brand name, on any page', () => {
    const brands = /othello|connect ?(4|four)|\buno\b|battleships?|guess who|monopoly|taboo|heads up|pictionary|cards against|dobble|spot it|hedbanz|skribbl|codenames|among us|cluedo|scrabble/i;
    for (const g of ALL_GAMES) expect(words(g.id).match(brands)?.[0], g.id).toBeUndefined();
  });

  it('every game has its own words: a full answer to “what is it”, and three questions nobody else has', () => {
    const seen = new Set<string>();
    for (const g of ALL_GAMES) {
      const p = GAME_PAGES[g.id];
      expect(p.about.join(' ').split(/\s+/).length, g.id).toBeGreaterThanOrEqual(75);
      expect(p.about[0], g.id).toContain(g.name.replace(/^The /, ''));
      expect(p.faq.length, g.id).toBeGreaterThanOrEqual(3);
      for (const t of [...p.about, ...p.faq.map(([q]) => q)]) expect(seen.has(t), t).toBe(false), seen.add(t);
    }
  });

  it('titles and descriptions are different everywhere and fit a search result; the picture exists', async () => {
    const titles = new Set<string>();
    for (const g of ALL_GAMES) {
      const m = await generateMetadata(params(g.id));
      const title = String(m.title);
      expect(titles.has(title), title).toBe(false);
      titles.add(title);
      expect(title.length, title).toBeLessThanOrEqual(60);
      expect(m.description!.length, m.description!).toBeLessThanOrEqual(160);
      expect(existsSync(resolve(import.meta.dirname, `../../public/og/${g.id}.png`)), g.id).toBe(true);
    }
  });

  it('a page shows its words and tells search engines the same facts', async () => {
    for (const g of ALL_GAMES) {
      const { container } = render(await GamePage(params(g.id)));
      expect(container.querySelectorAll('h1').length).toBe(1);
      expect(screen.getByRole('heading', { name: `What is ${g.name}?` })).toBeTruthy();
      for (const [q] of GAME_PAGES[g.id].faq) expect(screen.getByRole('heading', { name: q })).toBeTruthy();
      const data = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
      expect(data[0]).toMatchObject({ name: g.name, numberOfPlayers: { minValue: g.def.players.min, maxValue: g.def.players.max }, isAccessibleForFree: true });
      expect(data[1].mainEntity.map((x: { name: string; acceptedAnswer: { text: string } }) => [x.name, x.acceptedAnswer.text])).toEqual(GAME_PAGES[g.id].faq);
      expect(data[2].itemListElement.map((x: { name: string }) => x.name)).toEqual(['Card Table', 'Games', g.name]);
      // One way in: the app, with this game's sheet open. And every entry in the contents leads somewhere.
      expect([...container.querySelectorAll('a')].filter((a) => /play/i.test(a.textContent!) && !/^(#|\/games)/.test(a.getAttribute('href')!)).map((a) => a.getAttribute('href'))).toEqual([`/?t=${g.id}`]);
      const jumps = [...container.querySelectorAll('.gp-toc a')].map((a) => a.getAttribute('href')!);
      expect(jumps.length).toBeGreaterThanOrEqual(5);
      for (const j of jumps) expect(container.querySelectorAll(j).length, `${g.id} ${j}`).toBe(1);
      expect(container.querySelectorAll('.gp-cards img').length).toBe(container.querySelectorAll('.gp-cards a').length);
      cleanup();
    }
  });

  it('the sitemap and llms.txt list every game', async () => {
    const urls = sitemap().map((e) => e.url);
    const text = await llms().text();
    for (const g of ALL_GAMES) {
      expect(urls.some((u) => u.endsWith(`/games/${g.id}`)), g.id).toBe(true);
      expect(text).toContain(`/games/${g.id})`);
    }
    expect(urls.some((u) => u.endsWith('/all-games'))).toBe(true);
  });
});
