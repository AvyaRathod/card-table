import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { BASE, PLAYER_ID, asAdmin } from './helpers';

const send = (body: unknown) => SELF.fetch(`${BASE}/venue-enquiries`, { method: 'POST', body: JSON.stringify(body) });
const read = async (headers?: Record<string, string>) => SELF.fetch(`${BASE}/admin/api/inbox`, { headers });
const list = async () => ((await (await read(await asAdmin())).json()) as { venues: Record<string, unknown>[] }).venues;
const ok = { venue: ' Hop House ', name: 'Asha', area: 'Indiranagar', contact: '+91 98765 43210', note: 'Tuesdays' };

describe('venue enquiries', () => {
  it('anyone can send one; only admins read them, newest first', async () => {
    expect((await send(ok)).status).toBe(201);
    expect((await send({ ...ok, venue: 'Bean There', contact: 'a@example.com', note: undefined })).status).toBe(201);
    expect((await read()).status).toBe(401);
    expect((await read(await asAdmin(PLAYER_ID))).status).toBe(403);
    const [first, second] = await list();
    expect(first).toMatchObject({ venue: 'Bean There', contact: 'a@example.com', note: '' });
    expect(second).toMatchObject({ venue: 'Hop House', name: 'Asha', area: 'Indiranagar', contact: '+91 98765 43210', note: 'Tuesdays' });
  });

  it('refuses what is missing, too long or unreachable; a bot gets a yes and is not kept', async () => {
    const before = (await list()).length;
    for (const bad of [null, {}, { ...ok, venue: ' ' }, { ...ok, name: 7 }, { ...ok, area: 'x'.repeat(121) }, { ...ok, contact: 'call me' }, { ...ok, note: 'x'.repeat(1001) }]) expect((await send(bad)).status, JSON.stringify(bad)?.slice(0, 60)).toBe(400);
    expect((await send({ ...ok, website: 'http://spam.example' })).status).toBe(201);
    expect((await list()).length).toBe(before);
  });

  it('stops a flood', async () => {
    let last = 201;
    for (let i = 0; i < 31 && last === 201; i++) last = (await send(ok)).status;
    expect(last).toBe(429);
    expect((await list()).length).toBe(30);
  });
});

describe('game requests', () => {
  const ask = (body: unknown) => SELF.fetch(`${BASE}/game-requests`, { method: 'POST', body: JSON.stringify(body) });
  const asked = async () => ((await (await read(await asAdmin())).json()) as { games: Record<string, unknown>[] }).games;

  it('only the name is needed; the rest is kept when given', async () => {
    expect((await ask({ game: ' Carrom ' })).status).toBe(201);
    expect((await ask({ game: '28', players: '3-4', how: 'https://example.com/28', email: 'a@example.com' })).status).toBe(201);
    const [first, second] = await asked();
    expect(first).toMatchObject({ game: '28', players: '3-4', how: 'https://example.com/28', email: 'a@example.com' });
    expect(second).toMatchObject({ game: 'Carrom', players: '', how: '', email: '' });
  });

  it('refuses what makes no sense; a bot gets a yes and is not kept', async () => {
    const before = (await asked()).length;
    for (const bad of [null, { game: ' ' }, { game: 'x'.repeat(81) }, { game: 'Carrom', players: 'many' }, { game: 'Carrom', email: 'nope' }, { game: 'Carrom', how: 'x'.repeat(1001) }]) expect((await ask(bad)).status).toBe(400);
    expect((await ask({ game: 'Buy pills', website: 'x' })).status).toBe(201);
    expect((await asked()).length).toBe(before);
  });

  it('stops a flood', async () => {
    const all = await Promise.all(Array.from({ length: 25 }, () => ask({ game: 'Carrom' })));
    expect(all.every((r) => r.status === 201)).toBe(true);
    let last = 201;
    for (let i = 0; i < 110 && last === 201; i++) last = (await ask({ game: 'Carrom' })).status;
    expect(last).toBe(429);
  });
});
