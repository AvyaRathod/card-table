import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { InviteToast } from '../nearby/InviteToast';
import { CookieBanner } from '../consent/CookieBanner';
import { XpAward } from '../xp/XpAward';
import { RegisterSW } from './RegisterSW';
import './globals.css';

export const metadata: Metadata = {
  title: 'Card Table',
  description: 'A shared virtual card table for any game.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Card Table', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#2f6b4f' },
    { media: '(prefers-color-scheme: dark)', color: '#10261c' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700&display=swap" />
      </head>
      <body>
        {children}
        <InviteToast />
        <RegisterSW />
        <XpAward />
        <CookieBanner />
      </body>
    </html>
  );
}
