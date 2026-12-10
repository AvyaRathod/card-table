import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Admin } from './Admin';

const row = (gameId: string, enabled: boolean) => ({ gameId, enabled, updatedAt: '2026-12-08T10:00:00.000Z', updatedBy: 'admin@example.com' });
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

const session = (access_token: string, expires_at = Math.floor(Date.now() / 1000) + 3600) =>
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token, refresh_token: 'refresh', expires_at }));
// jsdom can't navigate: record where the page sends us instead.
const replace = vi.fn();
beforeEach(() => {
  session('tok');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubGlobal('location', { ...window.location, replace });
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), vi.unstubAllEnvs(), localStorage.clear(), replace.mockReset()));

describe('admin', () => {
  it('lists every game with a switch; a tap saves; a failed save leaves the switch as it was', async () => {
    const fetch = vi.fn((url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? url.endsWith('/teen-patti')
          ? reply(500, { error: 'boom' })
          : reply(200, row('rummy-13', false))
        : reply(200, { admin: 'admin@example.com', games: [row('hearts', false)] }),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Admin />);
    expect(await screen.findByText(/Signed in as admin@example.com/)).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Hearts' }).getAttribute('aria-checked')).toBe('false');
    const rummy = screen.getByRole('switch', { name: '13-card Rummy' });
    expect(rummy.getAttribute('aria-checked')).toBe('true');
    await act(async () => fireEvent.click(rummy));
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/api\/games\/rummy-13$/),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ enabled: false }), headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }),
    );
    expect(rummy.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('status').textContent).toMatch(/is off/);
    const tp = screen.getByRole('switch', { name: 'Teen Patti' });
    await act(async () => fireEvent.click(tp));
    expect(tp.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('boom');
  });

  it('sends a signed-out visitor, or one whose session the server refuses, to the shared sign-in', async () => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
    render(<Admin />);
    expect(replace).toHaveBeenCalledWith('/signin?next=/admin');
    expect(fetch).not.toHaveBeenCalled();
    cleanup();
    replace.mockReset();
    session('expired-on-server');
    vi.stubGlobal('fetch', vi.fn(() => reply(401, { error: 'sign in as an admin' })));
    render(<Admin />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/signin?next=/admin'));
    expect(localStorage.getItem('cardtable.session')).toBeNull();
  });

  it('a signed-in player is told this is for admins, and can switch account', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(403, { error: 'this account is not an admin' })));
    render(<Admin />);
    expect((await screen.findByRole('alert')).textContent).toBe('this account is not an admin');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(localStorage.getItem('cardtable.session')).not.toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign in with another account' })));
    expect(localStorage.getItem('cardtable.session')).toBeNull();
    expect(replace).toHaveBeenCalledWith('/signin?next=/admin');
  });

  it('refreshes an expiring session before calling the server', async () => {
    session('old', Math.floor(Date.now() / 1000) + 10);
    const fetch = vi.fn((url: string) =>
      url.includes('grant_type=refresh_token') ? reply(200, { access_token: 'fresh', refresh_token: 'r2', expires_in: 3600 }) : reply(200, { admin: 'admin@example.com', games: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Admin />);
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/admin\/api\/games$/), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fresh' }) })));
  });
});
