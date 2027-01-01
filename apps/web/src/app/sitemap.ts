import { ALL_GAMES } from '@cardtable/templates';
import type { MetadataRoute } from 'next';
import { SERVER_URL } from '../net/server';
import { UPDATED } from '../seo/gamePages';

export const dynamic = 'force-static';

// The Worker serves the site and the API from one address, so SERVER_URL is the site's too.
export default function sitemap(): MetadataRoute.Sitemap {
  const at = (path: string) => ({ url: `${SERVER_URL}${path}` });
  const games = ['/all-games', ...ALL_GAMES.map((g) => `/games/${g.id}`)].map((path) => ({ ...at(path), lastModified: UPDATED }));
  return [...['/', '/about', '/venues', '/privacy'].map(at), ...games];
}
