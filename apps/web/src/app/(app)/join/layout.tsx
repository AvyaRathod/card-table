import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The link a host sends to a group chat: the preview is an invitation, not the home page's description.
const title = 'You’re invited to a game';
const description = 'Tap to join on your phone. No app, no account.';
export const metadata: Metadata = { title: `${title} | Card Table`, description, robots: { index: false }, openGraph: { title, description, images: ['/og/card-table.jpg'] } };

export default function JoinLayout({ children }: { children: ReactNode }) {
  return children;
}
