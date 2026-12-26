import { BEATEN } from '@cardtable/rules';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { act, connect, expireTurn, lobby } from './helpers';

/** The room's clock runs out: the step moves on. */
const timeUp = async (stub: Parameters<typeof expireTurn>[0]) => (await expireTurn(stub), await runDurableObjectAlarm(stub));

it('Ten Rush: the first to arrive gets the card, picks for a drop stay secret, and no phone is sent a face-down card', async () => {
  const { code, gm, p, pWelcome, stub } = await lobby(1, { game: 'ten-rush' });
  gm.send(act('go', { type: 'start' }));
  await gm.answer('go');
  const ten = () => runInDurableObject(stub, (room) => room.rs!.ten!);
  expect((await runInDurableObject(stub, (room) => room.turnAt! - Date.now()))).toBeGreaterThan(0); // the 3, 2, 1 runs
  await timeUp(stub);
  await gm.until('rules');
  await p.until('rules');
  /** Face-down cards named in anything a phone was sent (`from` = messages to skip). */
  const leaks = async (phones: { c: typeof gm; from: number }[]) => {
    const secret = Object.values((await ten()).piles).flat();
    return phones.flatMap(({ c, from }) => secret.filter((id) => JSON.stringify(c.all.slice(from)).includes(`"${id}"`)));
  };
  expect(await leaks([gm, p].map((c) => ({ c, from: 0 })))).toEqual([]); // the real deal
  const phones = [gm, p].map((c) => ({ c, from: c.all.length })); // from here on, cards set by hand
  await runInDurableObject(stub, (room) => {
    const t = room.rs!.ten!;
    t.step = 'play';
    t.spots = ['7S', '3H', '7D', '2S', '4S', 'KS', 'QS', 'JS'].map((c, i) => ({ card: `${c}#0`, by: i < 4 ? 's1' : 's2', under: null }));
    t.piles = { s1: ['6H#0', '6D#0', '10D#0', '9D#0', '6C#0'], s2: ['5H#0', '8C#0', '8D#0'] };
  });
  gm.send(act('first', { type: 'cover', cards: ['7S#0', '3H#0'] }));
  expect(await gm.answer('first')).toMatchObject({ type: 'event', event: { actor: 's1' } });
  p.send(act('late', { type: 'cover', cards: ['7D#0', '3H#0'] }));
  expect(await p.answer('late')).toMatchObject({ type: 'reject', reason: BEATEN });
  expect((await ten()).piles.s2).toHaveLength(3);

  await runInDurableObject(stub, (room) => void (room.rs!.ten!.step = 'drop'));
  p.send(act('lay', { type: 'lay', spot: 5 }));
  await p.answer('lay');
  const back = await connect(code, '10.0.0.2');
  back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
  expect((await back.next('welcome')).snapshot!.rules!.ten).toMatchObject({ step: 'drop', chosen: ['s2'], left: { s1: 3, s2: 3 } });
  while (!gm.all.some((m) => m.type === 'event' && m.event.kind === 'rules' && m.event.action?.type === 'lay')) await gm.next('event');
  expect(await leaks([...phones, { c: back, from: 0 }])).toEqual([]);
  expect(JSON.stringify([gm, p, back].map((c) => c.all))).not.toContain('"spot"');
  await timeUp(stub); // the host never picked: both cards land anyway
  expect(Object.values((await ten()).piles).map((x) => x.length)).toEqual([2, 2]);

  gm.send(act('bye', { type: 'remove', seat: 's2' }));
  await gm.answer('bye');
  expect(await runInDurableObject(stub, (room) => [room.state!.phase, room.rs!.winners])).toEqual(['ended', ['s1']]);
});
