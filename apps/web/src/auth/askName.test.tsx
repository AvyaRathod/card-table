import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SignInPage from '../app/(app)/signin/page';
import { getProfile, setName } from '../profile';

const replace = vi.fn();
let account: { name: string | null };
let sent: unknown[];
beforeEach(() => {
  sent = [];
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', expires_at: Date.now() / 1000 + 3600, user: 'u' }));
  vi.stubGlobal('location', { ...window.location, search: '?next=/profile', replace });
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') sent.push(JSON.parse(String(init.body)));
    return Promise.resolve(Response.json(url.endsWith('/me') ? { id: 'u', phone: '+919812345678', role: 'player', cafes: [], ...account } : { ok: true, xp: 0 }));
  }));
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), replace.mockReset()));
const open = () => act(async () => void render(<SignInPage />));

it('an account without a name is asked for one before going on', async () => {
  account = { name: null };
  await open();
  await screen.findByRole('heading', { name: 'What’s your name?' });
  expect(replace).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: ' Asha ' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })));
  expect([getProfile().name, sent]).toEqual(['Asha', [{ name: 'Asha' }]]);
  expect(replace).toHaveBeenCalledWith('/profile');
});

it('nobody is asked twice: the account’s name comes to this device, or this device’s to the account', async () => {
  account = { name: 'Ben' };
  await open();
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/profile'));
  expect([getProfile().name, sent]).toEqual(['Ben', []]);
  cleanup();
  replace.mockReset();
  account = { name: null };
  setName('Cara');
  await open();
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/profile'));
  expect(sent).toEqual([{ name: 'Cara' }]);
});
