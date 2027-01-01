import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignIn } from './SignIn';
import { accessToken, isSignedIn, signOutLocal } from './auth';

const jwt = (exp: number) => `h.${btoa(JSON.stringify({ sub: 'u1', exp }))}.s`;
const later = Math.floor(Date.now() / 1000) + 900;
/** The server's sign-in routes: `answers` by action. */
const server = (answers: Record<string, [number, unknown]>) => {
  const fetch = vi.fn((url: string, _init?: RequestInit) => {
    const [status, body] = answers[url.split('/').at(-1)!]!;
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const sent = (fetch: ReturnType<typeof server>) => JSON.parse(String(fetch.mock.lastCall![1]!.body)) as unknown;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (name: string) => act(async () => fireEvent.submit(screen.getByRole('form', { name })));
const confirmFirst: [number, unknown] = [403, { error: 'Confirm your email address first.', code: 'confirm' }];

afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear()));

describe('sign-in', () => {
  it('signs in with email and password; a wrong password says why', async () => {
    server({ in: [401, { error: 'Wrong email or password.' }] });
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    type('Email', 'p@example.com');
    type('Password', 'wrong');
    await submit('Sign in');
    expect(screen.getByRole('alert').textContent).toBe('Wrong email or password.');
    server({ in: [200, { token: jwt(later) }] });
    await submit('Sign in');
    expect(done).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('cardtable.session')!)).toEqual({ access_token: jwt(later), expires_at: later });
  });

  it('a new account types in the emailed code', async () => {
    const fetch = server({ up: confirmFirst, confirm: [200, { token: jwt(later) }], resend: [200, { ok: true }] });
    const done = vi.fn();
    render(<SignIn create onSignedIn={done} />);
    type('Email', 'p@example.com');
    type('Password', 'longenough');
    await submit('Create account');
    expect(screen.getByRole('status').textContent).toContain('code to p@example.com');
    expect(done).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send a new code' })));
    expect(screen.getByRole('status').textContent).toContain('A new code is on its way');
    type('Code', '12 34 56');
    await submit('Confirm your email');
    expect(sent(fetch)).toEqual({ email: 'p@example.com', password: 'longenough', code: '123456' });
    expect(done).toHaveBeenCalledOnce();
  });

  it('signing in before confirming sends a fresh code', async () => {
    const fetch = server({ in: confirmFirst, resend: [200, { ok: true }] });
    render(<SignIn onSignedIn={() => {}} />);
    type('Email', 'p@example.com');
    type('Password', 'longenough');
    await submit('Sign in');
    expect(fetch.mock.lastCall![0]).toMatch(/\/signin\/api\/resend$/);
    expect(screen.getByRole('form', { name: 'Confirm your email' })).toBeTruthy();
  });

  it('forgot password: an emailed code and a new password sign in', async () => {
    const fetch = server({ forgot: [200, { ok: true }], reset: [200, { token: jwt(later) }] });
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.queryByLabelText('Password')).toBeNull();
    type('Email', 'p@example.com');
    await submit('Reset password');
    expect(screen.getByRole('status').textContent).toContain('If p@example.com has an account');
    type('Code', '123456');
    type('New password', 'brand-new-1');
    await submit('Choose a new password');
    expect(sent(fetch)).toEqual({ email: 'p@example.com', password: 'brand-new-1', code: '123456' });
    expect(done).toHaveBeenCalledOnce();
  });

  it('renews a token that is running out, once for everyone waiting; a busy server does not sign anyone out', async () => {
    const old = { access_token: jwt(1), expires_at: 1 };
    localStorage.setItem('cardtable.session', JSON.stringify(old));
    server({ refresh: [502, {}] });
    await accessToken();
    signOutLocal(); // what every caller does when the server refuses the old token
    expect(isSignedIn()).toBe(true);
    const fetch = server({ refresh: [200, { token: jwt(later) }] });
    expect(await Promise.all([accessToken(), accessToken()])).toEqual([jwt(later), jwt(later)]);
    expect(fetch).toHaveBeenCalledOnce();
    localStorage.setItem('cardtable.session', JSON.stringify(old));
    server({ refresh: [401, {}] });
    expect(await accessToken()).toBeNull();
    expect(isSignedIn()).toBe(false);
  });
});
