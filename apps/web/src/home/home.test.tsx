import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Create } from '../lobby/Create';
import { Join } from '../lobby/Join';
import { PlaySetup } from '../lobby/PlaySetup';
import { createRoom, refreshOffGames } from '../lobby/api';
import { getPrefs, getProfile, setName, setPref } from '../profile';
import { OrientationPrompt } from '../table/Orientation';
import { existsSync } from 'node:fs';
import { CATALOG, POPULAR, gameOfTheWeek } from './catalog';
import { setConsent } from '../consent/consent';
import { Home } from './Home';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// Test mode (dev and test only) fills the seats; these tests cover the normal setup, so it is off here.
vi.mock('../testMode', () => ({ TEST_MODE: false, playModeFor: () => 'local' }));

beforeEach(() => (localStorage.clear(), sessionStorage.clear(), localStorage.setItem('cardtable.consent', '{"experience":true}')));
afterEach(() => (cleanup(), vi.unstubAllGlobals()));

describe('remembered name', () => {
  it('Create, Join and pass-and-play prefill it; editing it there updates the profile', async () => {
    setName('Asha');
    const { unmount } = render(<Join onJoin={() => {}} />);
    await waitFor(() => expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('Asha'));
    unmount();

    vi.stubGlobal('fetch', async () => Response.json({ code: 'XYZ234', gmToken: 't' }, { status: 201 }));
    const done = vi.fn();
    const c = render(<Create game="bluff" onCreated={done} />);
    const input = screen.getByLabelText('Your name') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('Asha'));
    fireEvent.change(input, { target: { value: 'Asha R' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(getProfile().name).toBe('Asha R');
    c.unmount();

    const onStart = vi.fn();
    render(<PlaySetup game="bluff" onStart={onStart} />);
    expect((screen.getByLabelText('Player 1 (you)') as HTMLInputElement).value).toBe('Asha R');
    fireEvent.click(screen.getByRole('button', { name: 'More players' }));
    fireEvent.change(screen.getByLabelText('Player 2'), { target: { value: 'Meera' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(onStart.mock.calls[0]![1]).toEqual(['Asha R', 'Meera', 'Player 3', 'Player 4']);
    expect(getPrefs().local).toMatchObject({ game: 'bluff', players: 4, names: ['Asha R', 'Meera'] });
  });

  it('pass-and-play comes back with the last setup and options for the same game', () => {
    setPref('local', { game: 'kaali-teeri', players: 6, names: ['', 'Dev'], opts: { rounds: 3, decks: 2, jd: { rounds: 'taash', maxCards: 7, scoring: 'taash' } } });
    render(<PlaySetup game="kaali-teeri" onStart={() => {}} />);
    expect(screen.getByRole('group', { name: 'Number of players' }).textContent).toContain('6');
    expect(screen.getByRole('group', { name: 'Rounds' }).textContent).toContain('3');
    expect((screen.getByLabelText(/2 decks/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Player 2') as HTMLInputElement).value).toBe('Dev');
  });

  it('Create remembers options per game', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ code: 'XYZ234', gmToken: 't' }, { status: 201 }));
    const done = vi.fn();
    const c = render(<Create game="judgement" onCreated={done} />);
    fireEvent.change(screen.getByLabelText(/Most cards/), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/Turn timer/), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    c.unmount();
    render(<Create game="judgement" onCreated={() => {}} />);
    expect((screen.getByLabelText(/Most cards/) as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText(/Turn timer/) as HTMLInputElement).value).toBe('30');
  });
});

describe('rotate prompt', () => {
  const upright = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('portrait'), addEventListener() {}, removeEventListener() {} }));

  it('"Play upright anyway" is remembered and stops the prompt for good', () => {
    upright();
    const { unmount } = render(<OrientationPrompt want="landscape" />);
    fireEvent.click(screen.getByRole('button', { name: 'Play upright anyway' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(getPrefs().upright).toBe(true);
    unmount();
    render(<OrientationPrompt want="landscape" />);
    expect(screen.queryByRole('dialog', { name: 'Turn your phone sideways' })).toBeNull();
  });

  it('shows without the remembered choice', () => {
    upright();
    render(<OrientationPrompt want="landscape" />);
    expect(screen.getByRole('dialog', { name: 'Turn your phone sideways' })).toBeTruthy();
  });
});

describe('home flow', () => {
  it('hides games switched off in /admin and remembers the list for offline', async () => {
    setPref('askedName', true);
    setPref('offGames', ['hearts']);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ off: ['spades'] })))));
    render(<Home />);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Spades/ })).toBeNull());
    expect(screen.getByRole('button', { name: /^Hearts/ })).toBeTruthy();
    expect(getPrefs().offGames).toEqual(['spades']);
    vi.unstubAllGlobals();
  });

  it('a game in testing shows, marked, only to a signed-in admin, who says so when hosting it', async () => {
    setPref('askedName', true);
    const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith('/games') ? Response.json({ off: ['hearts', 'golf'], testing: ['golf'] })
      : url.endsWith('/me') ? Response.json({ id: 'u', email: 'a@example.com', role })
      : url.endsWith('/rooms') ? Response.json({ code: 'ABCDEF', gmToken: 't' })
      : Response.json({}),
    );
    vi.stubGlobal('fetch', fetch);
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
    let role = 'player';
    await refreshOffGames();
    expect([getPrefs().offGames, getPrefs().testingGames]).toEqual([['hearts', 'golf'], []]);
    role = 'admin';
    render(<Home />);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Golf/ }).textContent).toContain('Testing'));
    expect(screen.queryByRole('button', { name: /^Hearts/ })).toBeNull();
    await createRoom('golf', {}, 'Ravi', true);
    expect(fetch.mock.lastCall![1]!.headers).toMatchObject({ Authorization: 'Bearer tok' });
    vi.unstubAllGlobals();
  });

  it('never asks how drunk the group is by itself; the 🍻 chip opens it and keeps the answer', async () => {
    setPref('askedName', true);
    render(<Home />);
    const chip = await screen.findByRole('button', { name: /How drunk is the group/ });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(chip);
    const sheet = screen.getByRole('dialog', { name: 'How drunk is the group?' });
    expect(within(sheet).getAllByRole('radio')).toHaveLength(11);
    fireEvent.click(within(sheet).getByRole('radio', { name: '7' }));
    expect(sheet.textContent).toContain('7: Properly drunk');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(getPrefs().drunk).toBe(7);
    expect(chip.textContent).toBe('🍻 7/10');
    fireEvent.click(chip);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'How drunk is the group?' })).getByRole('button', { name: 'Skip' }));
    expect(getPrefs().drunk).toBe(7);
  });

  it('first visit asks for the name once; skipping is remembered', async () => {
    localStorage.removeItem('cardtable.consent');
    const { unmount } = render(<Home />);
    await screen.findByRole('button', { name: 'Your profile' });
    expect(screen.queryByRole('dialog')).toBeNull(); // the cookie banner is up: it goes first
    act(() => setConsent({ experience: false }));
    const sheet = await screen.findByRole('dialog', { name: 'What should we call you?' });
    expect(sheet.textContent).toContain('Saved on this device only');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Skip for now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    render(<Home />);
    await screen.findByRole('button', { name: 'Your profile' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('profile chip edits the name and can undo "Play upright anyway"', async () => {
    setName('Asha Rao');
    setPref('upright', true);
    render(<Home />);
    const chip = await screen.findByRole('button', { name: 'Your profile' });
    await waitFor(() => expect(chip.textContent).toBe('ARAsha Rao'));
    fireEvent.click(chip);
    const sheet = screen.getByRole('dialog', { name: 'Your profile' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show it again' }));
    expect(getPrefs().upright).toBe(false);
    fireEvent.click(within(sheet).getByLabelText(/Show me to people on this network/));
    expect(getPrefs().nearbyVisible).toBe(true);
    fireEvent.click(within(sheet).getByLabelText(/Dark mode/));
    expect(getPrefs().theme).toBe('dark');
    fireEvent.change(within(sheet).getByLabelText('Your name'), { target: { value: 'Meera' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(getProfile().name).toBe('Meera');
    await waitFor(() => expect(chip.textContent).toBe('MMeera'));
  });

  it("signed out, the profile sheet shows this phone's XP and a sign-in; signed in, the chip opens the profile page", async () => {
    setName('Asha');
    localStorage.setItem('cardtable.progress', JSON.stringify({ pending: [{ id: 'x', gameId: 'hearts', won: true, players: 4, playedAt: new Date().toISOString(), xp: 120 }], seen: [] }));
    const { unmount } = render(<Home />);
    fireEvent.click(await screen.findByRole('button', { name: 'Your profile' }));
    const sheet = screen.getByRole('dialog', { name: 'Your profile' });
    expect(within(sheet).getByRole('progressbar').getAttribute('aria-label')).toBe('Level 2: 20 of 150 XP to level 3');
    expect(within(sheet).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toMatch(/^\/signin\?next=/);
    unmount();
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 500 }))));
    render(<Home />);
    fireEvent.click(await screen.findByRole('button', { name: 'Your profile' }));
    expect(push).toHaveBeenCalledWith('/profile');
    expect(screen.queryByRole('dialog', { name: 'Your profile' })).toBeNull();
  });

  it('home → game sheet → play on this phone or online; the join card knows the name', async () => {
    setName('Asha');
    setPref('askedName', true);
    render(<Home />);
    expect(await screen.findByRole('button', { name: 'Join as Asha' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Judgement/ }));
    const sheet = screen.getByRole('dialog', { name: 'Judgement' });
    expect(within(sheet).getByRole('link', { name: /Play on this phone/ }).getAttribute('href')).toBe('/play?t=judgement');
    expect(within(sheet).getByRole('link', { name: /Play online with friends/ }).getAttribute('href')).toBe('/create?t=judgement');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Full rules' }));
    expect(screen.getByRole('dialog', { name: 'How to play Judgement' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(sheet).getByRole('link', { name: /Play on this phone/ }));
    expect(getPrefs().lastGame).toBe('judgement');
  });

  it('one-player games offer only "Play now"', async () => {
    setPref('askedName', true);
    render(<Home />);
    fireEvent.click(await screen.findByRole('button', { name: /Solitaire/ }));
    const sheet = screen.getByRole('dialog', { name: /Solitaire/ });
    expect(within(sheet).getByRole('link', { name: /Play now/ })).toBeTruthy();
    expect(within(sheet).queryByRole('link', { name: /online/ })).toBeNull();
  });

  it('the host picking the next game for a room: online games only, links carry the room, no pass-and-play', async () => {
    setPref('askedName', true);
    history.replaceState(null, '', '/?room=ABC234');
    render(<Home />);
    expect((await screen.findByRole('link', { name: 'Back to the room' })).getAttribute('href')).toBe('/room#ABC234');
    expect(screen.queryByRole('button', { name: /^Solitaire/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Judgement/ }));
    const sheet = screen.getByRole('dialog', { name: 'Judgement' });
    expect(within(sheet).getByRole('link', { name: /Play this next/ }).getAttribute('href')).toBe('/create?t=judgement&room=ABC234');
    expect(within(sheet).queryByRole('link', { name: /on this phone/ })).toBeNull();
    history.replaceState(null, '', '/');
  });

  it('game of the week holds from Monday to Sunday, moves on, and skips a game that is off', () => {
    const monday = Date.UTC(2026, 11, 21);
    const now = gameOfTheWeek([], monday)!;
    expect(gameOfTheWeek([], monday + 7 * 86_400_000 - 1)).toBe(now);
    expect(gameOfTheWeek([], monday - 1)).not.toBe(now);
    expect(gameOfTheWeek([now], monday)).not.toBe(now);
    expect(POPULAR).not.toContain(now);
  });

  it('every game has a share image (pnpm og)', () => {
    for (const id of Object.keys(CATALOG)) expect(existsSync(`public/og/${id}.png`), id).toBe(true);
  });
});
