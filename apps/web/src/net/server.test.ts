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

it('the marketing site is the bare domain, and its forms go to the address it is on', async () => {
  const site = await at('https://games.test/about');
  expect([site.MARKETING_URL, site.SERVER_URL, site.SITE_URL]).toEqual(['https://games.test', 'https://games.test', 'https://banter.games.test']);
  expect((await at('https://app.workers.test/about', '')).MARKETING_URL).toBe('https://banter.games.test');
});

/** Where the first script on a page sends someone who opens `url`; null = they stay. */
async function sentTo(url: string, marketing: boolean) {
  await at(url);
  const { Moved } = await import('../seo/Moved');
  const replace = vi.fn();
  const { host, pathname, search, hash } = new URL(url);
  new Function('location', Moved({ marketing })!.props.dangerouslySetInnerHTML.__html)({ host, pathname, search, hash, replace });
  return replace.mock.calls[0]?.[0] ?? null;
}

it('each page sends people to the address it belongs to', async () => {
  expect(await sentTo('https://games.test/', false)).toBe('https://games.test/about');
  expect(await sentTo('https://www.games.test/', false)).toBe('https://games.test/about');
  expect(await sentTo('https://games.test/?play', false)).toBe('https://banter.games.test/?play');
  expect(await sentTo('https://games.test/join?c=ABCD#x', false)).toBe('https://banter.games.test/join?c=ABCD#x');
  expect(await sentTo('https://banter.games.test/', false)).toBeNull();
  expect(await sentTo('https://games.test/about', true)).toBeNull();
  expect(await sentTo('https://banter.games.test/games/goose?a=1#b', true)).toBe('https://games.test/games/goose?a=1#b');
  expect(await sentTo('https://www.games.test/venues', true)).toBe('https://games.test/venues');
  for (const marketing of [true, false]) expect(await sentTo('https://hop-house.games.test/', marketing)).toBeNull();
});
