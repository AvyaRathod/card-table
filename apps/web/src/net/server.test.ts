import { afterEach, expect, it, vi } from 'vitest';

/** The module as built for a site, opened at `url`. */
async function at(url: string, domain = 'games.test') {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://banter.games.test');
  vi.stubEnv('NEXT_PUBLIC_CAFE_DOMAIN', domain);
  vi.stubGlobal('location', new URL(url));
  return import('./server');
}
afterEach(() => (vi.unstubAllEnvs(), vi.unstubAllGlobals()));

it('a cafe’s address is its own: its page, its server and its codes', async () => {
  const app = await at('https://banter.games.test/partner');
  expect([app.SERVER_URL, app.cafeOfHost('banter.games.test'), app.cafeOfHost('games.test'), app.cafeOfHost('hop-house.evil.test')]).toEqual(['https://banter.games.test', null, null, null]);
  expect([app.cafeOrigin('hop-house'), app.cafeAddress('hop-house')]).toEqual(['https://hop-house.games.test', 'hop-house.games.test']);
  const cafe = await at('https://hop-house.games.test/t');
  expect([cafe.SERVER_URL, cafe.SITE_URL, cafe.cafeOfHost('hop-house.games.test')]).toEqual(['https://hop-house.games.test', 'https://banter.games.test', 'hop-house']);
});

it('without cafe addresses (the test site), cafes are at /SLUG', async () => {
  const s = await at('https://app.workers.test/partner', '');
  expect([s.cafeOfHost('a.workers.test'), s.cafeOrigin('hop-house'), s.cafeAddress('hop-house')]).toEqual([null, 'https://app.workers.test', 'app.workers.test/hop-house']);
});
