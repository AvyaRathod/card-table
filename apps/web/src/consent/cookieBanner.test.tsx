import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordGame, totalXp } from '../progress';
import { CookieBanner } from './CookieBanner';
import { getConsent, reopenConsent } from './consent';

let path = '/';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
afterEach(() => (cleanup(), localStorage.clear(), (path = '/')));
const banner = () => screen.queryByRole('region', { name: 'Cookies' });
const win = { won: true, players: 2 };

describe('cookie banner', () => {
  it('asks until the visitor chooses, and can be asked again', () => {
    render(<CookieBanner />);
    expect(screen.getByText(/Always on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    expect(getConsent()).toEqual({ experience: true });
    expect(banner()).toBeNull();
    act(() => reopenConsent());
    fireEvent.click(screen.getByRole('button', { name: 'Necessary only' }));
    expect(getConsent()).toEqual({ experience: false });
    expect(banner()).toBeNull();
  });

  it('experience off: XP counts for this visit but is not kept on the phone; turning it off forgets kept XP', () => {
    render(<CookieBanner />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Save choice' }));
    recordGame('g1', 'hearts', win);
    expect(totalXp()).toBeGreaterThan(0);
    expect(localStorage.getItem('cardtable.progress')).toBeNull();
    expect(sessionStorage.getItem('cardtable.progress')).toContain('g1'); // survives a reload: the same game is not counted again

    act(() => reopenConsent());
    fireEvent.click(screen.getByRole('checkbox')); // shows the current choice (off); turn it on
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    expect(localStorage.getItem('cardtable.progress')).toContain('hearts'); // this visit's XP is kept from now on

    act(() => reopenConsent());
    fireEvent.click(screen.getByRole('button', { name: 'Necessary only' }));
    expect(localStorage.getItem('cardtable.progress')).toBeNull();
  });

  it('asks on the home page only: never over a room or a game, where nothing optional is kept meanwhile', () => {
    path = '/room';
    const view = render(<CookieBanner />);
    expect(banner()).toBeNull();
    expect(getConsent()).toBeNull();
    path = '/';
    view.rerender(<CookieBanner />);
    expect(banner()).toBeTruthy();
  });

  it('hidden once chosen', () => {
    localStorage.setItem('cardtable.consent', JSON.stringify({ experience: false }));
    render(<CookieBanner />);
    expect(banner()).toBeNull();
  });
});
