import type { MetadataRoute } from 'next';
import { SERVER_URL } from '../net/server';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: ['/admin', '/room', '/profile', '/signin', '/fixtures', '/partner', '/staff', '/invite', '/friend', '/t'] }, sitemap: `${SERVER_URL}/sitemap.xml` };
}
