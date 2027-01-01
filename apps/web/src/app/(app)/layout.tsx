import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { InviteToast } from '../../nearby/InviteToast';
import { CookieBanner } from '../../consent/CookieBanner';
import { XpAward } from '../../xp/XpAward';
import { SERVER_URL } from '../../net/server';
import { RegisterSW } from './RegisterSW';
import './globals.css';
import './refresh.css';
import './bluff.css';
import './ballot.css';
import './imposter.css';
import './race.css';
import './bagh.css';
import './reversi.css';
import './mansion.css';
import './latrunculi.css';
import './krieg.css';
import './night.css';
import './result.css';
import './cafe.css';
import './partner.css';
import './staff.css';
import './offers.css';
import './bills.css';
import './loyalty.css';
import './work.css';
import './buttons.css';
import { CafeShell } from '../../cafe/CafeShell';
import { ThemeMode } from '../../theme/ThemeMode';
import { robots } from '../../seo/live';
import { Moved } from '../../seo/Moved';
import { ThemeBoot } from '../../theme/ThemeBoot';

const description = 'Card games and party games with friends, everyone on their own phone. Free, no app to install, no account needed.';
export const metadata: Metadata = {
  metadataBase: new URL(SERVER_URL), // the Worker serves the site and the API from one address
  robots,
  title: 'Card Table: play card and party games online with friends',
  description,
  openGraph: { siteName: 'Card Table', type: 'website', title: 'Card Table', description, images: [{ url: '/og/card-table.jpg', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image' },
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Card Table', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eef1ea' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1a17' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The remembered cafe look is put on <html> before React starts (ThemeBoot).
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700&display=swap" />
      </head>
      <body>
        <Moved />
        <ThemeBoot />
        <ThemeMode />
        <CafeShell>{children}</CafeShell>
        <InviteToast />
        <RegisterSW />
        <XpAward />
        <CookieBanner />
      </body>
    </html>
  );
}
