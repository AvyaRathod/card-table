import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordGame } from '../progress';
import { XpAward } from './XpAward';

beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{"xp":0}')))));
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear()));

describe('end-of-game XP', () => {
  it('a guest sees the XP, the level bar and the ask to sign in', async () => {
    render(<XpAward />);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => void recordGame('g', 'hearts', { won: true, players: 4 }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('+56 XP');
    expect(dialog.textContent).toContain('you won');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('56');
    expect(dialog.textContent).toContain('To save your progress and compete with your friends, please sign in.');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toMatch(/^\/signin\?next=/);
    act(() => screen.getByRole('button', { name: 'Not now' }).click());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('signed in, it says the game is saved', async () => {
    localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
    render(<XpAward />);
    act(() => void recordGame('g', 'truth-or-dare', { won: null, players: 1 }));
    expect((await screen.findByRole('dialog')).textContent).toContain('Saved to your profile.');
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });
});
