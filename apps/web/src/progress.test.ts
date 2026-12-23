import { XP, xpFor } from '@cardtable/templates';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@cardtable/schema';
import { type Award, MIN_PLAY_MS, noteStarted, onAward, recordFinished, recordGame, sync, totalXp } from './progress';

const signIn = () => localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600 }));
const pending = () => JSON.parse(localStorage.getItem('cardtable.progress') ?? '{}').pending ?? [];
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const snap = (over: Partial<Snapshot> = {}) =>
  ({
    def: { id: 'hearts' },
    seats: ['s1', 's2', 's3', 's4'].map((id) => ({ id, name: id, role: id === 's1' ? 'gm' : 'player', plays: true })),
    phase: 'ended',
    seq: 40,
    deckHash: 'abc',
    rules: { winners: ['s2'] },
    ...over,
  }) as unknown as Snapshot;

// These tests keep a guest's XP on the phone: the cookie banner's "experience" choice (consent.ts).
beforeEach(() => (localStorage.setItem('cardtable.consent', '{"experience":true}'), vi.stubGlobal('fetch', vi.fn(() => reply(500, {})))));
afterEach(() => (vi.unstubAllGlobals(), localStorage.clear()));

describe('progress on this device', () => {
  it('a guest keeps every finished game, counted once each, and is shown the award', () => {
    const awards: Award[] = [];
    const off = onAward((a) => awards.push(a));
    recordGame('g1', 'hearts', { won: true, players: 4 });
    expect(recordGame('g1', 'hearts', { won: true, players: 4 })).toBeNull(); // the same game again (a reload)
    recordGame('g2', 'truth-or-dare', { won: null, players: 1 });
    off();
    expect(totalXp()).toBe(xpFor({ won: true, players: 4 }) + XP.finish);
    expect(awards.map((a) => [a.before, a.after])).toEqual([
      [0, xpFor({ won: true, players: 4 })],
      [xpFor({ won: true, players: 4 }), totalXp()],
    ]);
    expect(fetch).not.toHaveBeenCalled(); // signed out: nothing is sent
  });

  it("a finished game counts for the device's seat: a win only if the rules name it; a host who does not play gets nothing", () => {
    expect(recordFinished(snap(), 's2')).toMatchObject({ gameId: 'hearts', won: true, players: 4 });
    expect(recordFinished(snap({ deckHash: 'other' }), 's1')).toMatchObject({ won: false });
    expect(recordFinished(snap({ deckHash: 'party', rules: undefined }), 's1')).toMatchObject({ won: null });
    const host = snap({ deckHash: 'h' });
    host.seats[0]!.plays = false;
    expect(recordFinished(host, 's1')).toBeNull();
  });

  it('ending a game straight away earns nothing, unless someone won it; played long enough, it counts', () => {
    vi.useFakeTimers();
    const quit = snap({ deckHash: 'quit', rules: undefined });
    noteStarted(quit);
    noteStarted(snap({ deckHash: 'won' }));
    expect(recordFinished(quit, 's1')).toBeNull();
    expect(recordFinished(snap({ deckHash: 'won' }), 's2')).toMatchObject({ won: true });
    vi.advanceTimersByTime(MIN_PLAY_MS);
    noteStarted(quit); // seen again after a reload: the first time stands
    expect(recordFinished(quit, 's1')).toMatchObject({ won: null });
    vi.useRealTimers();
  });

  it('signed in: waiting games go to the account, which then gives the total; a failed send keeps them for later', async () => {
    recordGame('guest-game', 'hearts', { won: false, players: 2 }); // played before signing in
    signIn();
    await sync(); // server down
    expect(pending()).toHaveLength(1);
    const post = vi.fn((_url: string, init?: RequestInit) => reply(200, { ok: true, added: JSON.parse(String(init?.body)).results.length, xp: 500 }));
    vi.stubGlobal('fetch', post);
    await sync();
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/me\/results$/), expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer t' }) }));
    expect(JSON.parse(String(post.mock.calls[0]![1]!.body)).results[0]).toMatchObject({ gameId: 'hearts', won: false, players: 2 });
    expect(pending()).toEqual([]);
    expect(totalXp()).toBe(500);
  });
});
