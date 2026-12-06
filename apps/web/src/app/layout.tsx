import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { InviteToast } from '../nearby/InviteToast';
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
      <body>
        {children}
        <InviteToast />
        <RegisterSW />
      </body>
    </html>
  );
}
