import posthog, { type CaptureResult, type Properties } from 'posthog-js';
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
    // What people tap here is friends' names and party-game answers: record that a button was used, never its words.
    mask_all_text: true,
    mask_all_element_attributes: true,
    // No screen recordings, whatever the PostHog project says: they can hide text, but not the QR image, the names in
    // button labels or the room code in the page address.
    disable_session_recording: true,
    before_send: hideRoomCodes,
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

/** A room code lets anyone ask to join, so none leaves in a page address (`?room=CODE`, `?next=/room#CODE`), nor what someone typed (`?ask=`). PostHog drops `#…` itself. */
export function hideRoomCodes(e: CaptureResult | null): CaptureResult | null {
  const clean = (v: unknown): unknown =>
    typeof v === 'string'
      ? v.replace(/([?&](?:room|next|ask)=)[^&#\s"]*/g, '$1hidden')
      : Array.isArray(v)
        ? v.map(clean)
        : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]))
          : v;
  if (!e) return e;
  return { ...e, properties: clean(e.properties) as Properties, ...(e.$set && { $set: clean(e.$set) as Properties }), ...(e.$set_once && { $set_once: clean(e.$set_once) as Properties }) };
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

/**
 * Every product event and what it carries: the one list of what we measure. No names, emails, room codes or answers.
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
  invite_link_shared: { method: 'copy' | 'share' };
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
  // Marketing site
  venue_enquiry_sent: Record<string, never>;
  game_requested: Record<string, never>;
  // Account and app
  user_signed_in: Record<string, never>;
  user_signed_up: { email_confirmation_required: boolean };
  auth_failed: { mode: 'in' | 'up' | 'forgot' };
  password_reset_requested: Record<string, never>;
  install_prompt_responded: { response: 'dismissed' | 'show_steps' | 'accepted' | 'declined'; platform: 'ios' | 'chromium' };
  cookie_choice: { experience: boolean };
};

/** A product event (no-op when analytics is off). */
export function track<E extends keyof Events>(event: E, ...[props]: Record<string, never> extends Events[E] ? [] : [Events[E]]) {
  if (analyticsOn()) posthog.capture(event, props);
}
