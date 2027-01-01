'use client';
import { usePathname } from 'next/navigation';

/** The links at the top of every page. A narrow phone has no room for the cafes one: it is in the footer too. */
export function Nav() {
  const path = usePathname();
  const to = (href: string) => ({ href, 'aria-current': path === href ? ('page' as const) : undefined });
  return (
    <nav aria-label="Site">
      <a {...to('/all-games')}>Games</a>
      <a {...to('/venues')} className="cafes">
        For cafes<span>&nbsp;and bars</span>
      </a>
      <a className="button small" href="/?play">
        Play
      </a>
    </nav>
  );
}
