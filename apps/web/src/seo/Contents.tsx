'use client';
import { useEffect, useRef, useState } from 'react';

export type Part = readonly [id: string, label: string, sub?: boolean];

/** A public page's contents: jumps to each part and marks the one being read. The links work without JavaScript. */
export function Contents({ parts }: { parts: readonly Part[] }) {
  const [at, setAt] = useState(parts[0]![0]);
  const list = useRef<HTMLUListElement>(null);
  const held = useRef(false);
  useEffect(() => {
    const mark = () => {
      if (held.current) return;
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      // The last heading above a line a quarter of the way down the screen. A short last part never gets that high: at the end it is the one.
      const now = end ? parts.at(-1)! : (parts.findLast(([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= innerHeight / 4) ?? parts[0]!);
      setAt(now[0]);
    };
    // What was clicked stays marked, wherever the page could scroll to, until the reader moves on.
    const free = () => void (held.current = false);
    const moves = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
    mark();
    addEventListener('scroll', mark, { passive: true });
    for (const m of moves) addEventListener(m, free, { passive: true });
    return () => {
      removeEventListener('scroll', mark);
      for (const m of moves) removeEventListener(m, free);
    };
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
            <a href={`#${id}`} aria-current={id === at ? 'true' : undefined} onClick={() => ((held.current = true), setAt(id))}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
