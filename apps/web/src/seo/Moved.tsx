import { CAFE_DOMAIN, SITE_URL } from '../net/server';

/** First thing on every page: the bare domain and www show the same pages, so they send people on to the app's address. */
export function Moved() {
  if (!CAFE_DOMAIN) return null;
  return <script dangerouslySetInnerHTML={{ __html: `if(${JSON.stringify([CAFE_DOMAIN, `www.${CAFE_DOMAIN}`])}.includes(location.host))location.replace(${JSON.stringify(SITE_URL)}+location.pathname+location.search+location.hash)` }} />;
}
