import posthog from 'posthog-js';
import { SERVER_URL } from './net/ws';
import { getProfile } from './profile';

/**
 * PostHog: product analytics and error tracking. Off when NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is unset (tests, local dev).
 *
 * Consent first: nothing is sent or stored until the visitor accepts the cookie banner.
 *
 * Returning visitors, signed up or not: PostHog keeps an anonymous id for this browser (cookie + localStorage) and, with
 * person_profiles 'always', a person for it too, carrying the device details it collects on every event (browser, OS,
 * device type, screen size, referrer, first UTM campaign, country from the IP). The app's own device id
 * (profile.ts, also in localStorage) goes on every event and on the person, so the same phone can be recognised even
 * if PostHog's own storage is cleared. Signing in links that anonymous history to the account (identify).
 */
export const analyticsOn = () => !!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && typeof window !== 'undefined';

export function initAnalytics() {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token || typeof window === 'undefined') return;
  posthog.init(token, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    defaults: '2026-08-30',
    capture_exceptions: true,
    person_profiles: 'always',
    // Nothing is sent or stored (no cookie) until the visitor accepts the cookie banner (CookieBanner.tsx).
    opt_out_capturing_by_default: true,
    opt_out_persistence_by_default: true,
    // Our API calls carry this visitor's PostHog id, so server errors land on them (apps/server/src/errors.ts).
    tracing_headers: [new URL(SERVER_URL).hostname],
  });
  if (posthog.has_opted_in_capturing()) tagDevice();
}

function tagDevice() {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const deviceId = getProfile().id;
  posthog.register({ device_id: deviceId, installed_app: installed });
  posthog.setPersonProperties({ device_id: deviceId, installed_app: installed }, { first_device_id: deviceId });
  identifySession();
}

const CONSENT = 'cardtable:consent';
/** The cookie banner should show: analytics is on and this visitor hasn't chosen yet (or asked to choose again). */
export const consentPending = () => analyticsOn() && posthog.get_explicit_consent_status() === 'pending';
export function setConsent(accept: boolean) {
  if (!analyticsOn()) return;
  if (accept) {
    posthog.opt_in_capturing();
    tagDevice();
  } else posthog.opt_out_capturing();
  window.dispatchEvent(new Event(CONSENT));
}
/** Show the banner again (profile settings), so a visitor can change their mind. */
export const reopenConsent = () => window.dispatchEvent(new CustomEvent(CONSENT, { detail: 'open' }));
export const onConsent = (fn: (e: Event) => void) => (window.addEventListener(CONSENT, fn), () => window.removeEventListener(CONSENT, fn));

/** The Supabase user id in the saved session's access token (read, not verified: only for linking analytics). */
function sessionUserId(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem('cardtable.session') ?? 'null') as { access_token?: string } | null;
    const part = s?.access_token?.split('.')[1];
    if (!part) return null;
    const sub = (JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown }).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

/** After a sign-in (or on load while signed in): this browser's history joins the account's person in PostHog. */
export function identifySession(props?: { email?: string; role?: string }) {
  if (!analyticsOn() || !posthog.has_opted_in_capturing()) return;
  const id = sessionUserId();
  if (id && (posthog.get_distinct_id() !== id || props)) posthog.identify(id, props);
}

/** On sign-out: the next person on this phone starts a fresh anonymous id (the device id stays on their events). */
export function resetAnalytics() {
  if (!analyticsOn()) return;
  const accepted = posthog.has_opted_in_capturing();
  posthog.reset(); // also forgets consent, so opt back in after (never before: see posthog.reset)
  if (accepted) {
    posthog.opt_in_capturing({ captureEventName: false });
    posthog.register({ device_id: getProfile().id });
  }
}

/** A product event (no-op when analytics is off). */
export function track(event: string, props?: Record<string, unknown>) {
  if (analyticsOn()) posthog.capture(event, props);
}
