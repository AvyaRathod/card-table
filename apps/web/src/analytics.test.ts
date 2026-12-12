import posthog from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consentPending, identifySession, initAnalytics, resetAnalytics, setConsent, track } from './analytics';

vi.mock('posthog-js', () => ({
  default: {
    init: vi.fn(), register: vi.fn(), setPersonProperties: vi.fn(), identify: vi.fn(), reset: vi.fn(), capture: vi.fn(), get_distinct_id: vi.fn(() => 'anon-1'),
    opt_in_capturing: vi.fn(), opt_out_capturing: vi.fn(), has_opted_in_capturing: vi.fn(() => true), get_explicit_consent_status: vi.fn(() => 'pending'),
  },
}));
// A token whose payload is {"sub":"user-1"} (unsigned: the app only reads it).
const token = `x.${btoa(JSON.stringify({ sub: 'user-1' })).replace(/=/g, '')}.y`;

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test'));
afterEach(() => (vi.unstubAllEnvs(), vi.clearAllMocks(), vi.mocked(posthog.has_opted_in_capturing).mockReturnValue(true), localStorage.clear()));

describe('analytics', () => {
  it('off without a token: nothing is sent', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', '');
    initAnalytics();
    track('x');
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("anonymous visitors get a person, tagged with this phone's device id", () => {
    localStorage.setItem('cardtable.profile', JSON.stringify({ id: 'device-9', name: '' }));
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ person_profiles: 'always', capture_exceptions: true, defaults: '2026-08-30', opt_out_capturing_by_default: true, opt_out_persistence_by_default: true }));
    expect(posthog.register).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }));
    expect(posthog.setPersonProperties).toHaveBeenCalledWith(expect.objectContaining({ device_id: 'device-9' }), { first_device_id: 'device-9' });
    expect(posthog.identify).not.toHaveBeenCalled(); // signed out: stays anonymous
  });

  it('signed in: identified by the Supabase user id; sign-out starts a fresh anonymous id', () => {
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: token }));
    identifySession({ email: 'a@example.com', role: 'player' });
    expect(posthog.identify).toHaveBeenCalledWith('user-1', { email: 'a@example.com', role: 'player' });
    resetAnalytics();
    expect(posthog.reset).toHaveBeenCalled();
    expect(posthog.opt_in_capturing).toHaveBeenCalled(); // reset forgets consent: the accepted choice is kept
  });

  it('nothing is sent until the visitor accepts the cookie banner', () => {
    vi.mocked(posthog.has_opted_in_capturing).mockReturnValue(false);
    initAnalytics();
    expect(posthog.register).not.toHaveBeenCalled();
    expect(consentPending()).toBe(true);
    setConsent(false);
    expect(posthog.opt_out_capturing).toHaveBeenCalled();
    setConsent(true);
    expect(posthog.opt_in_capturing).toHaveBeenCalled();
    expect(posthog.register).toHaveBeenCalledWith(expect.objectContaining({ device_id: expect.any(String) }));
  });
});
