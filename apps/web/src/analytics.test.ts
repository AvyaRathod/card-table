import posthog from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideRoomCodes, identifySession, initAnalytics, resetAnalytics, track } from './analytics';

vi.mock('posthog-js', () => ({
  default: {
    init: vi.fn(), register: vi.fn(), setPersonProperties: vi.fn(), identify: vi.fn(), reset: vi.fn(), capture: vi.fn(), get_distinct_id: vi.fn(() => 'anon-1'),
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
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("anonymous visitors get a person, tagged with this phone's device id", () => {
    localStorage.setItem('cardtable.profile', JSON.stringify({ id: 'device-9', name: '' }));
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ person_profiles: 'always', capture_exceptions: true, defaults: '2026-08-30' }));
    expect(posthog.register).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }));
    expect(posthog.setPersonProperties).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }), { first_device_id: 'device-9' });
    expect(posthog.identify).not.toHaveBeenCalled(); // signed out: stays anonymous
  });

  it('no room code and no tapped words leave the phone', () => {
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ mask_all_text: true, mask_all_element_attributes: true, disable_session_recording: true, before_send: hideRoomCodes }));
    const e = hideRoomCodes({
      uuid: 'u', event: '$pageview',
      properties: { $current_url: 'https://x.test/create?t=bluff&room=ABCDEF', list: ['/signin?next=%2Froom%23ABCDEF'], n: 1, $set_once: { $initial_current_url: 'https://x.test/?room=ABCDEF' } },
    })!;
    expect(JSON.stringify(e)).not.toContain('ABCDEF');
    expect(e.properties).toMatchObject({ $current_url: 'https://x.test/create?t=bluff&room=hidden', n: 1 });
    expect(hideRoomCodes({ uuid: 'u', event: '$pageview', properties: { $current_url: 'https://x.test/about?ask=my%20game' } })!.properties.$current_url).toBe('https://x.test/about?ask=hidden');
    expect(hideRoomCodes(null)).toBeNull();
  });

  it('signed in: identified by the Supabase user id; sign-out starts a fresh anonymous id', () => {
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: token }));
    identifySession({ email: 'a@example.com', role: 'player' });
    expect(posthog.identify).toHaveBeenCalledWith('user-1', { email: 'a@example.com', role: 'player' });
    resetAnalytics();
    expect(posthog.reset).toHaveBeenCalled();
  });
});
