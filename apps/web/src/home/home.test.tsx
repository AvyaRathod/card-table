import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Create } from '../lobby/Create';
import { Join } from '../lobby/Join';
import { PlaySetup } from '../lobby/PlaySetup';
import { getPrefs, getProfile, setDrunkAsked, setName, setPref } from '../profile';
import { OrientationPrompt } from '../table/Orientation';
import { Home } from './Home';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => (localStorage.clear(), sessionStorage.clear(), setDrunkAsked())); // the drunk question has its own test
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
  it('asks how drunk the group is first, once per visit; Skip works; joiners are never asked', async () => {
    sessionStorage.clear();
    const { unmount } = render(<Home />);
    const sheet = await screen.findByRole('dialog', { name: 'How drunk is the group?' });
    expect(within(sheet).getAllByRole('radio')).toHaveLength(11);
    fireEvent.click(within(sheet).getByRole('radio', { name: '7' }));
    expect(sheet.textContent).toContain('7: Properly drunk');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(getPrefs().drunk).toBe(7);
    // The name question comes next, then the chip shows the answer and reopens the question.
    await screen.findByRole('dialog', { name: 'What should we call you?' });
    expect(screen.getByRole('button', { name: /How drunk is the group/ }).textContent).toBe('🍻 7/10');
    unmount();
    render(<Home />); // same visit: not asked again
    await screen.findByRole('button', { name: 'Your profile' });
    expect(screen.queryByRole('dialog', { name: 'How drunk is the group?' })).toBeNull();
    cleanup();
    sessionStorage.clear(); // a new visit asks again; Skip keeps the old answer
    render(<Home />);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'How drunk is the group?' })).getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('dialog', { name: 'How drunk is the group?' })).toBeNull();
    expect(getPrefs().drunk).toBe(7);
  });

  it('first visit asks for the name once; skipping is remembered', async () => {
    const { unmount } = render(<Home />);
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
    expect(getPrefs().nearbyVisible).toBe(false);
    fireEvent.change(within(sheet).getByLabelText('Your name'), { target: { value: 'Meera' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(getProfile().name).toBe('Meera');
    await waitFor(() => expect(chip.textContent).toBe('MMeera'));
  });

  it('home → game sheet → play on this phone or online; the join card knows the name', async () => {
    setName('Asha');
    setPref('askedName', true);
    render(<Home />);
    expect(await screen.findByRole('button', { name: 'Join as Asha' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Judgement/ }));
    const sheet = screen.getByRole('dialog', { name: 'Judgement' });
    expect(within(sheet).getByRole('link', { name: /Play on this phone/ }).getAttribute('href')).toBe('/play?t=judgement');
    expect(within(sheet).getByRole('link', { name: /Play online with friends/ }).getAttribute('href')).toBe('/create?t=judgement');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Full rules' }));
    expect(screen.getByRole('dialog', { name: 'How to play Judgement' })).toBeTruthy();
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
});
