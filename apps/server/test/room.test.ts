import type { ClientMsg, Event, ServerMsg } from '@cardtable/schema';
import { SELF, env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import rummy from '../../../packages/schema/test/fixtures/rummy-13.json';
import { engine } from '../src/engine';
import type { Room } from '../src/room';

const BASE = 'http://room.test';
type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>;

async function createRoom() {
  const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ def: rummy, name: 'Avya' }) });
  expect(res.status).toBe(201);
  return (await res.json()) as { code: string; gmToken: string };
}

async function connect(code: string, ip = '10.0.0.1') {
  const res = await SELF.fetch(`${BASE}/rooms/${code}/ws`, { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
  const ws = res.webSocket!;
  ws.accept();
  const inbox: ServerMsg[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener('message', (e) => {
    inbox.push(JSON.parse(e.data as string));
    waiters.splice(0).forEach((f) => f());
  });
  return {
    inbox,
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    /** Wait for and remove the first message of this type. */
    async next<T extends ServerMsg['type']>(type: T): Promise<Msg<T>> {
      for (;;) {
        const i = inbox.findIndex((m) => m.type === type);
        if (i >= 0) return inbox.splice(i, 1)[0] as Msg<T>;
        await new Promise<void>((r) => waiters.push(r));
      }
    },
    close: () => ws.close(),
  };
}
type Client = Awaited<ReturnType<typeof connect>>;

/** GM + one approved player, game not started. */
async function lobby() {
  const { code, gmToken } = await createRoom();
  const gm = await connect(code);
  gm.send({ type: 'hello', roomCode: code, seatToken: gmToken, lastSeq: 0 });
  const gmWelcome = await gm.next('welcome');
  const p = await connect(code, '10.0.0.2');
  p.send({ type: 'hello', roomCode: code, name: 'Ravi', lastSeq: 0 });
  let pending: Msg<'lobby'>['pending'] = [];
  while (!pending.length) pending = (await gm.next('lobby')).pending;
  gm.send({ type: 'intent', reqId: 'g1', intent: { type: 'approveJoin', joinId: pending[0]!.joinId } });
  const pWelcome = await p.next('welcome');
  return { code, gm, p, gmWelcome, pWelcome, stub: env.ROOM.get(env.ROOM.idFromName(code)) };
}

/** Lobby + started game; drains the `started` event from both. */
async function started() {
  const r = await lobby();
  r.gm.send({ type: 'intent', reqId: 'g2', intent: { type: 'start' } });
  expect((await r.gm.next('event')).event.kind).toBe('started');
  expect((await r.p.next('event')).event.kind).toBe('started');
  return r;
}

const endTurn = (reqId: string): ClientMsg => ({ type: 'intent', reqId, intent: { type: 'endTurn' } });
const head = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (_, s) => s.storage.get<number>('head'));

afterEach(() => vi.restoreAllMocks());

describe('worker', () => {
  it('creates rooms with a 6-char code from the safe alphabet', async () => {
    const { code, gmToken } = await createRoom();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(gmToken.length).toBeGreaterThan(16);
  });

  it('rejects a bad game definition, sends CORS, 404s unknown rooms', async () => {
    const bad = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ def: { schema: 1 } }) });
    expect(bad.status).toBe(400);
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const ws = await SELF.fetch(`${BASE}/rooms/ZZZZZZ/ws`, { headers: { Upgrade: 'websocket' } });
    expect(ws.status).toBe(404);
  });
});

describe('join', () => {
  it('GM token seats the GM; GM approves a joiner who gets a seat token', async () => {
    const { gmWelcome, pWelcome, gm } = await lobby();
    expect(gmWelcome).toMatchObject({ seat: 's1', role: 'gm', snapshot: null });
    expect(pWelcome).toMatchObject({ seat: 's2', role: 'player', snapshot: null });
    let seats: Msg<'lobby'>['seats'] = [];
    while (seats.length < 2) seats = (await gm.next('lobby')).seats;
    expect(seats.map((s) => [s.name, s.connected])).toEqual([['Avya', true], ['Ravi', true]]);
  });

  it('denyJoin closes the joiner; non-GM cannot approve', async () => {
    const { code, gm, p } = await lobby();
    const q = await connect(code, '10.0.0.3');
    q.send({ type: 'hello', roomCode: code, name: 'Mallory', lastSeq: 0 });
    let pending: Msg<'lobby'>['pending'] = [];
    while (!pending.length) pending = (await gm.next('lobby')).pending;
    p.send({ type: 'intent', reqId: 'p1', intent: { type: 'approveJoin', joinId: pending[0]!.joinId } });
    expect(await p.next('reject')).toMatchObject({ reqId: 'p1', reason: 'GM only' });
    gm.send({ type: 'intent', reqId: 'g9', intent: { type: 'denyJoin', joinId: pending[0]!.joinId } });
    expect(await q.next('error')).toMatchObject({ code: 'denied' });
  });

  it('rate-limits join attempts per IP', async () => {
    const { code } = await createRoom();
    const codes: string[] = [];
    for (let i = 0; i < 11; i++) {
      const c = await connect(code, '10.9.9.9');
      c.send({ type: 'hello', roomCode: code, seatToken: 'guess' + i, lastSeq: 0 });
      codes.push((await c.next('error')).code);
    }
    expect(codes.slice(0, 10).every((c) => c === 'bad-token')).toBe(true);
    expect(codes[10]).toBe('rate-limited');
  });

  it('room close (ended event) kills the code for new joiners', async () => {
    const { code, gm, p } = await started();
    vi.spyOn(engine, 'apply').mockReturnValueOnce({ ok: true, events: [{ kind: 'ended', deckOrder: [], salt: 'x' }] });
    gm.send({ type: 'intent', reqId: 'end', intent: { type: 'end' } });
    expect((await p.next('event')).event.kind).toBe('ended');
    const late = await connect(code, '10.0.0.7');
    late.send({ type: 'hello', roomCode: code, name: 'Late', lastSeq: 0 });
    expect(await late.next('error')).toMatchObject({ code: 'room-closed' });
  });
});

describe('intent pipeline', () => {
  it('reqId goes only to the sender; duplicate reqId is applied once and replayed', async () => {
    const { gm, p, stub } = await started();
    p.send(endTurn('r1'));
    const mine = await p.next('event');
    const theirs = await gm.next('event');
    expect(mine.reqId).toBe('r1');
    expect(theirs.reqId).toBeUndefined();
    expect(theirs.event).toEqual(mine.event);
    const seq = await head(stub);

    p.send(endTurn('r1'));
    expect(await p.next('event')).toEqual(mine);
    expect(await head(stub)).toBe(seq);
    p.send(endTurn('r2'));
    expect((await p.next('event')).event.seq).toBe(seq! + 1);
    expect((await gm.next('event')).event.seq).toBe(seq! + 1); // GM got r2 next, never the replay
    expect(gm.inbox.some((m) => m.type === 'event')).toBe(false);
  });

  it('persists the event before it is broadcast', async () => {
    const { p, stub } = await started();
    p.send(endTurn('r1'));
    const { event } = await p.next('event');
    const stored = await runInDurableObject(stub, (_, s) => s.storage.get<Event>(`ev:${String(event.seq).padStart(10, '0')}`));
    expect(stored).toMatchObject({ seq: event.seq, actor: 's2', kind: 'turn' });
  });

  it('redacts each event once per connected seat, GM included', async () => {
    const { gm, p } = await started();
    const spy = vi.spyOn(engine, 'redactEvent');
    p.send(endTurn('r1'));
    await p.next('event');
    await gm.next('event');
    expect(spy.mock.calls.map((c) => c[1]).sort()).toEqual(['s1', 's2']);
  });

  it('rejects go only to the sender and game intents wait for start', async () => {
    const { gm, p } = await lobby();
    p.send(endTurn('r1'));
    expect(await p.next('reject')).toMatchObject({ reqId: 'r1', reason: 'game not started' });
    gm.send({ type: 'intent', reqId: 'g5', intent: { type: 'start' } });
    await gm.next('event');
    expect(gm.inbox.some((m) => m.type === 'reject')).toBe(false);
  });
});

describe('resume', () => {
  const play = async (p: Client, n: number) => {
    for (let i = 0; i < n; i++) p.send(endTurn(`x${i}`));
    for (let i = 0; i < n; i++) await p.next('event');
  };

  it('small gap → missing events; lastSeq 0 → snapshot', async () => {
    const { code, p, pWelcome } = await started();
    await play(p, 3); // seqs 2..4
    p.close();
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 2 });
    expect(await back.next('welcome')).toMatchObject({ seat: 's2', snapshot: null });
    expect([(await back.next('event')).event.seq, (await back.next('event')).event.seq]).toEqual([3, 4]);

    const fresh = await connect(code, '10.0.0.2');
    fresh.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    expect((await fresh.next('welcome')).snapshot?.seq).toBe(4);
  });

  it('a restarted room reloads identical state from snapshot + log', async () => {
    const { code, p, pWelcome, stub } = await started();
    await play(p, 120); // crosses two snapshots (50, 100)
    const before = await runInDurableObject(stub, (room) => room.state);
    await evictDurableObject(stub);
    expect(await runInDurableObject(stub, (room) => room.state)).toEqual(before);

    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 70 });
    await back.next('welcome');
    const seqs = [];
    for (let i = 0; i < 51; i++) seqs.push((await back.next('event')).event.seq);
    expect(seqs).toEqual(Array.from({ length: 51 }, (_, i) => 71 + i));
  });
});
