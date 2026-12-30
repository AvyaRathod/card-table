import type { Viewport } from 'next';
import type { ReactNode } from 'react';

/** The bar round the page in the work pages' own black (work.css), not the games' green. */
export const viewport: Viewport = { themeColor: '#15130f' };
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
