import type { GameState, RedactedEvent } from '@cardtable/schema';
import { kaaliTeeri } from '@cardtable/templates';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import { type Client, act, started } from './helpers';

const id = (code: string) => `${code}#0`;
const roomState = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (room: Room) => ({ state: room.state as GameState, rs: room.rs }));
async function events(c: Client, reqId: string): Promise<RedactedEvent> {
  const m = await c.answer(reqId);
  if (m.type !== 'event') throw new Error(`rejected: ${m.type === 'reject' ? m.reason : m.type}`);
  return m.event;
}

describe('Kaali Teeri through the room', () => {
  it('bid, pass, chooseTrump and callPartners are accepted; the partner stays secret until the card is played', async () => {
    const r = await started(3, { def: kaaliTeeri });
    const { gm, stub } = r;
    const [p2, p3, p4] = r.players as [Client, Client, Client];
    for (const c of [gm, p2, p3, p4]) await c.until('rules');
    expect((await roomState(stub)).rs).toMatchObject({ phase: 'bid', auction: { opening: 125, max: 250 } });

    gm.send(act('b1', { type: 'bid', amount: 125 }));
    expect(await events(gm, 'b1')).toMatchObject({ kind: 'turn', seat: 's2' });
    p2.send(act('low', { type: 'bid', amount: 125 }));
    expect(await p2.answer('low')).toMatchObject({ type: 'reject', reason: 'bid at least 130' });
    p3.send(act('early', { type: 'pass' }));
    expect(await p3.answer('early')).toMatchObject({ type: 'reject' });
    p2.send(act('b2', { type: 'bid', amount: 130 }));
    await events(p2, 'b2');
    p3.send(act('x3', { type: 'pass' }));
    await events(p3, 'x3');
    p4.send(act('x4', { type: 'pass' }));
    await events(p4, 'x4');
    gm.send(act('x1', { type: 'pass' }));
    await events(gm, 'x1');
    expect((await roomState(stub)).rs).toMatchObject({ phase: 'chooseTrump', prompt: { kind: 'chooseTrump', seat: 's2' }, auction: { high: 130, bidder: 's2' } });

    p2.send(act('t', { type: 'chooseTrump', suit: 'H' }));
    await events(p2, 't');
    expect((await roomState(stub)).rs).toMatchObject({ trump: 'H', prompt: { kind: 'callPartners', seat: 's2' } });
    const { state } = await roomState(stub);
    const held = (s: string) => state.zones[`hand@${s}`]!.cards.map((c) => c.id);
    const called = ['AS', 'AH', 'AD', 'AC', 'KS', 'KH'].find((c) => !held('s2').includes(id(c)))!;
    const holder = ['s1', 's3', 's4'].find((s) => held(s).includes(id(called)))!;
    p2.send(act('c', { type: 'callPartners', cards: [called] }));
    const first = await events(p2, 'c');
    expect(first.kind === 'rules' ? first : await p2.until('rules')).toMatchObject({
      kind: 'rules',
      action: { type: 'callPartners', cards: [called] },
      view: { phase: 'play', trump: 'H', auction: { partnerCards: [called], partners: [] } },
    });
    // Nobody but the holder has ever been sent the called card's id: the partner is secret until it is played.
    for (const [c, seat] of [[gm, 's1'], [p2, 's2'], [p3, 's3'], [p4, 's4']] as const) {
      if (c !== p2) while (((await c.until('rules')) as Extract<RedactedEvent, { kind: 'rules' }>).view.phase !== 'play');
      expect(JSON.stringify(c.all).includes(id(called))).toBe(seat === holder);
    }
    expect((await roomState(stub)).rs).toMatchObject({ phase: 'play', auction: { partners: [] } });
  });
});
