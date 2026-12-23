import posthog from 'posthog-js';
import { SERVER_URL } from './net/ws';
import { getProfile } from './profile';

/**
 * PostHog: product analytics and error tracking. Off when NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is unset (tests, local dev).
 *
 * Necessary: runs whatever the visitor picks on the cookie banner (consent/consent.ts lists what is optional).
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
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  posthog.init(token, {
    // Through our own server (apps/server posthogProxy): blockers stop PostHog's address, and those crashes went unseen.
    api_host: host && `${SERVER_URL}/ct`,
    ui_host: host?.replace('.i.posthog.com', '.posthog.com'),
    defaults: '2026-08-30',
    capture_exceptions: true,
    person_profiles: 'always',
    // Our API calls carry this visitor's PostHog id, so server errors land on them (apps/server/src/errors.ts).
    tracing_headers: [new URL(SERVER_URL).hostname],
  });
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const deviceId = getProfile().id;
  posthog.register({ device_id: deviceId, installed_app: installed });
  posthog.setPersonProperties({ device_id: deviceId, installed_app: installed }, { first_device_id: deviceId });
  identifySession();
}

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
  if (!analyticsOn()) return;
  const id = sessionUserId();
  if (id && (posthog.get_distinct_id() !== id || props)) posthog.identify(id, props);
}

/** On sign-out: the next person on this phone starts a fresh anonymous id (the device id stays on their events). */
export function resetAnalytics() {
  if (!analyticsOn()) return;
  posthog.reset();
  posthog.register({ device_id: getProfile().id });
}

/** A product event (no-op when analytics is off). */
export function track(event: string, props?: Record<string, unknown>) {
  if (analyticsOn()) posthog.capture(event, props);
}
