import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignIn } from './SignIn';
import { accessToken, isSignedIn, signOutLocal } from './auth';

const later = Math.floor(Date.now() / 1000) + 900;
const session = { token: 't1', expires: later, user: 'u1' };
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
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (name: string) => act(async () => fireEvent.submit(screen.getByRole('form', { name })));

afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear()));

describe('sign-in', () => {
  it('texts a code to the number, and the code signs in; a wrong one says so', async () => {
    const fetch = server({ code: [200, { ok: true }], check: [400, { error: 'That code is not right.' }] });
    const done = vi.fn();
    render(<SignIn onSignedIn={done} />);
    type(/Mobile number/, '098123 45678');
    await submit('Sign in');
    expect(sent(fetch)).toEqual({ phone: '098123 45678' });
    expect(screen.getByRole('status').textContent).toContain('code to +91 98123 45678');
    type('Code', '12 34 56');
    await submit('Type the code');
    expect(sent(fetch)).toEqual({ phone: '098123 45678', code: '123456' });
    expect(screen.getByRole('alert').textContent).toBe('That code is not right.');
    expect(done).not.toHaveBeenCalled();
    server({ check: [200, session] });
    await submit('Type the code');
    expect(done).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('cardtable.session')!)).toEqual({ access_token: 't1', expires_at: later, user: 'u1' });
  });

  it('a number that can’t be texted stays on the number; a new code or another number is one tap away', async () => {
    server({ code: [400, { error: 'Check the number.' }] });
    render(<SignIn onSignedIn={() => {}} />);
    type(/Mobile number/, '123');
    await submit('Sign in');
    expect(screen.getByRole('alert').textContent).toBe('Check the number.');
    const fetch = server({ code: [200, { ok: true }] });
    type(/Mobile number/, '9812345678');
    await submit('Sign in');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send a new one' })));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status').textContent).toContain('a new code to +91 9812345678');
    fireEvent.click(screen.getByRole('button', { name: 'Change it' }));
    expect(screen.getByLabelText<HTMLInputElement>(/Mobile number/).value).toBe('9812345678');
  });

  it('renews a token that is running out, once for everyone waiting; a busy server does not sign anyone out', async () => {
    const old = { access_token: 't0', expires_at: 1, user: 'u1' };
    localStorage.setItem('cardtable.session', JSON.stringify(old));
    server({ refresh: [502, {}] });
    await accessToken();
    signOutLocal(); // what every caller does when the server refuses the old token
    expect(isSignedIn()).toBe(true);
    const fetch = server({ refresh: [200, session] });
    expect(await Promise.all([accessToken(), accessToken()])).toEqual(['t1', 't1']);
    expect(fetch).toHaveBeenCalledOnce();
    localStorage.setItem('cardtable.session', JSON.stringify(old));
    server({ refresh: [401, {}] });
    expect(await accessToken()).toBeNull();
    expect(isSignedIn()).toBe(false);
  });

  it('signed in at another of our addresses: gets a token here without a code, until signed out there', async () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('a=1; banter-in=1');
    const fetch = server({ refresh: [200, session] });
    expect(isSignedIn()).toBe(true);
    expect(await accessToken()).toBe('t1');
    expect(String(fetch.mock.lastCall![0])).toMatch(/\/signin\/api\/refresh$/);
    vi.restoreAllMocks();
    localStorage.clear();
    expect(isSignedIn()).toBe(false);
  });
});
