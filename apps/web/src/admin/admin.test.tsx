import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Admin } from './Admin';

const row = (gameId: string, stage: string) => ({ gameId, stage, updatedAt: '2026-12-08T10:00:00.000Z', updatedBy: 'admin@example.com' });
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

const golf = { gameId: 'golf', games: 12, finished: 10, rounds: 14, players: 31 };
const none = { accounts: 0, games: [] };
const STATS = { week: none, month: { accounts: 2, games: [golf] }, all: { accounts: 9, games: [golf, { gameId: 'hearts', games: 3, finished: 1, rounds: 6, players: 12 }] } };
/** The admin API: `PUT` answers a change, `games` are the saved settings. */
function server({ PUT, games = [] }: { PUT?: (url: string) => Promise<Response>; games?: unknown[] }) {
  const fetch = vi.fn((url: string, init?: RequestInit) =>
    init?.method === 'PUT' ? PUT!(url) : reply(200, url.endsWith('/stats') ? STATS : { admin: 'admin@example.com', games }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('admin', () => {
  it('games: each one is rolled out, in testing or off, with what was played; a tap saves; a failed save changes nothing', async () => {
    const fetch = server({
      PUT: (url) => (url.endsWith('/teen-patti') ? reply(500, { error: 'boom' }) : reply(200, row('rummy-13', 'testing'))),
      games: [row('hearts', 'off')],
    });
    render(<Admin />);
    expect(await screen.findByText(/Signed in as admin@example.com/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Games' }));
    const stage = (game: string) => within(screen.getByRole('group', { name: game })).getByRole('button', { pressed: true }).textContent;
    expect(stage('Hearts')).toBe('Off');
    expect(stage('13-card Rummy')).toBe('Rolled out');
    const li = (game: string) => screen.getByRole('group', { name: game }).closest('li')!.textContent;
    await waitFor(() => expect(li('Golf')).toContain('12 games · 14 rounds · 31 players'));
    expect(li('13-card Rummy')).toContain('Not played yet');
    expect(li('Solitaire')).toContain('not counted here');
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: '13-card Rummy' })).getByRole('button', { name: 'Testing' })));
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/api\/games\/rummy-13$/),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ stage: 'testing' }), headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }),
    );
    expect(stage('13-card Rummy')).toBe('Testing');
    expect(screen.getByRole('status').textContent).toMatch(/is now in testing: only admins see it/);
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Teen Patti' })).getByRole('button', { name: 'Off' })));
    expect(stage('Teen Patti')).toBe('Rolled out');
    expect(screen.getByRole('alert').textContent).toContain('boom');
  });

  it('overview: totals and games for the chosen time, and the way to PostHog', async () => {
    server({});
    render(<Admin />);
    const tile = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;
    expect(await screen.findByText('No online games in this time.')).toBeTruthy(); // last 7 days
    fireEvent.click(screen.getByRole('button', { name: 'All time' }));
    expect([tile('Games started'), tile('Rounds'), tile('Players'), tile('Accounts')]).toEqual(['15', '20', '43', '9']);
    expect(screen.getAllByRole('row').map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ['Game', 'Games', 'Finished', 'Rounds', 'Players'],
      ['Golf', '12', '10', '14', '31'],
      ['Hearts', '3', '1', '6', '12'],
    ]);
    expect(screen.getByRole('link', { name: /PostHog/ }).getAttribute('href')).toMatch(/^https:\/\/us\.posthog\.com\/project\//);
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
    expect(screen.queryByRole('tab')).toBeNull();
    expect(localStorage.getItem('cardtable.session')).not.toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign in with another account' })));
    expect(localStorage.getItem('cardtable.session')).toBeNull();
    expect(replace).toHaveBeenCalledWith('/signin?next=/admin');
  });

  it('refreshes an expiring session before calling the server', async () => {
    session('old', Math.floor(Date.now() / 1000) + 10);
    const fetch = vi.fn((url: string) =>
      url.includes('grant_type=refresh_token') ? reply(200, { access_token: 'fresh', refresh_token: 'r2', expires_in: 3600 }) : reply(200, url.endsWith('/stats') ? STATS : { admin: 'admin@example.com', games: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    render(<Admin />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/api\/games$/), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fresh' }) })));
  });
});

it('inbox: venues, and the games people ask for with the same one counted together', async () => {
  const ask = (id: number, game: string, email = '') => ({ id, game, players: '', how: '', email, createdAt: '2026-12-24T10:00:00.000Z' });
  const venues = [{ id: 1, venue: 'Hop House', name: 'Asha', area: 'Indiranagar', contact: 'asha@example.com', note: 'Tuesdays', createdAt: '2026-12-24T10:00:00.000Z' }];
  vi.stubGlobal('fetch', vi.fn((url: string) => reply(200, url.endsWith('/inbox') ? { venues, games: [ask(3, 'Ludo'), ask(2, 'carrom', 'b@example.com'), ask(1, 'Carrom ')] } : url.endsWith('/stats') ? STATS : { admin: 'admin@example.com', games: [] })));
  render(<Admin />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Inbox' }));
  expect((await screen.findByText('Hop House')).closest('li')!.textContent).toContain('Asha · asha@example.com');
  const items = [...screen.getByRole('heading', { name: 'Games people ask for' }).nextElementSibling!.children].map((li) => li.textContent);
  expect(items[0]).toMatch(/^carrom asked for 2 times.*b@example\.com/);
  expect(items[1]).toMatch(/^Ludo asked for once/);
});
