import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewPassword, SignIn } from './SignIn';
import { takeSessionFromUrl } from './auth';

const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
};
const submit = (name: string) => act(async () => fireEvent.submit(screen.getByRole('form', { name })));

beforeEach(() => (vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co'), vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon')));
afterEach(() => (cleanup(), vi.unstubAllGlobals(), vi.unstubAllEnvs(), localStorage.clear()));

describe('sign-in', () => {
  it('signs in with email and password; a wrong password says why', async () => {
    const fetch = vi.fn((_url: string, init?: RequestInit) =>
      JSON.parse(String(init?.body)).password === 'right'
        ? reply(200, { access_token: 'new', refresh_token: 'r', expires_in: 3600 })
        : reply(400, { error_description: 'Invalid login credentials' }),
    );
    vi.stubGlobal('fetch', fetch);
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    fill('admin@example.com', 'wrong');
    await submit('Sign in');
    expect(screen.getByRole('alert').textContent).toBe('Invalid login credentials');
    expect(fetch).toHaveBeenCalledWith('https://x.supabase.co/auth/v1/token?grant_type=password', expect.objectContaining({ headers: expect.objectContaining({ apikey: 'anon' }) }));
    fill('admin@example.com', 'right');
    await submit('Sign in');
    expect(done).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('cardtable.session')!)).toMatchObject({ access_token: 'new', refresh_token: 'r' });
  });

  it('creates a player account; when Supabase wants the email confirmed, says so and waits', async () => {
    const fetch = vi.fn(() => reply(200, { id: 'u1', email: 'p@example.com' }));
    vi.stubGlobal('fetch', fetch);
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    fill('p@example.com', 'longenough');
    await submit('Create account');
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/x\.supabase\.co\/auth\/v1\/signup\?redirect_to=/), expect.anything());
    expect(screen.getByRole('status').textContent).toContain('open the link we sent to p@example.com');
    expect(done).not.toHaveBeenCalled();
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeTruthy();
  });

  it('a sign-up that returns a session is signed in straight away', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600 })));
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    fill('p@example.com', 'longenough');
    await submit('Create account');
    expect(done).toHaveBeenCalledOnce();
  });

  it('forgot password: emails a link; the link signs in and sets the new password', async () => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => reply(200, {}));
    vi.stubGlobal('fetch', fetch);
    render(<SignIn onSignedIn={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'p@example.com' } });
    await submit('Reset password');
    expect(fetch.mock.calls[0]![0]).toMatch(/\/auth\/v1\/recover\?redirect_to=.*signin$/);
    expect(screen.getByRole('status').textContent).toContain('If p@example.com has an account');
    cleanup();

    window.location.hash = '#access_token=tok&refresh_token=r&expires_in=3600&type=recovery';
    expect(takeSessionFromUrl()).toBe('recovery');
    expect(window.location.hash).toBe('');
    const done = vi.fn();
    render(<NewPassword onDone={done} />);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'longenough' } });
    await submit('Choose a new password');
    expect(fetch).toHaveBeenLastCalledWith('https://x.supabase.co/auth/v1/user', expect.objectContaining({ method: 'PUT', body: '{"password":"longenough"}', headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }));
    expect(done).toHaveBeenCalledOnce();
  });
});
