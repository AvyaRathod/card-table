import { boomFits } from '@cardtable/rules';
import type { ServerMsg } from '@cardtable/schema';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { act, connect, expireTurn, lobby } from './helpers';

describe('Go Boom through the room', () => {
  it('no phone is sent another hand, a drawn card or the pile; a finished hand waits, then the next starts', async () => {
    const { code, gm, p, pWelcome, stub } = await lobby(1, { game: 'go-boom' });
    gm.send(act('go', { type: 'start' }));
    await gm.answer('go');
    const boom = async () => (await runInDurableObject(stub, (room) => structuredClone(room.rs!.boom)))!;
    const held: Record<string, Set<string>> = { s1: new Set(), s2: new Set() };
    const shown = new Set<string>();
    let n = 0;
    let drew = 0;
    for (let i = 0; i < 60; i++) {
      const b = await boom();
      for (const s of ['s1', 's2']) for (const c of b.hands[s]!) held[s]!.add(c);
      for (const x of b.played) shown.add(x.card);
      if (b.step === 'over' || (drew && i > 12)) break;
      if (b.step === 'won') {
        await expireTurn(stub);
        await runDurableObjectAlarm(stub);
        expect((await boom()).step).toBe('play');
        continue;
      }
      const c = b.turn === 's1' ? gm : p;
      const card = b.hands[b.turn!]!.find((x) => boomFits(x, b.start));
      if (!card) drew++;
      c.send(act(`m${++n}`, card ? { type: 'boom', act: 'play', card } : { type: 'boom', act: 'draw' }));
      expect(await c.answer(`m${n}`)).toMatchObject({ type: 'event' });
    }
    const b = await boom();
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    const { snapshot } = await back.next('welcome');
    expect(snapshot!.rules!.hands).toEqual({ s2: b.hands.s2 });
    expect(snapshot!.rules!.boom).toMatchObject({ stock: b.draw.length, counts: { s1: b.hands.s1!.length } });
    // A game that ended shows everyone the whole shuffle, to prove it was fair: only what came before that counts.
    const isEnd = (m: ServerMsg) => m.type === 'event' && m.event.kind === 'ended';
    for (const [seat, c] of [['s1', gm], ['s2', p], ...(b.step === 'over' ? [] : [['s2', back] as const])] as const) {
      const secret = [...held[seat === 's1' ? 's2' : 's1']!, ...b.draw].filter((x) => !shown.has(x));
      const end = c.all.findIndex(isEnd);
      const seen = JSON.stringify(end < 0 ? c.all : c.all.slice(0, end));
      expect(secret.length).toBeGreaterThan(0);
      expect(secret.filter((x) => seen.includes(`"${x}"`))).toEqual([]);
    }
  });
});
