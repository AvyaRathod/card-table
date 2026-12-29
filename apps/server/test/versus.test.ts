import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { BASE } from './helpers';

const post = (path: string, body: unknown) => SELF.fetch(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });
const A = 'player-a-0000000000';
const B = 'player-b-0000000000';
const result = { won: true, moves: 120, undos: 0, seconds: 200, home: 52 };

describe('solitaire versus', () => {
  it('shows results only to those who finished, best first, and keeps the first result', async () => {
    const made = await post('/challenges', { seed: 7, level: 'easy', version: 2, name: 'Asha', player: A });
    expect(made.status).toBe(201);
    const { code } = (await made.json()) as { code: string };

    const mine = await (await post(`/challenges/${code}/result`, { player: A, name: 'Asha', result })).json();
    expect(mine).toMatchObject({ creator: true, finished: 1, results: [{ name: 'Asha', you: true }] });

    const theirs = await (await post(`/challenges/${code}`, { player: B })).json();
    expect(theirs).toMatchObject({ seed: 7, from: 'Asha', creator: false, finished: 1, results: null });

    const faster = { player: B, name: 'Ben', result: { ...result, seconds: 90 } };
    await post(`/challenges/${code}/result`, faster);
    const again = await (await post(`/challenges/${code}/result`, { ...faster, result: { ...result, seconds: 1 } })).json();
    expect(again).toMatchObject({ results: [{ name: 'Ben', seconds: 90 }, { name: 'Asha' }] });
    expect(JSON.stringify(again)).not.toContain(A);
  });

  it('refuses bad input and unknown codes', async () => {
    expect((await post('/challenges', { seed: -1 })).status).toBe(400);
    expect((await post('/challenges/ABC234', { player: A })).status).toBe(404);
  });
});
