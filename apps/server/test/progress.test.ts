import { XP, xpFor } from '@cardtable/templates';
import { SELF, env } from 'cloudflare:test';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { BASE, FRIEND_ID, PLAYER_ID, asAdmin } from './helpers';

const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, onnotice: () => {} });
afterAll(() => sql.end());

type Profile = {
  name: string;
  friendCode: string;
  xp: number;
  games: { gameId: string; played: number; wins: number; competitive: boolean }[];
  recent: { gameId: string; xp: number }[];
  friends: { id: string; name: string; xp: number }[];
  incoming: { id: string }[];
  outgoing: { id: string }[];
  leaderboards: Record<string, { id: string; name: string; wins: number; played: number }[]>;
};

const call = async (who: string, method: string, path: string, body?: unknown) =>
  SELF.fetch(`${BASE}${path}`, { method, headers: await asAdmin(who), body: body === undefined ? undefined : JSON.stringify(body) });
const profileOf = async (who: string) => (await (await call(who, 'GET', '/me/profile')).json()) as Profile;
const result = (gameId: string, won: boolean | null, players = 4, id = crypto.randomUUID()) => ({ id, gameId, won, players, playedAt: new Date().toISOString() });

describe('progress', () => {
  it('lives under /me/: one Worker also serves the web app, whose /profile page would hide an API at /profile', async () => {
    expect((await SELF.fetch(`${BASE}/profile`)).status).toBe(404);
    expect((await SELF.fetch(`${BASE}/me/profile`)).status).toBe(401);
  });

  it('needs a sign-in', async () => {
    expect((await SELF.fetch(`${BASE}/me/profile`)).status).toBe(401);
    expect((await SELF.fetch(`${BASE}/me/results`, { method: 'POST', body: '{"results":[]}' })).status).toBe(401);
  });

  it('stores finished games once each and works out the XP itself', async () => {
    const won = result('rummy-13', true);
    const party = { ...result('truth-or-dare', null, 6), xp: 999_999 }; // a phone's own number is ignored
    const r = await call(PLAYER_ID, 'POST', '/me/results', { results: [won, party] });
    expect(await r.json()).toEqual({ ok: true, added: 2, xp: xpFor({ won: true, players: 4 }) + xpFor({ won: null, players: 6 }) });
    // The same upload again (a retry, or the guest record sent twice) adds nothing.
    expect(await (await call(PLAYER_ID, 'POST', '/me/results', { results: [won] })).json()).toMatchObject({ added: 0 });
    const p = await profileOf(PLAYER_ID);
    expect(p.xp).toBe(XP.finish * 2 + XP.win + 8 * XP.perOther);
    expect(p.games).toEqual(
      expect.arrayContaining([
        { gameId: 'rummy-13', played: 1, wins: 1, competitive: true },
        { gameId: 'truth-or-dare', played: 1, wins: 0, competitive: false },
      ]),
    );
    expect(p.recent).toHaveLength(2);
  });

  it('still takes a result of a game that was taken out, so the rest of what a phone sends gets through', async () => {
    const before = (await profileOf(PLAYER_ID)).games.length;
    expect(await (await call(PLAYER_ID, 'POST', '/me/results', { results: [result('teen-patti', true), result('teen-patti', false)] })).json()).toMatchObject({ ok: true, added: 2 });
    const { games } = await profileOf(PLAYER_ID);
    expect(games).toHaveLength(before + 1);
    expect(games).toContainEqual({ gameId: 'teen-patti', played: 2, wins: 1, competitive: true });
  });

  it('refuses bad results without storing any of the batch', async () => {
    for (const bad of [
      { ...result('rummy-13', true), id: 'not-a-uuid' },
      result('no-such-game', true),
      { ...result('rummy-13', true), won: 'yes' },
      { ...result('rummy-13', true), players: 0 },
      { ...result('rummy-13', true), playedAt: '2020-01-01T00:00:00Z' },
    ])
      expect((await call(PLAYER_ID, 'POST', '/me/results', { results: [result('hearts', true), bad] })).status).toBe(400);
    expect((await profileOf(PLAYER_ID)).games.find((g) => g.gameId === 'hearts')).toBeUndefined();
  });

  it('friends by code: a request, accepted, then a shared leaderboard; unfriend ends it', async () => {
    await call(PLAYER_ID, 'PATCH', '/me/profile', { name: ' Asha ' });
    await call(FRIEND_ID, 'PATCH', '/me/profile', { name: 'Ben' });
    const mine = await profileOf(PLAYER_ID);
    const theirs = await profileOf(FRIEND_ID);
    expect(mine.name).toBe('Asha');
    expect(mine.friendCode).toMatch(/^[0-9A-F]{10}$/);

    expect((await call(PLAYER_ID, 'POST', '/me/friends', { code: mine.friendCode })).status).toBe(400); // yourself
    expect((await call(PLAYER_ID, 'POST', '/me/friends', { code: '0000000000' })).status).toBe(404);
    expect(await (await call(PLAYER_ID, 'POST', '/me/friends', { code: theirs.friendCode.toLowerCase() })).json()).toEqual({ ok: true, status: 'pending' });
    expect((await profileOf(PLAYER_ID)).outgoing.map((p) => p.id)).toEqual([FRIEND_ID]);
    expect((await profileOf(FRIEND_ID)).incoming.map((p) => p.id)).toEqual([PLAYER_ID]);
    // Before accepting, the friend is not on the leaderboard.
    await call(FRIEND_ID, 'POST', '/me/results', { results: [result('hearts', true), result('hearts', true)] });
    await call(PLAYER_ID, 'POST', '/me/results', { results: [result('hearts', false)] });
    expect((await profileOf(PLAYER_ID)).leaderboards.hearts!.map((e) => e.id)).toEqual([PLAYER_ID]);

    expect((await call(FRIEND_ID, 'POST', `/me/friends/${PLAYER_ID}/accept`)).status).toBe(200);
    const p = await profileOf(PLAYER_ID);
    expect(p.friends).toEqual([{ id: FRIEND_ID, name: 'Ben', xp: 2 * xpFor({ won: true, players: 4 }) }]);
    expect(p.leaderboards.hearts).toEqual([
      { id: FRIEND_ID, name: 'Ben', wins: 2, played: 2 },
      { id: PLAYER_ID, name: 'Asha', wins: 0, played: 1 },
    ]);
    expect((p.leaderboards['truth-or-dare'] ?? [])).toEqual([]); // party games have no leaderboard
    expect(Object.keys(p.leaderboards)).not.toContain('truth-or-dare');

    expect((await call(PLAYER_ID, 'DELETE', `/me/friends/${FRIEND_ID}`)).status).toBe(200);
    expect((await profileOf(FRIEND_ID)).friends).toEqual([]);
    expect((await call(PLAYER_ID, 'DELETE', `/me/friends/${FRIEND_ID}`)).status).toBe(404);
  });

  it('a friend QR makes them friends at once, both ways; not your own, not a wrong one, not an old one', async () => {
    const qr = async (who: string) => (await (await call(who, 'POST', '/me/friends/qr')).json()) as { token: string; friends: number };
    const scan = (who: string, token: unknown) => call(who, 'POST', '/me/friends/scan', { token });
    const { token, friends } = await qr(PLAYER_ID);
    expect([token.length, friends]).toEqual([22, 0]);
    expect((await qr(PLAYER_ID)).token).toBe(token); // the same while it is on show
    expect((await SELF.fetch(`${BASE}/me/friends/scan`, { method: 'POST', body: JSON.stringify({ token }) })).status).toBe(401);
    expect((await scan(PLAYER_ID, token)).status).toBe(400);
    for (const bad of ['x'.repeat(22), null, (await profileOf(PLAYER_ID)).friendCode]) expect((await scan(FRIEND_ID, bad)).status).toBe(404);

    await call(FRIEND_ID, 'POST', '/me/friends', { code: (await profileOf(PLAYER_ID)).friendCode }); // a request still waiting is settled too
    for (let i = 0; i < 2; i++) expect(await (await scan(FRIEND_ID, token)).json()).toEqual({ ok: true, name: 'Asha' });
    expect((await profileOf(PLAYER_ID)).friends.map((f) => f.id)).toEqual([FRIEND_ID]);
    const theirs = await profileOf(FRIEND_ID);
    expect([theirs.friends.map((f) => f.id), theirs.outgoing]).toEqual([[PLAYER_ID], []]);
    expect((await qr(PLAYER_ID)).friends).toBe(1);

    await call(PLAYER_ID, 'DELETE', `/me/friends/${FRIEND_ID}`);
    await sql`UPDATE profiles SET friend_qr_until = now() - interval '1 second' WHERE id = ${PLAYER_ID}::uuid`;
    expect((await scan(FRIEND_ID, token)).status).toBe(404);
    const fresh = (await qr(PLAYER_ID)).token;
    expect(fresh).not.toBe(token);
    expect((await scan(FRIEND_ID, fresh)).status).toBe(200); // with no request before it
    expect((await profileOf(FRIEND_ID)).friends.map((f) => f.id)).toEqual([PLAYER_ID]);
    await call(PLAYER_ID, 'DELETE', `/me/friends/${FRIEND_ID}`);
  });

  it('asking someone who already asked you makes you friends at once', async () => {
    const theirs = await profileOf(FRIEND_ID);
    const mine = await profileOf(PLAYER_ID);
    await call(PLAYER_ID, 'POST', '/me/friends', { code: theirs.friendCode });
    expect(await (await call(FRIEND_ID, 'POST', '/me/friends', { code: mine.friendCode })).json()).toEqual({ ok: true, status: 'accepted' });
    expect((await profileOf(FRIEND_ID)).friends.map((f) => f.id)).toEqual([PLAYER_ID]);
    expect((await profileOf(PLAYER_ID)).outgoing).toEqual([]);
  });
});
