import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { engine, seededRng } from '@cardtable/engine';
import { resolveGame } from '@cardtable/templates';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { Versus } from './Versus';
import { read, write } from './store';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => (cleanup(), localStorage.clear(), vi.unstubAllGlobals(), (location.hash = '')));

describe('solitaire versus', () => {
  it('one seed deals one table', () => {
    const r = resolveGame('klondike', { level: 'medium' }, 'local');
    if (!r.ok) throw new Error(r.error);
    const deal = () => new InProcessTransport(engine, r.def, [{ id: 's1', name: 'A', role: 'gm', plays: true }], seededRng(42)).save().now.state.zones;
    expect(deal()).toEqual(deal());
  });

  it('a friend starts, finishes now, and the result is sent', async () => {
    const view = { level: 'medium', version: 2, seed: 42, from: 'Asha', creator: false, finished: 1, results: null as unknown };
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/result')) {
        const body = JSON.parse(init.body as string) as { result: object; name: string };
        sent.push(body);
        view.results = [{ ...body.result, name: body.name, you: true }, { won: true, moves: 90, undos: 0, seconds: 60, home: 52, name: 'Asha', you: false }];
      }
      return new Response(JSON.stringify(view));
    }));
    vi.stubGlobal('confirm', () => true);
    location.hash = 'ABC234';
    render(<Versus />);
    await screen.findByText('Asha challenges you');
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ben' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start my game' }));
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Finish now' }));
    await screen.findByText('Leaderboard');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: 'Ben', result: { won: false, home: 0, moves: 0 } });
    expect(read('ABC234')!.saved).toBeUndefined();
  });

  it('an unsent result is never played again', async () => {
    write('ABC234', { player: 'p'.repeat(36), name: 'Ben', startedAt: 1, result: { won: false, moves: 3, undos: 0, seconds: 65, home: 2 } });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/result')) throw new Error('offline');
      return new Response(JSON.stringify({ level: 'medium', version: 2, seed: 42, from: 'Asha', creator: false, finished: 0, results: null }));
    }));
    location.hash = 'ABC234';
    render(<Versus />);
    await screen.findByText(/Could not reach the server/);
    expect(screen.getByText(/2 of 52 cards home in 1:05/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /my game/ })).toBeNull();
  });
});
