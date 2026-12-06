import { MIN_ANSWERS, PACKS, fillBlankDef } from '@cardtable/templates';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { Room } from '../src/room';
import { BASE } from './helpers';

type Card = { id: string; text: string };
const KEY = { 'x-admin-key': 'test-admin-key' };
const call = (method: string, path = '', body?: unknown, headers: Record<string, string> = KEY) =>
  SELF.fetch(`${BASE}/cards${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
const list = async () => ((await (await call('GET')).json()) as { cards: Card[] }).cards;
const clear = async () => {
  for (const c of await list()) await call('DELETE', `/${c.id}`);
};

describe('shared cards', () => {
  it('needs the admin key to write; GET is public', async () => {
    await clear();
    expect((await call('POST', '', { text: 'x' }, {})).status).toBe(401);
    expect((await call('POST', '', { text: 'x' }, { 'x-admin-key': 'nope' })).status).toBe(401);
    expect((await call('GET', '', undefined, {})).status).toBe(200);
    expect(await list()).toEqual([]);
  });

  it('refuses every write when ADMIN_KEY is unset (fail closed)', async () => {
    const res = await worker.fetch(new Request(`${BASE}/cards`, { method: 'POST', headers: KEY, body: JSON.stringify({ text: 'x' }) }), { ...env, ADMIN_KEY: undefined });
    expect(res.status).toBe(403);
  });

  it('validates, trims and dedupes ignoring case; caps the list', async () => {
    await clear();
    expect((await call('POST', '', { text: '   ' })).status).toBe(400);
    expect((await call('POST', '', { text: 'x'.repeat(151) })).status).toBe(400);
    expect((await call('POST', '', { texts: [] })).status).toBe(400);
    expect((await call('POST', '', { text: 'hi', extra: 1 })).status).toBe(400);
    const r = await call('POST', '', { texts: ['  A cat ', 'a CAT', 'A dog'] });
    expect(r.status).toBe(200);
    expect((await list()).map((c) => c.text)).toEqual(['A cat', 'A dog']);
    const big = Array.from({ length: 999 }, (_, i) => `card ${i}`);
    expect((await call('POST', '', { texts: big })).status).toBe(400); // 2 + 999 > 1000
    expect(await list()).toHaveLength(2);
  });

  it('edits and deletes by id; persists across object instances', async () => {
    await clear();
    await call('POST', '', { texts: ['one', 'two'] });
    const [one, two] = await list();
    expect((await call('PATCH', `/${one!.id}`, { text: 'TWO' })).status).toBe(409);
    expect((await call('PATCH', `/${one!.id}`, { text: 'uno' })).status).toBe(200);
    expect((await call('DELETE', `/${two!.id}`)).status).toBe(200);
    expect((await call('DELETE', `/${two!.id}`)).status).toBe(404);
    expect((await call('DELETE', '')).status).toBe(404);
    // A fresh stub (another instance handle) reads the same durable storage.
    const again = await env.CARDS.get(env.CARDS.idFromName('global')).list();
    expect(again).toEqual([{ id: one!.id, text: 'uno' }]);
  });
});

describe('Fill the Blank room with shared cards', () => {
  const create = (answers: string) => SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game: 'fill-blank', options: { answers }, name: 'Avya' }) });
  const defOf = (code: string) => runInDurableObject(env.ROOM.get(env.ROOM.idFromName(code)), async (r: Room) => r.meta!.def);

  it('snapshots the shared list into the def at creation', async () => {
    await clear();
    expect((await create('shared')).status).toBe(400); // none yet
    const mine = Array.from({ length: MIN_ANSWERS }, (_, i) => `My card ${i}`);
    await call('POST', '', { texts: mine });
    const { code } = (await (await create('shared')).json()) as { code: string };
    const def = await defOf(code);
    expect(def.deck).toMatchObject({ base: 'text', answers: MIN_ANSWERS, customAnswers: mine });
    expect(def.players.max).toBe(3);

    const both = await defOf(((await (await create('both')).json()) as { code: string }).code);
    expect(both.deck).toMatchObject({ answers: PACKS.family!.answers.length + MIN_ANSWERS });
    // Later edits don't change a running game.
    await clear();
    expect((await defOf(code)).deck).toMatchObject({ customAnswers: mine });
  });
});
