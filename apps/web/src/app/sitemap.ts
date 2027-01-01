import { ALL_GAMES } from '@cardtable/templates';
import type { MetadataRoute } from 'next';
import { MARKETING_URL, SITE_URL } from '../net/server';
import { UPDATED } from '../seo/gamePages';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const at = (path: string) => ({ url: `${MARKETING_URL}${path}` });
  const games = ['/all-games', ...ALL_GAMES.map((g) => `/games/${g.id}`)].map((path) => ({ ...at(path), lastModified: UPDATED }));
  return [...['/', '/privacy'].map((path) => ({ url: `${SITE_URL}${path}` })), ...['/about', '/venues'].map(at), ...games];
}
