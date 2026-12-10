import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Admin } from './Admin';

const row = (gameId: string, enabled: boolean) => ({ gameId, enabled, updatedAt: '2026-12-08T10:00:00.000Z', updatedBy: 'admin@example.com' });
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => sessionStorage.setItem('cardtable.admin.token', 'tok'));
afterEach(() => (cleanup(), vi.unstubAllGlobals(), sessionStorage.clear()));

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

  it('explains when the server refuses the sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(401, { error: 'sign in as an admin' })));
    render(<Admin />);
    expect((await screen.findByRole('alert')).textContent).toBe('sign in as an admin');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(sessionStorage.getItem('cardtable.admin.token')).toBeNull();
    expect(screen.getByLabelText('Admin email')).toBeTruthy();
  });

  it('asks for an email when not signed in, and keeps the token a magic link brings back', async () => {
    sessionStorage.clear();
    vi.stubGlobal('fetch', vi.fn(() => reply(200, { admin: 'admin@example.com', games: [] })));
    render(<Admin />);
    expect(await screen.findByLabelText('Admin email')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    cleanup();
    window.location.hash = '#access_token=fresh&token_type=bearer';
    render(<Admin />);
    expect(await screen.findByText(/Signed in as admin@example.com/)).toBeTruthy();
    expect(sessionStorage.getItem('cardtable.admin.token')).toBe('fresh');
    expect(window.location.hash).toBe('');
  });
});
