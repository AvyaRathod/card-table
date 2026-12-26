import { SELF, createExecutionContext, env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { BASE, PLAYER_ID, accessToken, asAdmin, createRoom, lobby } from './helpers';

const put = async (game: string, stage: unknown, headers?: Record<string, string>) =>
  SELF.fetch(`${BASE}/admin/api/games/${game}`, { method: 'PUT', headers: headers ?? (await asAdmin()), body: JSON.stringify({ stage }) });
const off = async () => ((await (await SELF.fetch(`${BASE}/games`)).json()) as { off: string[] }).off;
const adminGet = (token: string) => SELF.fetch(`${BASE}/admin/api/games`, { headers: { Authorization: `Bearer ${token}` } });

describe('admin sign-in (Supabase token)', () => {
  it('lets in only a valid token for an allowed email', async () => {
    expect((await SELF.fetch(`${BASE}/admin/api/games`)).status).toBe(401);
    expect((await adminGet(await accessToken())).status).toBe(200);
    expect((await adminGet(await accessToken(PLAYER_ID))).status).toBe(403); // signed in, but a player
    expect((await adminGet(await accessToken('00000000-0000-4000-8000-000000000000'))).status).toBe(401); // no such user
    expect((await adminGet(await accessToken(undefined, { aud: 'another-app' }))).status).toBe(401);
    expect((await adminGet(await accessToken(undefined, { iss: 'https://evil.supabase.co/auth/v1' }))).status).toBe(401);
    expect((await adminGet(await accessToken(undefined, { exp: Math.floor(Date.now() / 1000) - 60 }))).status).toBe(401);
    expect((await adminGet('not-a-token')).status).toBe(401);
  });

  it('a token signed with another key is refused', async () => {
    const [head, body] = (await accessToken()).split('.');
    const forged = `${head}.${body}.${btoa('nope').replace(/=/g, '')}`;
    expect((await adminGet(forged)).status).toBe(401);
  });

  it('fails closed when Supabase is not configured', async () => {
    const req = new Request(`${BASE}/admin/api/games`, { headers: await asAdmin() });
    expect((await worker.fetch(req, { ...env, SUPABASE_URL: undefined }, createExecutionContext())).status).toBe(401);
  });
});

describe('GET /me', () => {
  it('says who the token belongs to and their role; sign-ups are players', async () => {
    const me = (headers: Record<string, string>) => SELF.fetch(`${BASE}/me`, { headers });
    expect((await me({})).status).toBe(401);
    expect(await (await me(await asAdmin())).json()).toMatchObject({ email: 'admin@example.com', role: 'admin' });
    expect(await (await me(await asAdmin(PLAYER_ID))).json()).toMatchObject({ email: 'player@example.com', role: 'player' });
  });
});

describe('game switches', () => {
  it('switching a game off hides it from GET /games and refuses new rooms; on again allows them', async () => {
    expect(await off()).not.toContain('rummy-13');
    const r = await put('rummy-13', 'off');
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ gameId: 'rummy-13', stage: 'off', updatedBy: 'admin@example.com' });
    expect(await off()).toContain('rummy-13');
    const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game: 'rummy-13', name: 'Avya' }) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'this game is switched off' });
    const { games } = (await (await adminGet(await accessToken())).json()) as { games: { gameId: string; stage: string }[] };
    expect(games).toContainEqual(expect.objectContaining({ gameId: 'rummy-13', stage: 'off' }));
    expect((await put('rummy-13', 'live')).status).toBe(200);
    expect(await off()).not.toContain('rummy-13');
    await createRoom();
  });

  it('a game in testing is hidden from everyone, but an admin can host it, as a new room and as the next game', async () => {
    expect((await put('golf', 'testing')).status).toBe(200);
    const { off, testing } = (await (await SELF.fetch(`${BASE}/games`)).json()) as { off: string[]; testing: string[] };
    expect([off.includes('golf'), testing]).toEqual([true, ['golf']]);
    const host = (path: string, body: object, headers: Record<string, string> = {}) => SELF.fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify({ game: 'golf', ...body }) });
    expect((await host('/rooms', {})).status).toBe(403);
    expect((await host('/rooms', {}, await asAdmin(PLAYER_ID))).status).toBe(403);
    expect((await host('/rooms', {}, await asAdmin())).status).toBe(201);
    const { code, gmToken } = await createRoom();
    expect((await host(`/rooms/${code}/next`, { gmToken })).status).toBe(403);
    expect((await host(`/rooms/${code}/next`, { gmToken }, await asAdmin())).status).toBe(200);
    // Off is off for admins too.
    await put('golf', 'off');
    expect((await host('/rooms', {}, await asAdmin())).status).toBe(403);
    await put('golf', 'live');
    expect((await host('/rooms', {})).status).toBe(201);
  });

  it('refuses non-admins, unknown games and bad bodies', async () => {
    expect((await put('rummy-13', 'off', {})).status).toBe(401);
    expect((await put('rummy-13', 'off', await asAdmin(PLAYER_ID))).status).toBe(403);
    expect((await put('no-such-game', 'off')).status).toBe(404);
    expect((await put('rummy-13', true)).status).toBe(400);
    expect(await off()).not.toContain('rummy-13');
  });
});

describe('go-live checklists', () => {
  const save = async (game: string, body: unknown, headers?: Record<string, string>) =>
    SELF.fetch(`${BASE}/admin/api/checklists/${game}`, { method: 'PUT', headers: headers ?? (await asAdmin()), body: JSON.stringify(body) });
  const get = async () => ((await (await SELF.fetch(`${BASE}/admin/api/checklists`, { headers: await asAdmin() })).json()) as { checklists: { gameId: string; done: string[]; note: string }[] }).checklists;

  it('keeps ticks and the note apart, and ticks sent at once all count', async () => {
    expect(await get()).toEqual([]);
    await save('scat', { note: ' Knock is unclear ' });
    await Promise.all(['join', 'rules', 'again', 'rules'].map((item) => save('scat', { item, done: true })));
    await save('scat', { item: 'again', done: false });
    const [row, ...rest] = await get();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ gameId: 'scat', note: 'Knock is unclear', updatedBy: 'admin@example.com' });
    expect([...row!.done].sort()).toEqual(['join', 'rules']);
  });

  it('is for admins only and refuses bad input', async () => {
    expect((await SELF.fetch(`${BASE}/admin/api/checklists`)).status).toBe(401);
    expect((await save('scat', { item: 'join', done: true }, await asAdmin(PLAYER_ID))).status).toBe(403);
    expect((await save('no-such-game', { item: 'join', done: true })).status).toBe(404);
    for (const bad of [null, {}, { item: 'join' }, { item: 'No spaces', done: true }, { note: 'x'.repeat(2001) }]) expect((await save('scat', bad)).status).toBe(400);
  });
});

describe('GET /admin/api/stats', () => {
  type Count = { gameId: string; games: number; finished: number; rounds: number; players: number };
  type Stats = Record<'week' | 'month' | 'all', { accounts: number; games: Count[] }>;
  const get = async () => (await (await SELF.fetch(`${BASE}/admin/api/stats`, { headers: await asAdmin() })).json()) as Stats;

  it('counts a room’s games by game: players, rounds, finished; admins only', async () => {
    expect((await SELF.fetch(`${BASE}/admin/api/stats`)).status).toBe(401);
    expect((await SELF.fetch(`${BASE}/admin/api/stats`, { headers: await asAdmin(PLAYER_ID) })).status).toBe(403);
    const t = await lobby(2, { game: 'trivia', options: {} });
    const count = async () => (await get()).week.games.find((g) => g.gameId === 'trivia');
    expect(await count()).toBeUndefined(); // a room nobody started isn't a game
    t.gm.send({ type: 'intent', reqId: 'go', intent: { type: 'start' } });
    await vi.waitFor(async () => expect(await count()).toEqual({ gameId: 'trivia', games: 1, finished: 0, rounds: 1, players: 3 }));
    [t.gm, ...t.players].forEach((p, i) => p.send({ type: 'intent', reqId: `pick${i}`, intent: { type: 'pick', group: 0 } }));
    await t.gm.answer('pick0');
    await vi.waitFor(async () => {
      t.gm.send({ type: 'intent', reqId: crypto.randomUUID(), intent: { type: 'done' } });
      expect((await count())?.rounds).toBeGreaterThan(1);
    });
    t.gm.send({ type: 'intent', reqId: 'end', intent: { type: 'end' } });
    await vi.waitFor(async () => expect(await count()).toMatchObject({ games: 1, finished: 1 }));
    const all = await get();
    expect(all.all.games).toEqual(all.week.games);
    expect(all.all.accounts).toBeGreaterThanOrEqual(3);
  });
});
