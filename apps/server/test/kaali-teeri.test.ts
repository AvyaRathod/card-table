import type { GameState, RedactedEvent } from '@cardtable/schema';
import { kaaliTeeri, kaaliTeeriDef } from '@cardtable/templates';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import { type Client, act, alarm, expireTurn, started } from './helpers';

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

/** Answer to `reqId` must be a reject; its reason. */
async function rejected(c: Client, reqId: string) {
  const m = await c.answer(reqId);
  if (m.type !== 'reject') throw new Error(`expected a reject, got ${m.type}`);
  return m.reason;
}

const LAST: Record<string, string> = { s1: 'KH#0', s2: 'QH#0', s3: 'JH#0', s4: '10H#0' };

/** s1 takes the bid (everyone else passes), the 60s pick runs out on the alarm, then a rigged one-trick round is played out. */
async function quickRound(stub: DurableObjectStub<Room>, clients: Client[], tag: string) {
  for (let i = 0; (await roomState(stub)).rs!.phase === 'bid'; i++) {
    const turn = (await roomState(stub)).state.turn!;
    const c = clients[Number(turn.slice(1)) - 1]!;
    c.send(act(`${tag}b${i}`, turn === 's1' ? { type: 'bid', amount: 125 } : { type: 'pass' }));
    await events(c, `${tag}b${i}`);
  }
  expect((await roomState(stub)).rs).toMatchObject({ prompt: { kind: 'chooseTrump', seat: 's1' } });
  expect(await alarm(stub)).toBeGreaterThan(Date.now() + 55_000); // PICK_SECONDS, though the room has no turn timer
  await expireTurn(stub);
  await runDurableObjectAlarm(stub);
  const { rs } = await roomState(stub);
  expect(rs).toMatchObject({ phase: 'play', prompt: null });
  expect(rs!.trump).not.toBeNull();
  expect(rs!.auction!.partnerCards).toHaveLength(1);
  expect(await alarm(stub)).toBeNull();
  // One card each; every other card is already won.
  await runInDurableObject(stub, (room: Room) => {
    const s = room.state!;
    const keep = Object.values(LAST);
    const rest = Object.values(s.zones).flatMap((z) => z.cards).filter((c) => !keep.includes(c.id));
    const zones = Object.fromEntries(Object.keys(s.zones).map((k) => [k, { cards: [] as typeof rest }]));
    for (const [seat, cardId] of Object.entries(LAST)) zones[`hand@${seat}`] = { cards: [{ id: cardId, faceUp: false }] };
    zones['won@s2'] = { cards: rest };
    room.state = { ...s, zones };
  });
  for (const [seat, cardId] of Object.entries(LAST)) {
    const c = clients[Number(seat.slice(1)) - 1]!;
    c.send(act(`${tag}${seat}`, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [cardId] } }));
    await events(c, `${tag}${seat}`);
  }
  expect((await roomState(stub)).rs!.phase).toBe('summary');
}

describe('Kaali Teeri rounds through the room', () => {
  it('the pick times out on the alarm; rounds pause, deal on, and only the GM may continue or end', async () => {
    const r = await started(3, { def: kaaliTeeriDef({ rounds: 2 }) });
    const { gm, stub } = r;
    const clients = [gm, ...r.players];
    for (const c of clients) await c.until('rules');

    await quickRound(stub, clients, 'r1');
    expect((await roomState(stub)).rs).toMatchObject({ rounds: 2, history: [{ round: 1 }] });
    const pause = (await alarm(stub))!;
    expect(pause).toBeGreaterThan(Date.now() + 10_000);
    expect(pause).toBeLessThanOrEqual(Date.now() + 15_000);
    const p2 = r.players[0]!;
    p2.send(act('n2', { type: 'nextRound' }));
    expect(await rejected(p2, 'n2')).toBe('only the host can do that');
    // The pause runs out: round 2 deals and the dealer moves on.
    await expireTurn(stub);
    await runDurableObjectAlarm(stub);
    expect((await roomState(stub)).rs).toMatchObject({ round: 2, dealer: 's1', phase: 'bid' });

    await quickRound(stub, clients, 'r2');
    expect(await alarm(stub)).toBeNull(); // last round: the GM decides, no clock
    p2.send(act('e2', { type: 'endGame' }));
    expect(await rejected(p2, 'e2')).toBe('only the host can do that');
    gm.send(act('more', { type: 'continueGame', extraRounds: 3 }));
    await events(gm, 'more');
    expect((await roomState(stub)).rs).toMatchObject({ round: 3, phase: 'bid', rounds: 5 });
  });

  it('the GM ends the game after the last round: the top total wins', async () => {
    const r = await started(3, { def: kaaliTeeriDef({ rounds: 1 }) });
    const { gm, stub } = r;
    for (const c of [gm, ...r.players]) await c.until('rules');
    await quickRound(stub, [gm, ...r.players], 'r1');
    gm.send(act('end', { type: 'endGame' }));
    await events(gm, 'end');
    const { state, rs } = await roomState(stub);
    expect(state.phase).toBe('ended');
    const pts = rs!.history![0]!.results;
    expect(rs!.winners).toEqual(pts.filter((x) => x.points === Math.max(...pts.map((y) => y.points))).map((x) => x.seat));
  });
});
