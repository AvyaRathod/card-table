import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** `/create?t=GAME`: opening a room. The game’s public page is /games/GAME, so this one stays out of search. */
export const metadata: Metadata = { robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
