import { elevensLocked, elevensTakes } from '@cardtable/rules';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import { act, connect, lobby } from './helpers';

describe('Elevens through the room', () => {
  it('a bad play is refused, each phone is sent only its own hand, and a phone that comes back gets it again', async () => {
    const { code, gm, p, pWelcome, stub } = await lobby(1, { game: 'elevens' });
    const game = async () => (await runInDurableObject(stub, (room: Room) => room.rs!.elevens))!;
    gm.send(act('go', { type: 'start' }));
    await gm.answer('go');
    const start = await game();
    p.send(act('early', { type: 'elevens', card: start.hands.s2![0]!, take: [] }));
    expect(await p.answer('early')).toMatchObject({ type: 'reject' });
    gm.send(act('theirs', { type: 'elevens', card: start.hands.s2![0]!, take: [] }));
    expect(await gm.answer('theirs')).toMatchObject({ type: 'reject' });

    const hand = start.hands.s1!;
    const card = hand.find((c) => !elevensLocked(start.centre, hand, c))!;
    gm.send(act('play', { type: 'elevens', card, take: elevensTakes(start.centre, card)[0] ?? [] }));
    expect(await gm.answer('play')).toMatchObject({ type: 'event' });

    const g = await game();
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    const { snapshot } = await back.next('welcome');
    expect(snapshot!.rules!.hands).toEqual({ s2: g.hands.s2 });
    expect(snapshot!.rules!.elevens).toMatchObject({ turn: 's2', stock: g.draw.length, held: { s1: 3, s2: 4 } });
    for (const [seat, c] of [['s1', gm], ['s2', p], ['s2', back]] as const) {
      const seen = JSON.stringify(c.all);
      const secret = [...g.hands[seat === 's1' ? 's2' : 's1']!, ...g.draw];
      expect(secret.filter((id) => seen.includes(`"${id}"`))).toEqual([]);
    }
  });
});
