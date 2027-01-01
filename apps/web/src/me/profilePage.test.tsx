import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePage, type ProfileData } from './ProfilePage';

const ME = '00000000-0000-4000-8000-00000000b001';
const BEN = '00000000-0000-4000-8000-00000000b002';
const CARA = '00000000-0000-4000-8000-00000000b003';
const data: ProfileData = {
  id: ME,
  name: 'Asha',
  friendCode: '7D7D6CE2F9',
  xp: 260,
  games: [
    { gameId: 'hearts', played: 3, wins: 1, competitive: true },
    { gameId: 'truth-or-dare', played: 2, wins: 0, competitive: false },
  ],
  recent: [{ id: 'r1', gameId: 'hearts', won: true, players: 4, xp: 56, playedAt: '2026-12-10T10:00:00Z' }],
  friends: [{ id: BEN, name: 'Ben', xp: 120 }],
  incoming: [{ id: CARA, name: 'Cara', xp: 0 }],
  outgoing: [],
  leaderboards: {
    hearts: [
      { id: BEN, name: 'Ben', wins: 2, played: 2 },
      { id: ME, name: 'Asha', wins: 1, played: 3 },
    ],
  },
};
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const replace = vi.fn();

beforeEach(() => {
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
  localStorage.setItem('cardtable.profile', JSON.stringify({ id: 'device', name: 'Asha' }));
  vi.stubGlobal('location', { ...window.location, replace });
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), replace.mockReset()));

describe('profile page', () => {
  it('signed out: off to the sign-in, which comes back here', () => {
    localStorage.removeItem('cardtable.session');
    vi.stubGlobal('fetch', vi.fn());
    render(<ProfilePage />);
    expect(replace).toHaveBeenCalledWith('/signin?next=/profile');
  });

  it('shows level, trophies, games with counts, friends’ leaderboards and friends', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => reply(200, url.endsWith('/me/results') ? { ok: true, added: 0, xp: 260 } : data)));
    render(<ProfilePage />);
    expect(await screen.findByRole('heading', { name: 'Asha' })).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBe('Level 3: 10 of 200 XP to level 4'); // 260 = 100 + 150 + 10
    expect(screen.getByLabelText(/^First deal: Finish a game\. Earned/)).toBeTruthy();
    expect(screen.getByLabelText(/^Champion: Win 25 games\. 1 of 25/)).toBeTruthy();
    const games = screen.getByRole('heading', { name: 'Games played' }).parentElement!;
    expect(games.textContent).toContain('3 played · 1 won');
    expect(games.textContent).toContain('2 played'); // a party game: no wins column
    const board = screen.getByRole('table', { name: 'Hearts' });
    expect(within(board).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1Ben22', '2Asha (you)13']);
    expect(screen.queryByRole('table', { name: 'Truth or Dare' })).toBeNull();
    expect(screen.queryByText('7D7D6CE2F9')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Friends, 1 waiting for your answer' }));
    expect(screen.getByText('7D7D6CE2F9')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('dialog', { name: 'Your profile' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it('shows a QR a friend can scan, and who did', async () => {
    let friends = 1;
    const now = () => ({ ...data, friends: friends === 1 ? data.friends : [...data.friends, { id: 'd', name: 'Dev', xp: 0 }] });
    vi.stubGlobal('fetch', vi.fn((url: string) => reply(200, url.endsWith('/friends/qr') ? { token: 'abcdefghijklmnopqrstuv', friends } : url.endsWith('/me/results') ? { ok: true, added: 0, xp: 260 } : now())));
    render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: /^Friends/ }));
    expect(await screen.findByRole('img', { name: 'Your friend QR code' })).toBeTruthy();
    expect(screen.queryByText('Dev')).toBeNull();
    friends = 2;
    expect(await screen.findByText('Dev', {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('You have a new friend.');
  }, 10_000);

  it('has the light and dark switch on the page itself', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => reply(200, url.endsWith('/me/results') ? { ok: true, added: 0, xp: 260 } : data)));
    render(<ProfilePage />);
    const dark = (await screen.findByRole('checkbox', { name: /^Dark mode/ })) as HTMLInputElement;
    expect(dark.checked).toBe(false);
    fireEvent.click(dark);
    expect(dark.checked).toBe(true);
    expect(JSON.parse(localStorage.getItem('cardtable.prefs')!).theme).toBe('dark');
  });

  it('adds a friend by code and answers a request', async () => {
    const fetch = vi.fn((url: string, init?: RequestInit) =>
      reply(200, url.endsWith('/me/friends') ? { ok: true, status: 'pending' } : url.includes('/me/friends/') ? { ok: true } : url.endsWith('/results') ? { xp: 260 } : data),
    );
    vi.stubGlobal('fetch', fetch);
    render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: /^Friends/ }));
    fireEvent.change(screen.getByLabelText('Add a friend by their code'), { target: { value: ' ab12cd34ef ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/me\/friends$/), expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: 'ab12cd34ef' }) }));
    expect(screen.getByRole('status').textContent).toContain('Request sent');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Accept' })));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/me/friends/${CARA}/accept$`)), expect.objectContaining({ method: 'POST' }));
  });
});
