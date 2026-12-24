import { ALL_GAMES } from '@cardtable/templates';
import type { MetadataRoute } from 'next';
import { SERVER_URL } from '../net/ws';

export const dynamic = 'force-static';

// The Worker serves the site and the API from one address, so SERVER_URL is the site's too.
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/about', '/venues', ...ALL_GAMES.map((g) => `/games/${g.id}`), '/privacy'].map((path) => ({ url: `${SERVER_URL}${path}` }));
}
