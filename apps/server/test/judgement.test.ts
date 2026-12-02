import { type GameState, parseCardId } from '@cardtable/schema';
import { judgementDef } from '@cardtable/templates';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import { type Client, act, started } from './helpers';

const roomState = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (room: Room) => ({ state: room.state as GameState, rs: room.rs! }));

describe('Judgement through the room', () => {
  it('exact bids (0 allowed, hook refused), tricks, scoring and the next deal run server-side', async () => {
    const r = await started(2, { def: judgementDef({ rounds: 'down', maxCards: 2 }) });
    const { gm, stub } = r;
    const clients: Record<string, Client> = { s1: gm, s2: r.players[0]!, s3: r.players[1]! };
    for (const c of Object.values(clients)) await c.until('rules');
    expect((await roomState(stub)).rs).toMatchObject({ phase: 'bid', round: 1, trump: 'S', dealer: 's3', rounds: 2, bids: { cards: 2 } });

    const send = async (seat: string, reqId: string, intent: Parameters<typeof act>[1]) => {
      clients[seat]!.send(act(reqId, intent));
      return clients[seat]!.answer(reqId);
    };
    expect(await send('s1', 'b1', { type: 'bid', amount: 0 })).toMatchObject({ type: 'event' });
    expect(await send('s2', 'p', { type: 'pass' })).toMatchObject({ type: 'reject' });
    expect(await send('s2', 'b2', { type: 'bid', amount: 1 })).toMatchObject({ type: 'event' });
    expect(await send('s3', 'hook', { type: 'bid', amount: 1 })).toMatchObject({ type: 'reject', reason: "the dealer can't bid 1: the bids would add up to 2" });
    expect(await send('s3', 'b3', { type: 'bid', amount: 2 })).toMatchObject({ type: 'event' });
    expect((await roomState(stub)).rs).toMatchObject({ phase: 'play', bids: { bids: { s1: 0, s2: 1, s3: 2 } } });

    // Play both tricks: each seat plays a card of the led suit when it has one.
    for (let n = 0; n < 6; n++) {
      const { state, rs } = await roomState(stub);
      const seat = state.turn!;
      const hand = state.zones[`hand@${seat}`]!.cards.map((c) => c.id);
      const led = rs.trick[0] ? parseCardId(rs.trick[0].card).suit : null;
      const card = hand.find((c) => parseCardId(c).suit === led) ?? hand[0]!;
      expect(await send(seat, `m${n}`, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [card] } })).toMatchObject({ type: 'event' });
    }
    const { state, rs } = await roomState(stub);
    const sheet = rs.history![0]!;
    expect(sheet.results.reduce((n, x) => n + (x.won ?? 0), 0)).toBe(2);
    for (const x of sheet.results) expect(state.counters[`score@${x.seat}`] ?? 0).toBe(x.points);
    // Round 2 is dealt by the room: 1 card each, trump ♦, s1 deals, s2 bids first.
    expect(rs).toMatchObject({ round: 2, phase: 'bid', trump: 'D', dealer: 's1', bids: { cards: 1, bids: {}, won: {} } });
    expect(['s1', 's2', 's3'].map((s) => state.zones[`hand@${s}`]!.cards.length)).toEqual([1, 1, 1]);
    expect(state.turn).toBe('s2');
  });
});
