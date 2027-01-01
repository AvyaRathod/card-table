import posthog, { type CaptureResult, type Properties } from 'posthog-js';
import { experienceAllowed, onConsent } from './consent/consent';
import { SERVER_URL } from './net/server';
import { getProfile } from './profile';

/**
 * PostHog: product analytics and error tracking. Off when NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is unset (tests, local dev).
 *
 * Without the visitor's yes on the cookie banner (consent/consent.ts) only crash reports leave, nothing is kept on the
 * phone and nothing is recorded.
 *
 * With it, returning visitors, signed up or not: PostHog keeps an anonymous id for this browser (cookie + localStorage) and, with
 * person_profiles 'always', a person for it too, carrying the device details it collects on every event (browser, OS,
 * device type, screen size, referrer, first UTM campaign, country from the IP). The app's own device id
 * (profile.ts, also in localStorage) goes on every event and on the person, so the same phone can be recognised even
 * if PostHog's own storage is cleared. Signing in links that anonymous history to the account (identify).
 */
export const analyticsOn = () => !!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && typeof window !== 'undefined';

const consented = () => experienceAllowed();
/** No yes to analytics: crash reports only. */
export const crashesOnly = (e: CaptureResult | null): CaptureResult | null => (consented() || e?.event === '$exception' ? e : null);
const storage = () => ({ persistence: consented() ? ('localStorage+cookie' as const) : ('memory' as const), disable_session_recording: !consented() });

/** On every event. */
const deviceProps = () => ({
  device_id: getProfile().id,
  installed_app: window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
});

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
    // Screen recordings show the words on screen and taps carry the button's label (the owner's choice; /privacy says so).
    // What people type stays masked: PostHog's default for every input, passwords included.
    ...storage(),
    session_recording: { maskCapturedNetworkRequestFn: (r) => ({ ...r, name: r.name && hideCodes(r.name) }) },
    before_send: [crashesOnly, labelTap, hideRoomCodes],
    person_profiles: 'always',
    // Our API calls carry this visitor's PostHog id, so server errors land on them (apps/server/src/errors.ts).
    tracing_headers: [new URL(SERVER_URL).hostname],
  });
  const device = deviceProps();
  posthog.register(device);
  const onYes = () => {
    posthog.setPersonProperties(device, { first_device_id: device.device_id });
    identifySession();
  };
  if (consented()) onYes();
  onConsent((e) => {
    if ((e as CustomEvent).detail === 'open') return;
    posthog.set_config(storage());
    if (!consented()) return posthog.stopSessionRecording();
    posthog.startSessionRecording();
    onYes();
  });
}

/**
 * `tap` on every autocaptured tap: what the button is called (its aria-label, else its words), so taps can be listed by
 * name in PostHog. Icon buttons and cards have no words, and a tap on a button's inside names only that part.
 */
export function labelTap(e: CaptureResult | null): CaptureResult | null {
  const chain: unknown = e?.properties.$elements_chain;
  if (!e || typeof chain !== 'string') return e;
  // The tapped element first, then what it sits in: `svg:…;button.btn:attr__aria-label="Sound on"…text="…";div:…`.
  const parts = chain.split(/;(?=[a-z][\w-]*[.:])/);
  const control = parts.findIndex((p) => /^(button|a|label|select|summary)[.:]/.test(p));
  const names = (attr: string) => (control < 0 ? parts.slice(0, 1) : [parts[control]!, ...parts.slice(0, control)]).map((p) => p.match(new RegExp(`${attr}="((?:[^"\\\\]|\\\\.)*)"`))?.[1]);
  const tap = [...names('attr__aria-label'), ...names('text')].find(Boolean) ?? e.properties.$el_text;
  return tap ? { ...e, properties: { ...e.properties, tap } } : e;
}

const hideCodes = (s: string) => s.replace(/([?&](?:room|next|ask)=|\/(?:room|t|c|invite)#)[^&#\s"]*/g, '$1hidden');

/** A room code lets anyone ask to join, so none leaves in an address (`?room=CODE`, `?next=/room#CODE`, a link to `/room#CODE`, a table's `/t#…`, an `/invite#…`), nor what someone typed (`?ask=`). */
export function hideRoomCodes(e: CaptureResult | null): CaptureResult | null {
  const clean = (v: unknown): unknown =>
    typeof v === 'string'
      ? hideCodes(v)
      : Array.isArray(v)
        ? v.map(clean)
        : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [hideCodes(k), clean(x)]))
          : v;
  if (!e) return e;
  return { ...e, properties: clean(e.properties) as Properties, ...(e.$set && { $set: clean(e.$set) as Properties }), ...(e.$set_once && { $set_once: clean(e.$set_once) as Properties }) };
}

/** The account id in the saved session's access token (read, not verified: only for linking analytics). */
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
  if (!analyticsOn() || !consented()) return;
  const id = sessionUserId();
  if (id && (posthog.get_distinct_id() !== id || props)) posthog.identify(id, props);
}

/** On sign-out: the next person on this phone starts a fresh anonymous id (the device details stay on their events). */
export function resetAnalytics() {
  if (!analyticsOn()) return;
  posthog.reset();
  posthog.register(deviceProps());
}

/**
 * Every product event and what it carries: the one list of what we measure. No names, emails, room codes or answers
 * (taps and recordings do carry the words on screen).
 * The path they follow: home → game_opened → room_created / game_night_started → invite_link_shared →
 * room_join_requested → room_joined → online_game_started → game_finished → next_game_picked → game_night_ended.
 */
export type Events = {
  // Choosing a game
  game_opened: { game_id: string; from: 'list' | 'popular' | 'week' | 'pick' | 'game_page'; for_room: boolean };
  rules_viewed: { game_id: string };
  // Rooms (the host's phone, unless it says otherwise)
  room_created: { game_id: string; host_plays: boolean; has_turn_timer: boolean; from_game_page: boolean };
  room_create_failed: { game_id: string | null; night: boolean };
  invite_link_shared: { method: 'copy' | 'share' | 'versus' };
  versus_created: { level: string };
  versus_finished: { won: boolean };
  nearby_invite_sent: Record<string, never>;
  room_join_requested: { rejoining: boolean; compact_form: boolean }; // the joiner's phone
  join_request_decided: { decision: 'approved' | 'denied'; game_id: string | null };
  room_joined: { game_id: string | null; night: boolean }; // the joiner's phone, once let in
  room_refused: { reason: string }; // the joiner's phone: wrong code, denied, closed…
  // Games
  online_game_started: { game_id: string; seat_count: number; night: boolean; games_before: number };
  local_game_started: { game_id: string; player_count: number; replaced_saved_game: boolean };
  game_finished: { game_id: string; won: boolean | null; players: number; xp: number; signed_in: boolean; minutes: number | null }; // every player's phone
  next_game_picked: { how: 'again' | 'chosen' | 'random'; game_id: string | null };
  // Game night (the host's phone)
  game_night_started: Record<string, never>;
  game_night_ended: { games: number; players: number };
  /** `playing`: in the middle of a game. */
  game_night_left: { games: number; playing: boolean };
  // Marketing site
  venue_enquiry_sent: Record<string, never>;
  game_requested: Record<string, never>;
  // Account and app
  user_signed_in: Record<string, never>;
  user_signed_up: { email_confirmation_required: boolean };
  auth_failed: { mode: 'in' | 'up' | 'forgot' | 'confirm' | 'reset' };
  password_reset_requested: Record<string, never>;
  install_prompt_responded: { response: 'dismissed' | 'show_steps' | 'accepted' | 'declined'; platform: 'ios' | 'chromium' };
  cookie_choice: { experience: boolean };
};

/** An error we caught ourselves (uncaught ones are captured without this). No-op when analytics is off. */
export function reportError(error: Error, props?: Properties) {
  if (analyticsOn()) posthog.captureException(error, props);
}

/** A product event (no-op when analytics is off). */
export function track<E extends keyof Events>(event: E, ...[props]: Record<string, never> extends Events[E] ? [] : [Events[E]]) {
  if (analyticsOn()) posthog.capture(event, props);
}
