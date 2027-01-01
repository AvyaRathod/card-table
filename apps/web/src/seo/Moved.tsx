import { CAFE_DOMAIN, MARKETING_URL, SITE_URL } from '../net/server';

/**
 * First thing on every page. The Worker shows the same pages at every address, so each page sends people on to where it
 * belongs: the marketing site (`marketing`) to the bare domain, the app to its own address. The bare domain itself opens the
 * marketing site; with anything behind it (an old link to a game, the Play buttons' `/?play`) it opens the app. A cafe's address keeps both.
 */
export function Moved({ marketing }: { marketing?: boolean }) {
  if (!CAFE_DOMAIN) return null;
  const from = [marketing ? new URL(SITE_URL).host : CAFE_DOMAIN, `www.${CAFE_DOMAIN}`];
  const to = JSON.stringify(marketing ? MARKETING_URL : SITE_URL);
  const rest = 'location.pathname+location.search+location.hash';
  const go = marketing ? `${to}+${rest}` : `${rest}==='/'?${JSON.stringify(`${MARKETING_URL}/about`)}:${to}+${rest}`;
  return <script dangerouslySetInnerHTML={{ __html: `if(${JSON.stringify(from)}.includes(location.host))location.replace(${go})` }} />;
}
