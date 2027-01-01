/** The app's own address. Its own file, so a text page doesn't load the socket code and its checks. */
export const SITE_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:8787';
/** Every partner cafe has the address SLUG.CAFE_DOMAIN. Unset (the test site, local work): cafes are at /SLUG instead. */
export const CAFE_DOMAIN = process.env.NEXT_PUBLIC_CAFE_DOMAIN || null;

/** The marketing site: the bare domain. Where there is none (the test site, local work), the app's own address. */
export const MARKETING_URL = CAFE_DOMAIN ? `https://${CAFE_DOMAIN}` : SITE_URL;

/** The page's address, undefined while the site is built. Not `location`: the e2e tests load this file without a browser's types. */
const here = () => (globalThis as { location?: { host: string; origin: string } }).location;

/** The cafe whose own address `host` is; null on the app's. */
export function cafeOfHost(host: string): string | null {
  if (!CAFE_DOMAIN || host === new URL(SITE_URL).host || !host.endsWith(`.${CAFE_DOMAIN}`)) return null;
  return host.slice(0, -CAFE_DOMAIN.length - 1);
}
/** What a cafe's links and QR codes start with. */
export const cafeOrigin = (slug: string) => (CAFE_DOMAIN ? `${new URL(SITE_URL).protocol}//${slug}.${CAFE_DOMAIN}` : here()!.origin);
/** A cafe's page, as people read it. */
export const cafeAddress = (slug: string) => (CAFE_DOMAIN ? `${slug}.${CAFE_DOMAIN}` : `${here()!.host}/${slug}`);

/** Where the game server answers: the address the page is on. A cafe's address and the marketing site are their own, so a visit there stays there. */
export const SERVER_URL = cafeOfHost(here()?.host ?? '') || here()?.origin === MARKETING_URL ? here()!.origin : SITE_URL;
