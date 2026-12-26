import { speedFits } from '@cardtable/rules';
import { speed } from '@cardtable/templates';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { act, connect, expireTurn, lobby } from './helpers';

it('Speed through the room: the clock turns up the first cards, one of two plays on a pile lands, and no hidden card is sent', async () => {
  const { code, gm, p, pWelcome, stub } = await lobby(1, { def: speed });
  gm.send(act('go', { type: 'start' }));
  await gm.answer('go');
  expect(await runInDurableObject(stub, (room) => room.turnAt! - Date.now())).toBeLessThanOrEqual(3000);
  await expireTurn(stub);
  await runDurableObjectAlarm(stub);
  // Give both players a card for the same pile (the shuffle is random).
  const on = await runInDurableObject(stub, (room) => {
    const g = room.rs!.speed!;
    const top = g.piles[0]!.card;
    const pool = [...Object.values(g.draw).flat(), ...g.stuck.flat(), ...Object.values(g.hands).flat()].filter((c) => c && speedFits(c, top));
    for (const [i, s] of ['s1', 's2'].entries()) {
      const want = pool[i]!;
      const lists = [...Object.values(g.draw), ...g.stuck, ...Object.values(g.hands)] as (string | null)[][];
      const at = lists.find((l) => l.includes(want))!;
      at[at.indexOf(want)] = g.hands[s]![0]!;
      g.hands[s]![0] = want;
    }
    g.step = 'play';
    return { top, a: g.hands.s1![0]!, b: g.hands.s2![0]! };
  });
  gm.all.length = p.all.length = 0; // cards swapped away just now were rightly seen before
  gm.send(act('a', { type: 'speed', card: on.a, pile: 0, on: on.top }));
  p.send(act('b', { type: 'speed', card: on.b, pile: 0, on: on.top }));
  const [a, b] = [await gm.answer('a'), await p.answer('b')];
  expect([a.type, b.type].sort()).toEqual(['event', 'reject']);
  expect(a.type === 'reject' ? a : b).toMatchObject({ reason: 'beaten to it' });

  const g = (await runInDurableObject(stub, (room) => room.rs!.speed))!;
  const back = await connect(code, '10.0.0.2');
  back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
  const { snapshot } = await back.next('welcome');
  expect(snapshot!.rules!.slots).toEqual({ s2: g.hands.s2 });
  expect(snapshot!.rules!.speed!.piles).toEqual(g.piles);
  const piles = [...Object.values(g.draw).flat(), ...g.stuck.flat()];
  for (const [phone, foe] of [[gm, 's2'], [p, 's1'], [back, 's1']] as const) {
    const seen = JSON.stringify(phone.all.filter((m) => m.type !== 'reject'));
    expect([...piles, ...g.hands[foe]!].filter((id) => id && seen.includes(`"${id}"`))).toEqual([]);
  }
});
