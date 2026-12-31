import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SERVER_URL } from '../../net/ws';
import '../../site/site.css';

/**
 * The marketing site (/about, /venues): its own root layout and styles, so nothing here can change a game screen, nor the
 * other way round. Its code lives in src/site; site.test.ts keeps the two apart. The app is ../(app).
 */
export const metadata: Metadata = {
  metadataBase: new URL(SERVER_URL),
  openGraph: { siteName: 'Card Table', type: 'website', images: [{ url: '/og/card-table.jpg', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#d5f25b' };

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700&display=swap" />
      </head>
      <body>
        <header className="top band">
          <a className="brand" href="/about">
            Card Table
          </a>
          <nav aria-label="Site">
            <a href="/venues">For cafes and bars</a>
            <a className="button small" href="/">
              Play
            </a>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="foot band">
          <p className="brand">Card Table</p>
          <nav aria-label="More">
            <a href="/">Play</a>
            <a href="/how-to-play">How to play</a>
            <a href="/about">About</a>
            <a href="/venues">For cafes and bars</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </footer>
      </body>
    </html>
  );
}
