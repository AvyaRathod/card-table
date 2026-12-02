'use client';
import { useEffect } from 'react';

/** Registers the Serwist service worker (built into out/sw.js by `serwist build`) so the app works offline after first load. */
export function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
