'use client';
import { useEffect } from 'react';
import { usePrefs } from '../profile';
import { setMode } from './mode';

/** Keeps the page in the chosen mode after ThemeBoot: when the player switches it (also in another tab), or the phone does. */
export function ThemeMode() {
  const prefs = usePrefs();
  const chosen = prefs?.theme;
  useEffect(() => {
    if (!prefs) return; // not read yet: ThemeBoot's stands
    setMode(chosen);
    if (typeof matchMedia !== 'function') return;
    const phone = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setMode(chosen);
    phone.addEventListener?.('change', on);
    return () => phone.removeEventListener?.('change', on);
  }, [!prefs, chosen]);
  return null;
}
