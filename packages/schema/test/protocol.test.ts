import { describe, expect, it } from 'vitest';
import { ClientMsg, type Event, GameDef, ServerMsg, type Seat } from '../src';
import { fakeEngine } from '../src/testing';
import rummy from './fixtures/rummy-13.json';

const def = GameDef.parse(rummy);
const seats: Seat[] = [
  { id: 's1', name: 'Avya', role: 'gm', plays: true },
  { id: 's2', name: 'Ravi', role: 'player', plays: true },
];
const rng = { nextUint32: () => 4 };
const roundTrip = <T>(schema: { parse(x: unknown): T }, msg: T) => expect(schema.parse(JSON.parse(JSON.stringify(msg)))).toEqual(msg);

describe('ClientMsg', () => {
  it.each<ClientMsg>([
    { type: 'hello', roomCode: 'ABC234', lastSeq: 0, name: 'Ravi' },
    { type: 'hello', roomCode: 'ABC234', seatToken: 'tok', lastSeq: 12 },
    { type: 'intent', reqId: 'r1', intent: { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } } },
    { type: 'intent', reqId: 'r2', intent: { type: 'sort', zone: { zone: 'hand', seat: 's2' }, order: ['AS#0', 'JK#1'] } },
    { type: 'intent', reqId: 'r3', intent: { type: 'approveJoin', joinId: 'j1' } },
    { type: 'resync', fromSeq: 5 },
  ])('round-trips %j', (msg) => roundTrip(ClientMsg, msg));

  it('rejects malformed messages', () => {
    expect(ClientMsg.safeParse({ type: 'hello', roomCode: 'X' }).success).toBe(false);
    expect(ClientMsg.safeParse({ type: 'intent', reqId: 'r', intent: { type: 'teleport' } }).success).toBe(false);
    expect(ClientMsg.safeParse({ type: 'intent', reqId: 'r', intent: { type: 'flip', zone: { zone: 'd' }, cards: { ids: ['ZZ#0'] } } }).success).toBe(false);
  });
});

describe('ServerMsg', () => {
  const { state } = fakeEngine.init(def, seats, rng);
  const event: Event = { seq: 1, at: 1700000000000, actor: 's2', kind: 'moved', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, positions: [105], cards: [{ id: 'QD#1', faceUp: false }] };

  it.each<ServerMsg>([
    { type: 'welcome', seat: 's2', role: 'player', seatToken: 'tok', snapshot: fakeEngine.redactState(state, 's2') },
    { type: 'welcome', seat: 's1', role: 'gm', seatToken: 'tok', snapshot: null },
    { type: 'event', event, reqId: 'r1' },
    { type: 'event', event: { ...event, cards: [{ hidden: true }] } },
    { type: 'reject', reqId: 'r1', reason: 'not your turn' },
    { type: 'snapshot', snapshot: state },
    { type: 'lobby', seats: [{ ...seats[0]!, connected: true }], pending: [{ joinId: 'j1', name: 'Mira' }] },
    { type: 'lobby', seats: [], pending: [], game: { id: 'bluff', name: 'Bluff' } },
    { type: 'lobby', seats: [], pending: [], game: { name: 'House rules' } },
    { type: 'error', code: 'bad-token', message: 'unknown seat token' },
  ])('round-trips %#', (msg) => roundTrip(ServerMsg, msg));

  it('rejects events missing the envelope or with unknown kinds', () => {
    const { seq: _seq, ...noSeq } = event;
    expect(ServerMsg.safeParse({ type: 'event', event: noSeq }).success).toBe(false);
    expect(ServerMsg.safeParse({ type: 'event', event: { ...event, kind: 'exploded' } }).success).toBe(false);
  });
});

describe('fakeEngine', () => {
  it('creates zone/counter instances per playing seat and accepts any intent', () => {
    const { state, events } = fakeEngine.init(def, seats, rng);
    expect(Object.keys(state.zones).sort()).toEqual(['discard', 'draw', 'hand@s1', 'hand@s2', 'melds@s1', 'melds@s2']);
    expect(state.counters).toEqual({ 'points@s1': 0, 'points@s2': 0 });
    expect(events[0]!.kind).toBe('started');
    const r = fakeEngine.apply(state, 's2', { type: 'endTurn' }, rng);
    expect(r.ok && r.events).toEqual([{ kind: 'turn', seat: 's2' }]);
    const next = fakeEngine.reduce(state, { seq: 1, at: 0, actor: 's2', kind: 'turn', seat: 's2' });
    expect([next.seq, next.turn]).toEqual([1, 's2']);
  });
});
