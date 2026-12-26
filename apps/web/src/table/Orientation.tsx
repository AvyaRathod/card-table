'use client';
// Trick games: bidding and picks are laid out for an upright phone, the tricks for a phone on its side.
import { useEffect, useState } from 'react';
import { getPrefs, setPref } from '../profile';

/** 'landscape' = tricks are being played, 'portrait' = bidding / picking, null = leave the phone as it is. */
export type Want = 'landscape' | 'portrait' | null;

const PHONE_UPRIGHT = '(orientation: portrait) and (max-width: 600px)';
const PHONE_SIDEWAYS = '(orientation: landscape) and (max-height: 560px)';

function useMedia(query: string) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches;
  const [on, setOn] = useState(get);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const f = () => setOn(m.matches);
    f();
    m.addEventListener?.('change', f);
    return () => m.removeEventListener?.('change', f);
  }, [query]);
  return on;
}

type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/**
 * When play starts, try to lock the screen sideways (works installed or fullscreen); if that is not possible and the
 * phone is upright, a full-screen "turn your phone" card with a way to play upright anyway. When bidding starts again
 * the lock is released and an upright phone is only suggested, never required. "Play upright anyway" is remembered on
 * this device (profile prefs) and can be undone in the profile sheet.
 */
export function OrientationPrompt({ want }: { want: Want }) {
  const upright = useMedia(PHONE_UPRIGHT);
  const sideways = useMedia(PHONE_SIDEWAYS);
  const [dismissed, setDismissed] = useState<Want>(null);
  useEffect(() => {
    if (!want) return;
    setDismissed(null);
    const o = (typeof screen !== 'undefined' ? screen.orientation : undefined) as Lockable | undefined;
    if (want === 'portrait') {
      try {
        o?.unlock();
      } catch {}
      return;
    }
    try {
      o?.lock?.('landscape').catch(() => {});
    } catch {}
  }, [want]);

  // A tip, not a question: it goes by itself, so it never sits on the hand or a button.
  useEffect(() => {
    if (want !== 'portrait' || !sideways) return;
    const t = setTimeout(() => setDismissed('portrait'), 4000);
    return () => clearTimeout(t);
  }, [want, sideways]);

  const remembered = typeof window !== 'undefined' && !!getPrefs().upright;
  // A lock that worked turns the screen, so `upright` goes false; no need to track whether it did.
  if (want === 'landscape' && upright && dismissed !== 'landscape' && !remembered)
    return (
      <div className="rotate" role="dialog" aria-label="Turn your phone sideways">
        <div className="rotate-box">
          <svg className="rotate-icon" viewBox="0 0 64 64" aria-hidden="true">
            <rect x="20" y="8" width="24" height="40" rx="4" fill="none" stroke="currentColor" strokeWidth="3" />
            <path d="M14 52 a22 22 0 0 0 34 4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            <path d="M48 56 l2 -9 l-9 2" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2>Turn your phone sideways to play</h2>
          <p>The cards and the table fit best that way.</p>
          <button type="button" className="linkish" onClick={() => (setPref('upright', true), setDismissed('landscape'))}>
            Play upright anyway
          </button>
        </div>
      </div>
    );
  if (want === 'portrait' && sideways && dismissed !== 'portrait')
    return (
      <div className="rotate-tip" role="status">
        <span>Easier with the phone upright</span>
        <button type="button" className="btn small" aria-label="Dismiss tip" onClick={() => setDismissed('portrait')}>
          ✕
        </button>
      </div>
    );
  return null;
}
