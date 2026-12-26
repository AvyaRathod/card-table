import posthog from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConsent } from './consent/consent';
import { crashesOnly, hideRoomCodes, identifySession, initAnalytics, labelTap, reportError, resetAnalytics, track } from './analytics';

vi.mock('posthog-js', () => ({
  default: {
    init: vi.fn(), set_config: vi.fn(), startSessionRecording: vi.fn(), stopSessionRecording: vi.fn(), register: vi.fn(), setPersonProperties: vi.fn(), identify: vi.fn(), reset: vi.fn(), capture: vi.fn(), captureException: vi.fn(), get_distinct_id: vi.fn(() => 'anon-1'),
  },
}));
// A token whose payload is {"sub":"user-1"} (unsigned: the app only reads it).
const token = `x.${btoa(JSON.stringify({ sub: 'user-1' })).replace(/=/g, '')}.y`;

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test'));
afterEach(() => (vi.unstubAllEnvs(), vi.clearAllMocks(), localStorage.clear()));

describe('analytics', () => {
  it('off without a token: nothing is sent', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', '');
    initAnalytics();
    track('game_night_started');
    reportError(new Error('boom'));
    expect(posthog.captureException).not.toHaveBeenCalled();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('before a yes: crash reports only, nothing kept or recorded; the yes turns it all on', () => {
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ persistence: 'memory', disable_session_recording: true }));
    expect(posthog.setPersonProperties).not.toHaveBeenCalled();
    const event = (name: string) => ({ uuid: 'u', event: name, properties: {} });
    expect(crashesOnly(event('$pageview'))).toBeNull();
    expect(crashesOnly(event('$exception'))).not.toBeNull();
    setConsent({ experience: true });
    expect(posthog.startSessionRecording).toHaveBeenCalled();
    expect(crashesOnly(event('$pageview'))).not.toBeNull();
  });

  it("anonymous visitors get a person, tagged with this phone's device id", () => {
    localStorage.setItem('cardtable.profile', JSON.stringify({ id: 'device-9', name: '' }));
    setConsent({ experience: true });
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ person_profiles: 'always', capture_exceptions: true, defaults: '2026-08-30' }));
    expect(posthog.register).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }));
    expect(posthog.setPersonProperties).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }), { first_device_id: 'device-9' });
    expect(posthog.identify).not.toHaveBeenCalled(); // signed out: stays anonymous
  });

  it('screen recordings on after a yes; no room code leaves in an address', () => {
    setConsent({ experience: true });
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ disable_session_recording: false, before_send: [crashesOnly, labelTap, hideRoomCodes] }));
    const { maskCapturedNetworkRequestFn: hide } = vi.mocked(posthog.init).mock.calls[0]![1]!.session_recording!;
    expect(hide!({ name: 'https://x.test/?room=ABCDEF' } as Parameters<NonNullable<typeof hide>>[0])!.name).toBe('https://x.test/?room=hidden');
    const e = hideRoomCodes({
      uuid: 'u', event: '$pageview',
      properties: { $current_url: 'https://x.test/create?t=bluff&room=ABCDEF', list: ['/signin?next=%2Froom%23ABCDEF', 'a:attr__href="/room#ABCDEF"'], n: 1, $heatmap_data: { 'https://x.test/?room=ABCDEF': [] }, $set_once: { $initial_current_url: 'https://x.test/?room=ABCDEF' } },
    })!;
    expect(JSON.stringify(e)).not.toContain('ABCDEF');
    expect(e.properties).toMatchObject({ $current_url: 'https://x.test/create?t=bluff&room=hidden', n: 1 });
    expect(hideRoomCodes({ uuid: 'u', event: '$pageview', properties: { $current_url: 'https://x.test/about?ask=my%20game' } })!.properties.$current_url).toBe('https://x.test/about?ask=hidden');
    expect(hideRoomCodes(null)).toBeNull();
  });

  it('a tap is named after its button', () => {
    const tap = ($elements_chain: string, more = {}) => labelTap({ uuid: 'u', event: '$autocapture', properties: { $elements_chain, ...more } })!.properties.tap;
    expect(tap('button.btn:attr__class="btn"nth-child="1"text="Copy link";section:attr__aria-label="Invite"')).toBe('Copy link');
    expect(tap('path:nth-child="1";svg.i:attr__class="i";button.b:attr__aria-label="Sound on"nth-child="2";div:nth-child="1"')).toBe('Sound on');
    expect(tap('svg.card-svg:attr__aria-label="7 of hearts"nth-child="1";button.tap:nth-child="3";section:attr__aria-label="Your cards"')).toBe('7 of hearts');
    expect(tap('button:text="Say \\"Go; now\\"";div:nth-child="1"')).toBe('Say \\"Go; now\\"');
    expect(tap('div:nth-child="1";section:attr__aria-label="Invite"')).toBeUndefined();
    expect(labelTap(null)).toBeNull();
  });

  it('signed in: identified by the Supabase user id; sign-out starts a fresh anonymous id', () => {
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: token }));
    setConsent({ experience: true });
    identifySession({ email: 'a@example.com', role: 'player' });
    expect(posthog.identify).toHaveBeenCalledWith('user-1', { email: 'a@example.com', role: 'player' });
    resetAnalytics();
    expect(posthog.reset).toHaveBeenCalled();
  });
});
