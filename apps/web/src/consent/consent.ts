/**
 * The cookie banner's choice. Necessary storage is always on, whatever the visitor picks: sign-in, name and device
 * id, settings, saved games, the game packs and crash reports. Optional, off until accepted: experience, meaning a
 * signed-out visitor's XP kept on this phone (progress.ts) and PostHog analytics and screen recordings (analytics.ts).
 */
export type Consent = { experience: boolean };

const KEY = 'cardtable.consent';
const EVENT = 'cardtable:consent';

export function getConsent(): Consent | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Consent | null;
    return c && typeof c.experience === 'boolean' ? c : null;
  } catch {
    return null;
  }
}
/** Not chosen yet = the banner shows, and optional storage stays off. */
export const consentPending = () => typeof window !== 'undefined' && getConsent() === null;
export const experienceAllowed = () => getConsent()?.experience === true;

export function setConsent(c: Consent) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}
/** Show the banner again (profile settings), so a visitor can change their mind. */
export const reopenConsent = () => window.dispatchEvent(new CustomEvent(EVENT, { detail: 'open' }));
export const onConsent = (fn: (e: Event) => void) => (window.addEventListener(EVENT, fn), () => window.removeEventListener(EVENT, fn));
