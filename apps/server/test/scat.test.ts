import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { act, connect, expireTurn, lobby } from './helpers';

describe('Scat through the room', () => {
  it('each phone gets its own hand only, also after coming back; the next round starts without the host', async () => {
    const { code, gm, p, players, pWelcome, stub } = await lobby(2, { game: 'scat', options: { lives: 2 } });
    gm.send(act('go', { type: 'start' }));
    await gm.answer('go');
    const scat = () => runInDurableObject(stub, (room) => structuredClone(room.rs!.scat!));
    // A 31 straight from the deal: on to the next round.
    while ((await scat()).step === 'reveal') {
      await expireTurn(stub);
      await runDurableObjectAlarm(stub);
    }
    const from = [gm, ...players].map((c) => c.all.length);
    const turn = (await scat()).turn!;
    const mover = [gm, ...players][Number(turn.slice(1)) - 1]!;
    mover.send(act('draw', { type: 'scat', act: 'draw' }));
    await mover.answer('draw');
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    const { snapshot } = await back.next('welcome');
    const now = await scat();
    expect(snapshot!.rules!.hands).toEqual({ s2: now.hands.s2 });
    const phones = [['s1', gm, from[0]!], ['s2', p, from[1]!], ['s3', players[1]!, from[2]!], ['s2', back, 0]] as const;
    if (now.step === 'play')
      for (const [seat, c, start] of phones) {
        const seen = JSON.stringify(c.all.slice(start));
        const secret = [...Object.entries(now.hands).flatMap(([s, h]) => (s === seat ? [] : h)), ...now.draw];
        expect(secret.filter((id) => seen.includes(`"${id}"`)), seat).toEqual([]);
      }

    // No turn timer here, but the hands on show have a clock of their own.
    for (let i = 0; (await scat()).step === 'play' && i < 20; i++) {
      const g = await scat();
      const c = [gm, back, players[1]!][Number(g.turn!.slice(1)) - 1]!;
      c.send(act(`m${i}`, g.taken ? { type: 'scat', act: 'discard', card: g.hands[g.turn!]![0]! } : { type: 'scat', act: g.knocker ? 'draw' : 'knock' }));
      expect(await c.answer(`m${i}`)).toMatchObject({ type: 'event' });
    }
    expect((await scat()).step).toBe('reveal');
    const round = await runInDurableObject(stub, (room) => room.rs!.round);
    await expireTurn(stub);
    await runDurableObjectAlarm(stub);
    expect(await runInDurableObject(stub, (room) => room.rs!.round)).toBe(round + 1);
  });
});
