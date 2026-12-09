import type { GameDef } from '@cardtable/schema';
import { MIN_ANSWERS, SHARED_PACK, type ContentPack } from '@cardtable/templates';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import { BASE, asAdmin } from './helpers';

type Pack = { id: string; gameId: string; name: string; builtin: boolean; enabled: boolean; items: number; on: number };
type Item = { id: number; kind: string; text: string; enabled: boolean };

const api = async (method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
  SELF.fetch(`${BASE}/admin/api${path}`, { method, headers: headers ?? (await asAdmin()), body: body === undefined ? undefined : JSON.stringify(body) });
const content = async () => ((await (await SELF.fetch(`${BASE}/content`)).json()) as { packs: ContentPack[] }).packs;
const items = async (pack: string) => ((await (await api('GET', `/packs/${pack}/items`)).json()) as { items: Item[] }).items;
const room = (game: string, options: unknown) => SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game, options, name: 'Avya' }) });
const defOf = async (res: Response) => {
  const { code } = (await res.json()) as { code: string };
  return runInDurableObject(env.ROOM.get(env.ROOM.idFromName(code)), async (r: Room) => r.meta!.def as GameDef);
};
const newPack = async (game: string, name: string) => (await (await api('POST', '/packs', { game, name })).json()) as Pack;

describe('content', () => {
  it('starts with the built-in packs; GET /content is public', async () => {
    const packs = await content();
    const couples = packs.find((p) => p.id === 'tod-couples')!;
    expect(couples).toMatchObject({ game: 'truth-or-dare', name: 'Couples' });
    expect(couples.prompts.length).toBeGreaterThan(10);
    expect(packs.find((p) => p.id === 'forehead-mixed')!.answers).toEqual([]);
  });

  it('admin only', async () => {
    expect((await api('GET', '/packs', undefined, {})).status).toBe(401);
    expect((await api('POST', '/packs', { game: 'trivia', name: 'x' }, await asAdmin('someone@example.com'))).status).toBe(401);
  });

  it('a new pack: add items (duplicates skipped, bad ones refused), play it, switch items and the pack off', async () => {
    const p = await newPack('truth-or-dare', 'Friends');
    expect(p).toMatchObject({ gameId: 'truth-or-dare', name: 'Friends', builtin: false, enabled: true });
    expect((await api('POST', `/packs/${p.id}/items`, { kind: 'prompt', texts: ['a|b'] })).status).toBe(400);
    const add = await api('POST', `/packs/${p.id}/items`, { kind: 'prompt', texts: [' t1 ', 'T1', 't2', 't3', 't4', 't5'] });
    expect(await add.json()).toEqual({ ok: true, added: 5, skipped: 1 });
    await api('POST', `/packs/${p.id}/items`, { kind: 'answer', texts: ['d1', 'd2', 'd3', 'd4'] });
    // Too few dares: the room is refused with the reason.
    expect(await (await room('truth-or-dare', { pack: p.id })).json()).toEqual({ error: expect.stringMatching(/needs at least 5/) });
    await api('POST', `/packs/${p.id}/items`, { kind: 'answer', texts: ['d5'] });
    const def = await defOf(await room('truth-or-dare', { pack: p.id }));
    expect(def.deck).toMatchObject({ pack: p.id, answers: 5, text: { prompts: ['t1', 't2', 't3', 't4', 't5'], answers: ['d1', 'd2', 'd3', 'd4', 'd5'] } });

    const [t1, t2] = (await items(p.id)).filter((i) => i.kind === 'prompt');
    expect((await api('PATCH', `/items/${t1!.id}`, { text: 'T2' })).status).toBe(409);
    expect(await (await api('PATCH', `/items/${t1!.id}`, { text: 'truth one', enabled: false })).json()).toMatchObject({ text: 'truth one', enabled: false });
    expect((await content()).find((c) => c.id === p.id)!.prompts).toEqual(['t2', 't3', 't4', 't5']);
    expect((await api('DELETE', `/items/${t2!.id}`)).status).toBe(200);
    expect((await api('DELETE', `/items/${t2!.id}`)).status).toBe(404);

    expect(await (await api('PATCH', `/packs/${p.id}`, { enabled: false })).json()).toMatchObject({ enabled: false, items: 9, on: 8 });
    expect((await content()).some((c) => c.id === p.id)).toBe(false);
    expect((await room('truth-or-dare', { pack: p.id })).status).toBe(400);
    expect((await api('DELETE', `/packs/${p.id}`)).status).toBe(200);
    expect((await api('GET', `/packs/${p.id}/items`)).status).toBe(404);
  });

  it('built-in packs: editable, can be switched off, not deleted; rooms carry the database text', async () => {
    expect(await (await api('DELETE', '/packs/tod-singles')).json()).toEqual({ error: 'built-in packs can be switched off, not deleted' });
    const [first] = await items('mlt-party');
    await api('PATCH', `/items/${first!.id}`, { text: 'adopt a llama on a whim' });
    const def = await defOf(await room('most-likely-to', {}));
    expect(def.deck.base === 'text' && def.deck.text?.prompts[0]).toBe('adopt a llama on a whim');
    await api('PATCH', '/packs/mlt-party', { enabled: false });
    expect(await (await room('most-likely-to', {})).json()).toEqual({ error: expect.stringMatching(/switched off/) });
    await api('PATCH', '/packs/mlt-party', { enabled: true });
  });

  it('checks each game’s format', async () => {
    expect((await api('POST', '/packs/trivia-general/items', { kind: 'prompt', texts: ['Just a question?'] })).status).toBe(400);
    expect(await (await api('POST', '/packs/trivia-general/items', { kind: 'prompt', texts: ['2+2?|4|3|5|22'] })).json()).toMatchObject({ added: 1 });
    expect((await api('POST', '/packs/npat-classic/items', { kind: 'prompt', texts: ['ab'] })).status).toBe(400);
    expect((await api('POST', '/packs', { game: 'hearts', name: 'x' })).status).toBe(400);
  });
});

describe('Fill the Blank shared answer cards', () => {
  it('snapshots the shared cards into the def at creation; later edits leave a running game alone', async () => {
    expect((await room('fill-blank', { answers: 'shared' })).status).toBe(400); // none yet
    const mine = Array.from({ length: MIN_ANSWERS }, (_, i) => `My card ${i}`);
    expect((await api('POST', `/packs/${SHARED_PACK}/items`, { kind: 'prompt', texts: ['x ___'] })).status).toBe(400);
    await api('POST', `/packs/${SHARED_PACK}/items`, { kind: 'answer', texts: mine });
    expect(((await (await SELF.fetch(`${BASE}/cards`)).json()) as { cards: unknown[] }).cards).toHaveLength(MIN_ANSWERS);
    const res = await room('fill-blank', { answers: 'shared' });
    const def = await defOf(res);
    expect(def.deck).toMatchObject({ base: 'text', answers: MIN_ANSWERS, customAnswers: mine, text: { answers: [] } });
    expect(def.players.max).toBe(3);
    const both = await defOf(await room('fill-blank', { answers: 'both' }));
    const family = (await content()).find((c) => c.id === 'family')!;
    expect(both.deck).toMatchObject({ answers: family.answers.length + MIN_ANSWERS });
  });
});
