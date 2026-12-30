'use client';
import { type ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDismiss } from '../dismiss';

/** Paper on the screen, with a bar to print it. It sits beside the app in <body>, so printing can leave everything else out (partner.css). */
export function PrintSheet({ label, hint, print = 'Print', ready = true, onClose, children }: { label: string; hint: ReactNode; print?: string; ready?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useDismiss(onClose);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const behind = [...document.body.children].filter((e): e is HTMLElement => e !== box.current && e instanceof HTMLElement && !e.inert);
    behind.forEach((e) => (e.inert = true));
    box.current?.focus();
    return () => {
      behind.forEach((e) => (e.inert = false));
      from?.focus();
    };
  }, []);
  return createPortal(
    <div className="qr-print ph-no-capture" role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}>
      <div className="qr-print-bar">
        <p>{hint}</p>
        <button type="button" className="btn" onClick={onClose}>
          Back
        </button>
        <button type="button" className="btn primary-btn" disabled={!ready} onClick={() => window.print()}>
          {print}
        </button>
      </div>
      {children}
    </div>,
    document.body,
  );
}
