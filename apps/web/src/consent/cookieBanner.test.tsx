import { act, fireEvent, render, screen } from '@testing-library/react';
import posthog from 'posthog-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reopenConsent } from '../analytics';
import { CookieBanner } from './CookieBanner';

const status = vi.hoisted(() => ({ v: 'pending' }));
vi.mock('posthog-js', () => ({
  default: {
    get_explicit_consent_status: () => status.v, has_opted_in_capturing: () => status.v === 'granted',
    opt_in_capturing: vi.fn(() => (status.v = 'granted')), opt_out_capturing: vi.fn(() => (status.v = 'denied')),
    register: vi.fn(), setPersonProperties: vi.fn(), identify: vi.fn(), get_distinct_id: () => 'anon',
  },
}));
beforeEach(() => (vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test'), (status.v = 'pending')));
afterEach(() => vi.unstubAllEnvs());

it('asks until the visitor chooses, and can be asked again', () => {
  render(<CookieBanner />);
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(posthog.opt_in_capturing).toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Cookies' })).toBeNull();
  act(() => reopenConsent());
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
  expect(posthog.opt_out_capturing).toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Cookies' })).toBeNull();
});

it('hidden once chosen, and when analytics is off', () => {
  status.v = 'denied';
  const { unmount } = render(<CookieBanner />);
  expect(screen.queryByRole('region', { name: 'Cookies' })).toBeNull();
  unmount();
  status.v = 'pending';
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', '');
  render(<CookieBanner />);
  expect(screen.queryByRole('region', { name: 'Cookies' })).toBeNull();
});
