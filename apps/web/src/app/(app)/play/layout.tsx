import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** `/play?t=GAME`: the game itself. Its public page is /games/GAME, so this one stays out of search. */
export const metadata: Metadata = { robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
