// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_GAMES } from '@cardtable/templates';
import AllGamesPage from '../app/(site)/all-games/page';
import { GameForm } from './GameForm';
import { VenueForm } from './VenueForm';

afterEach(() => (cleanup(), vi.unstubAllGlobals()));

const SRC = resolve(import.meta.dirname, '..');
const files = (dir: string) => readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f)).map((f) => join(dir, f));
const imports = (file: string) =>
  [...readFileSync(join(SRC, file), 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)].map((m) => relative(SRC, resolve(SRC, file, '..', m[1]!)));
const isSite = (f: string) => f.startsWith('site/') || f.startsWith('app/(site)/');

describe('the marketing site and the app stay apart', () => {
  it('the site uses its own files, the public words about games (seo/*) and a few small shared ones, no game screens or styles', () => {
    const used = new Set([...files('site'), ...files('app/(site)')].flatMap(imports).filter((f) => !isSite(f) && !f.startsWith('seo/')));
    expect([...used].sort()).toEqual(['analytics', 'bots/games', 'fonts/bricolage.css', 'home/catalog', 'net/server', 'table/RulesBody']);
  });

  it('nothing in the app uses the site', () => {
    const all = files('.');
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((f) => !isSite(f) && imports(f).some(isSite))).toEqual([]);
  });
});

describe('the games page', () => {
  const links = () => screen.queryAllByRole('link').map((a) => a.getAttribute('href'));
  const search = (value: string) => fireEvent.change(screen.getByLabelText('Search games'), { target: { value } });

  it('lists every game with a link to its page, and narrows to one category', () => {
    render(<AllGamesPage />);
    expect(links().sort()).toEqual(ALL_GAMES.map((g) => `/games/${g.id}`).sort());
    fireEvent.click(screen.getByRole('button', { name: 'Quiz & Luck' }));
    expect(links().sort()).toEqual(['/games/housie', '/games/trivia']);
  });

  it('finds a game by another name, in any category, and says when there is none', () => {
    render(<AllGamesPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    search('tambola');
    expect(links()).toEqual(['/games/housie']);
    search('Carrom');
    expect(screen.getByRole('status').textContent).toMatch(/No game called “Carrom”/);
    expect(links()).toEqual(['/about?ask=Carrom#ask']);
  });
});

describe('the venue form', () => {
  const fill = () => {
    for (const [label, value] of [['Venue', 'Hop House'], ['Area and city', 'Indiranagar'], ['Your name', 'Asha'], ['Phone or email', 'asha@example.com']]) fireEvent.change(screen.getByLabelText(label!), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  };

  it('sends what was typed and says so', async () => {
    const fetch = vi.fn(async (_u: string, _i: RequestInit) => Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    render(<VenueForm />);
    fill();
    expect((await screen.findByRole('status')).textContent).toMatch(/Got it/);
    expect(fetch.mock.calls[0]![0]).toMatch(/\/venue-enquiries$/);
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ venue: 'Hop House', area: 'Indiranagar', name: 'Asha', contact: 'asha@example.com', note: '', website: '' });
  });

  it('keeps what was typed when it fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    render(<VenueForm />);
    fill();
    expect((await screen.findByRole('alert')).textContent).toMatch(/did not send/);
    expect((screen.getByLabelText('Venue') as HTMLInputElement).value).toBe('Hop House');
  });
});

describe('asking for a game', () => {
  const games = [{ id: 'german-whist', name: 'German Whist' }, { id: 'golf', name: 'Golf' }];
  const type = (value: string) => fireEvent.change(screen.getByLabelText('Which game?'), { target: { value } });

  it('starts with what was searched for in the app; the name alone is enough', async () => {
    history.replaceState(null, '', '/about?ask=Carrom#ask');
    const fetch = vi.fn(async (_u: string, _i: RequestInit) => Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    render(<GameForm games={games} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/on the list/)).toBeTruthy();
    expect(fetch.mock.calls[0]![0]).toMatch(/\/game-requests$/);
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ game: 'Carrom', how: '', players: '', email: '', website: '' });
    history.replaceState(null, '', '/');
  });

  it('points to a game that is already here', () => {
    render(<GameForm games={games} />);
    type('whist');
    expect(screen.getByRole('link', { name: 'Play it now' }).getAttribute('href')).toBe('/games/german-whist');
    type('car');
    expect(screen.queryByRole('link', { name: 'Play it now' })).toBeNull();
  });
});
