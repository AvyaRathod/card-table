'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export type Section<T extends string> = { title: string; items: [T, string][] };

/** The frame of the pages people work on (/admin, /partner): a menu down the side, or behind a Menu button on a phone, and the open screen beside it. */
export function Shell<T extends string>({ name, label, sections = [], at, onPick, top, foot, children }: { name: string; label?: string; sections?: Section<T>[]; at?: T; onPick?: (t: T) => void; top?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const title = sections.flatMap((s) => s.items).find(([t]) => t === at)?.[1];
  useEffect(() => {
    setOpen(false);
    main.current?.scrollTo?.(0, 0);
  }, [at]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [open]);
  return (
    <div className="wk ph-no-capture">
      <div className="wk-bar">
        <strong>{name}</strong>
        <button type="button" className="btn" aria-expanded={open} aria-controls="wk-menu" onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Menu'}
        </button>
      </div>
      <aside id="wk-menu" className={open ? 'wk-side open' : 'wk-side'}>
        <h1>{name}</h1>
        {top}
        {sections.length > 0 && (
          <div role="tablist" aria-orientation="vertical" aria-label={label}>
            {sections.map((s) => (
              <div key={s.title} role="presentation">
                <p aria-hidden="true">{s.title}</p>
                {s.items.map(([t, text]) => (
                  <button key={t} type="button" role="tab" aria-selected={at === t} onClick={() => (t === at ? setOpen(false) : onPick?.(t))}>
                    {text}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        {foot && <div className="wk-foot">{foot}</div>}
      </aside>
      <main className="home work" ref={main}>
        <h2 className="wk-title">{title ?? name}</h2>
        {children}
      </main>
    </div>
  );
}
