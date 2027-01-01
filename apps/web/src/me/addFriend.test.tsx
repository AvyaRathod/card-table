import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AddFriend } from './AddFriend';

const TOKEN = 'abcdefghijklmnopqrstuv';
const replace = vi.fn();
const open = (signedIn: boolean, status: number, body: unknown) => {
  if (signedIn) localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
  vi.stubGlobal('location', { ...window.location, hash: `#${TOKEN}`, replace });
  const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal('fetch', fetch);
  render(<AddFriend />);
  return fetch;
};
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), replace.mockReset()));

it('signed in: opening the scanned link makes them friends, with nothing to press', async () => {
  const fetch = open(true, 200, { ok: true, name: 'Asha' });
  expect((await screen.findByRole('status')).textContent).toBe('You and Asha are friends');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/me\/friends\/scan$/), expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: TOKEN }) }));
});

it('signed out: signs in first, and comes back to the same link', () => {
  const fetch = open(false, 200, {});
  expect(replace).toHaveBeenCalledWith(`/signin?next=%2Ffriend%23${TOKEN}`);
  expect(fetch).not.toHaveBeenCalled();
});

it('an old QR says what to do', async () => {
  open(true, 404, { error: 'This QR code has run out.' });
  expect((await screen.findByRole('alert')).textContent).toBe('This QR code has run out.');
});
