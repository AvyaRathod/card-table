// The browser's install offer (Chrome, Edge, Samsung Internet: `beforeinstallprompt`), caught as early as possible:
// this module is imported by RegisterSW, which every page loads. Safari has no such event (see InstallPrompt).

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // our own modal asks instead of the browser's mini bar
    offer = e as InstallEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    changed();
  });
}

export const canPrompt = () => !!offer;
export function onOfferChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
/** Show the browser's own install dialog; true = the app was added. The offer can be used once. */
export async function promptInstall(): Promise<boolean> {
  const e = offer;
  if (!e) return false;
  offer = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  changed();
  return outcome === 'accepted';
}

/** Already running from the home screen. */
export const installed = () =>
  matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone === true);
/** iPhone / iPad (iPadOS reports a Mac with touch): adding to the home screen is the Share menu's job. */
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
