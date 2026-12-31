'use client';
import { useEffect, useRef, useState } from 'react';

export type Part = readonly [id: string, label: string, sub?: boolean];

/** A public page's contents: jumps to each part and marks the one being read. The links work without JavaScript. */
export function Contents({ parts }: { parts: readonly Part[] }) {
  const [at, setAt] = useState(parts[0]![0]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const seen = new Set<string>();
    // The part under a line a quarter of the way down the screen; of two inside each other, the inner one.
    const o = new IntersectionObserver(
      (es) => {
        for (const e of es) e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id);
        const now = parts.findLast(([id]) => seen.has(id));
        if (now) setAt(now[0]);
      },
      { rootMargin: '-25% 0px -74% 0px' },
    );
    for (const [id] of parts) {
      const el = document.getElementById(id);
      if (el) o.observe(el);
    }
    return () => o.disconnect();
  }, [parts]);
  // The strip on a phone follows along sideways. Not scrollIntoView: that would also move the page.
  useEffect(() => {
    const ul = list.current;
    const a = ul?.querySelector<HTMLElement>('[aria-current]');
    if (ul && a) ul.scrollLeft = a.offsetLeft - (ul.clientWidth - a.offsetWidth) / 2;
  }, [at]);
  return (
    <nav className="gp-toc" aria-label="On this page">
      <strong>On this page</strong>
      <ul ref={list}>
        {parts.map(([id, label, sub]) => (
          <li key={id} className={sub ? 'sub' : undefined}>
            <a href={`#${id}`} aria-current={id === at ? 'true' : undefined}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
