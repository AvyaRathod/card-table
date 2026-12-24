'use client';
import { useEffect } from 'react';
import '../../pwa/install'; // catches the browser's install offer early (InstallPrompt shows it)

/**
 * Registers the Serwist service worker (built into out/sw.js by `serwist build`) so the app works offline after first
 * load. Checks for a new version on every load, and when one takes over (skipWaiting + clientsClaim) reloads once so
 * the page runs the new code; game state lives on the server, so a reload just reconnects.
 */
export function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const updating = !!navigator.serviceWorker.controller; // no controller yet = first install, nothing to refresh
    const reload = () => updating && location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((r) => r.update())
      .catch(() => {});
  }, []);
  return null;
}
