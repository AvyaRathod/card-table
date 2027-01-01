import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { MARKETING_URL } from '../../net/server';
import { robots } from '../../seo/live';
import { Moved } from '../../seo/Moved';
import { Nav } from '../../site/Nav';
import '../../fonts/bricolage.css';
import '../../site/site.css';

/**
 * The marketing site (/about, /all-games, /games, /venues), at the bare domain: its own root layout and styles, so nothing here can change a game screen, nor the
 * other way round. Its code lives in src/site; site.test.ts keeps the two apart. The app is ../(app).
 */
export const metadata: Metadata = {
  metadataBase: new URL(MARKETING_URL),
  robots,
  openGraph: { siteName: 'Banter', type: 'website', images: [{ url: '/og/banter.jpg', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#d5f25b' };

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <Moved marketing />
      </head>
      <body>
        <header className="top band">
          <a className="brand" href="/about">
            Unserious Games
          </a>
          <Nav />
        </header>
        <main>{children}</main>
        <footer className="foot band">
          <p className="brand">Unserious Games</p>
          <nav aria-label="More">
            <a href="/?play">Play</a>
            <a href="/all-games">Games</a>
            <a href="/about">About</a>
            <a href="/venues">For cafes and bars</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </footer>
      </body>
    </html>
  );
}
