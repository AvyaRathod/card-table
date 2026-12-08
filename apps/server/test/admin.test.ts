import { SELF, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { BASE, accessToken, asAdmin, createRoom } from './helpers';

const put = async (game: string, enabled: unknown, headers?: Record<string, string>) =>
  SELF.fetch(`${BASE}/admin/api/games/${game}`, { method: 'PUT', headers: headers ?? (await asAdmin()), body: JSON.stringify({ enabled }) });
const off = async () => ((await (await SELF.fetch(`${BASE}/games`)).json()) as { off: string[] }).off;
const adminGet = (token: string) => SELF.fetch(`${BASE}/admin/api/games`, { headers: { 'Cf-Access-Jwt-Assertion': token } });

describe('admin sign-in (Cloudflare Access token)', () => {
  it('lets in only a valid token for an allowed email', async () => {
    expect((await SELF.fetch(`${BASE}/admin/api/games`)).status).toBe(401);
    expect((await adminGet(await accessToken())).status).toBe(200);
    expect((await adminGet(await accessToken('ADMIN@example.com'))).status).toBe(200); // emails ignore case
    expect((await adminGet(await accessToken('someone@example.com'))).status).toBe(401);
    expect((await adminGet(await accessToken(undefined, { aud: 'another-app' }))).status).toBe(401);
    expect((await adminGet(await accessToken(undefined, { iss: 'https://evil.cloudflareaccess.com' }))).status).toBe(401);
    expect((await adminGet(await accessToken(undefined, { exp: Math.floor(Date.now() / 1000) - 60 }))).status).toBe(401);
    expect((await adminGet('not-a-token')).status).toBe(401);
  });

  it('a token signed with another key is refused', async () => {
    const [head, body] = (await accessToken()).split('.');
    const forged = `${head}.${body}.${btoa('nope').replace(/=/g, '')}`;
    expect((await adminGet(forged)).status).toBe(401);
  });

  it('fails closed when Access is not configured', async () => {
    const req = new Request(`${BASE}/admin/api/games`, { headers: await asAdmin() });
    expect((await worker.fetch(req, { ...env, ACCESS_AUD: undefined })).status).toBe(401);
    expect((await worker.fetch(req.clone(), { ...env, ADMIN_EMAILS: '' })).status).toBe(401);
  });
});

describe('game switches', () => {
  it('switching a game off hides it from GET /games and refuses new rooms; on again allows them', async () => {
    expect(await off()).not.toContain('rummy-13');
    const r = await put('rummy-13', false);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ gameId: 'rummy-13', enabled: false, updatedBy: 'admin@example.com' });
    expect(await off()).toContain('rummy-13');
    const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game: 'rummy-13', name: 'Avya' }) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'this game is switched off' });
    const { games } = (await (await adminGet(await accessToken())).json()) as { games: { gameId: string; enabled: boolean }[] };
    expect(games).toContainEqual(expect.objectContaining({ gameId: 'rummy-13', enabled: false }));
    expect((await put('rummy-13', true)).status).toBe(200);
    expect(await off()).not.toContain('rummy-13');
    await createRoom();
  });

  it('refuses non-admins, unknown games and bad bodies', async () => {
    expect((await put('rummy-13', false, {})).status).toBe(401);
    expect((await put('rummy-13', false, await asAdmin('someone@example.com'))).status).toBe(401);
    expect((await put('no-such-game', false)).status).toBe(404);
    expect((await put('rummy-13', 'no')).status).toBe(400);
    expect(await off()).not.toContain('rummy-13');
  });
});
