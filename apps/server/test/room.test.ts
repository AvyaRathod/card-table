import type { Event, GameIntent, GameState, ServerMsg, Snapshot } from '@cardtable/schema';
import { verifyDeck } from '@cardtable/engine';
import { rummy } from '../../../packages/templates/test/sampleGame';
import { SELF, createExecutionContext, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { engine } from '../src/engine';
import { ROOM_TTL_MS } from '../src/room';
import { BASE, type Client, type Msg, act, alarm, bump, connect, createRoom, expireTurn, head, lobby, lobbyWhere, started } from './helpers';

/** Independent rule (not the engine's): a face is visible to `viewer` if face up, in an `all` zone, or in their own `owner` zone. */
function mayView(key: string, faceUp: boolean, viewer: string) {
  const [zone, seat] = key.split('@');
  const vis = rummy.zones.find((z) => z.id === zone)!.visibility;
  return faceUp || vis === 'all' || (vis === 'owner' && seat === viewer);
}

/** Fails if any message a seat received shows a card face it may not see. Returns how many faces it saw. */
function assertNoLeak(msgs: ServerMsg[], viewer: string): number {
  let seen = 0;
  const check = (key: string, c: Snapshot['zones'][string]['cards'][number]) => {
    if ('hidden' in c) return;
    seen++;
    expect(mayView(key, c.faceUp, viewer), `${viewer} saw ${c.id} in ${key}`).toBe(true);
  };
  for (const m of msgs) {
    const snap = m.type === 'snapshot' ? m.snapshot : m.type === 'welcome' ? m.snapshot : null;
    if (snap) {
      expect('commit' in snap).toBe(false);
      for (const [key, z] of Object.entries(snap.zones)) z.cards.forEach((c) => check(key, c));
    }
    if (m.type !== 'event') continue;
    const e = m.event;
    if (e.kind === 'moved') e.cards.forEach((c) => check(e.to.seat ? `${e.to.zone}@${e.to.seat}` : e.to.zone, c));
    if (e.kind === 'flipped' || e.kind === 'shuffled' || e.kind === 'peeked') e.cards.forEach((c) => check(e.zone.seat ? `${e.zone.zone}@${e.zone.seat}` : e.zone.zone, c));
  }
  return seen;
}

/** POST /rooms/CODE/next, as the host's phone sends it. */
const next = async (code: string, body: unknown) => {
  const res = await SELF.fetch(`${BASE}/rooms/${code}/next`, { method: 'POST', body: JSON.stringify(body) });
  return { status: res.status, ...((await res.json()) as { ok?: boolean; error?: string }) };
};

afterEach(() => vi.restoreAllMocks());

describe('one phone, one room', () => {
  const ask = async (code: string, what: 'seat' | 'quit', seatToken: unknown) => {
    const res = await SELF.fetch(`${BASE}/rooms/${code}/${what}`, { method: 'POST', body: JSON.stringify({ seatToken }) });
    return { status: res.status, ...((await res.json()) as { role?: string | null; ok?: boolean }) };
  };
  const NOBODY = 'x'.repeat(22);

  it('a player leaves, in the lobby or mid-game, and the others stay; the host closes the room for everyone', async () => {
    for (const r of [await lobby(2), await started(2)]) {
      const [host, leaver, stayer] = [r.gmWelcome, r.welcomes[0]!, r.welcomes[1]!].map((w) => w.seatToken) as [string, string, string];
      expect([(await ask(r.code, 'seat', host)).role, (await ask(r.code, 'seat', leaver)).role]).toEqual(['host', 'player']);
      expect(await ask(r.code, 'quit', leaver)).toEqual({ status: 200, ok: true });
      expect([(await ask(r.code, 'seat', leaver)).role, (await ask(r.code, 'seat', stayer)).role]).toEqual([null, 'player']);
      expect(await ask(r.code, 'quit', host)).toEqual({ status: 200, ok: true });
      expect(await r.players[1]!.closed).toBe(4000);
      expect([(await ask(r.code, 'seat', host)).role, (await ask(r.code, 'seat', stayer)).role]).toEqual([null, null]);
    }
  });

  it('a wrong token closes nothing, and a room at a cafe’s table is not closed from outside', async () => {
    const { code, gmToken } = await createRoom();
    expect(await ask(code, 'seat', NOBODY)).toEqual({ status: 200, role: null });
    await ask(code, 'quit', NOBODY);
    expect((await ask(code, 'quit', undefined)).status).toBe(400);
    expect((await ask(code, 'seat', gmToken)).role).toBe('host');
    const stub = env.ROOM.get(env.ROOM.idFromName('TABLE2'));
    const token = await stub.createForTable('TABLE2', { cafeId: 'c', tableId: 't', sessionId: 's' }, 'phone', 'Asha');
    await runInDurableObject(stub, (room) => void (room.tellFloor = () => {}));
    expect((await ask('TABLE2', 'seat', token)).role).toBe('table');
    expect((await ask('TABLE2', 'quit', token)).status).toBe(409);
    await stub.forgetPhone('s', 'phone'); // it left the table
    expect((await ask('TABLE2', 'seat', token)).role).toBeNull();
  });
});

describe('worker', () => {
  it('creates rooms with a 6-char code from the safe alphabet', async () => {
    const { code, gmToken } = await createRoom();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(gmToken.length).toBeGreaterThan(16);
  });

  it('starts only registered online games with valid options, never a client-sent definition', async () => {
    const post = async (body: unknown) => {
      const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify(body) });
      return { status: res.status, error: ((await res.json()) as { error?: string }).error };
    };
    expect(await post({ def: rummy })).toEqual({ status: 400, error: 'missing game' });
    expect(await post({ game: 'rummy-13', def: { ...rummy, players: { min: 1, max: 99 } } })).toMatchObject({ status: 201 }); // `def` is ignored
    expect(await post({ game: 'chess' })).toEqual({ status: 400, error: 'Unknown game "chess".' });
    expect(await post({ game: 'klondike' })).toEqual({ status: 400, error: "Solitaire can't be played online." });
    expect(await post({ game: 'judgement', options: { maxCards: 99 } })).toMatchObject({ status: 400, error: expect.stringContaining('Invalid Judgement options') });
    expect(await post({ game: 'mafia', options: { mafia: 2, police: 0, doctor: 0 } })).toMatchObject({ status: 201 });
  });

  it('rejects a bad request or timer, sends CORS', async () => {
    const bad = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ def: { schema: 1 } }) });
    expect(bad.status).toBe(400);
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const badTimer = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game: 'rummy-13', turnSeconds: 1 }) });
    expect(badTimer.status).toBe(400);
  });

  it('a code with no room says so and closes for good, so the phone stops retrying', async () => {
    const c = await connect('ZZZZZZ');
    expect(await c.next('error')).toMatchObject({ code: 'room-not-found' });
    expect(await c.closed).toBe(4000);
  });

  it('checks Origin on the WebSocket upgrade unless ALLOWED_ORIGIN is *', async () => {
    const { code } = await createRoom();
    const strict = { ...env, ALLOWED_ORIGIN: 'https://cards.example' };
    const upgrade = (origin?: string) =>
      worker.fetch(new Request(`${BASE}/rooms/${code}/ws`, { headers: { Upgrade: 'websocket', ...(origin ? { Origin: origin } : {}) } }), strict, createExecutionContext());
    expect((await upgrade('https://evil.example')).status).toBe(403);
    expect((await upgrade()).status).toBe(403);
    const ok = await upgrade('https://cards.example');
    expect(ok.status).toBe(101);
    ok.webSocket!.accept();
    ok.webSocket!.close();
  });
});

it('an address that leads nowhere: a page for people, JSON for the app', async () => {
  const at = (Accept: string) => worker.fetch(new Request(`${BASE}/no/such/page`, { headers: { Accept } }), env, createExecutionContext());
  const page = await at('text/html,application/xhtml+xml');
  expect([page.status, page.headers.get('Content-Type')]).toEqual([404, 'text/html; charset=utf-8']);
  expect(await page.text()).toContain('/all-games');
  expect([(await at('*/*')).status, await (await at('*/*')).json()]).toEqual([404, { error: 'not found' }]);
});

describe('join', () => {
  it('GM token seats the GM; GM approves a joiner who gets a seat token', async () => {
    const { gmWelcome, pWelcome, gm } = await lobby();
    expect(gmWelcome).toMatchObject({ seat: 's1', role: 'gm', snapshot: null });
    expect(pWelcome).toMatchObject({ seat: 's2', role: 'player', snapshot: null });
    let seats: Msg<'lobby'>['seats'] = [];
    while (seats.length < 2) seats = (await gm.next('lobby')).seats;
    expect(seats.map((s) => [s.name, s.connected])).toEqual([['Avya', true], ['P2', true]]);
  });

  it('lobby names the game so joiners know what they joined', async () => {
    const { p } = await lobby();
    expect((await p.next('lobby')).game).toEqual({ id: rummy.id, name: rummy.name });
  });

  it('denyJoin closes the joiner; non-GM cannot approve', async () => {
    const { code, gm, p } = await lobby();
    const q = await connect(code, '10.0.0.3');
    q.send({ type: 'hello', roomCode: code, name: 'Mallory', lastSeq: 0 });
    let pending: Msg<'lobby'>['pending'] = [];
    while (!pending.length) pending = (await gm.next('lobby')).pending;
    p.send(act('p1', { type: 'approveJoin', joinId: pending[0]!.joinId }));
    expect(await p.next('reject')).toMatchObject({ reqId: 'p1', reason: 'GM only' });
    gm.send({ type: 'intent', reqId: 'g9', intent: { type: 'denyJoin', joinId: pending[0]!.joinId } });
    expect(await q.next('error')).toMatchObject({ code: 'denied' });
  });

  it('rate-limits join attempts per IP', async () => {
    const { code } = await createRoom();
    const codes: string[] = [];
    for (let i = 0; i < 41; i++) {
      const c = await connect(code, '10.9.9.9');
      c.send({ type: 'hello', roomCode: code, seatToken: 'guess' + i, lastSeq: 0 });
      codes.push((await c.next('error')).code);
    }
    expect(codes.slice(0, 40).every((c) => c === 'bad-token')).toBe(true); // a big group on one Wi-Fi gets in
    expect(codes[40]).toBe('rate-limited');
  });

  it('GM removes a lobby seat before start: socket closed, token dead', async () => {
    const { code, gm, p, pWelcome } = await lobby();
    gm.send(act('rm', { type: 'remove', seat: 's2' }));
    expect(await p.next('error')).toMatchObject({ code: 'denied' });
    expect(await p.closed).toBe(4000);
    let seats: Msg<'lobby'>['seats'] = [{} as never, {} as never];
    while (seats.length !== 1) seats = (await gm.next('lobby')).seats;
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    expect(await back.next('error')).toMatchObject({ code: 'bad-token' });
  });
});

describe('intent pipeline', () => {
  it('reqId goes only to the sender; duplicate reqId is applied once and replayed', async () => {
    const { gm, p, stub } = await started();
    p.send(bump('r1'));
    const mine = await p.next('event');
    const theirs = await gm.next('event');
    expect(mine.reqId).toBe('r1');
    expect(theirs.reqId).toBeUndefined();
    expect(theirs.event).toEqual(mine.event);
    const seq = await head(stub);

    p.send(bump('r1'));
    expect(await p.next('event')).toEqual({ ...mine, turnAt: undefined }); // a replay never moves the clock
    expect(await head(stub)).toBe(seq);
    p.send(bump('r2'));
    expect((await p.next('event')).event.seq).toBe(seq! + 1);
    expect((await gm.next('event')).event.seq).toBe(seq! + 1); // GM got r2 next, never the replay
    expect(gm.inbox.some((m) => m.type === 'event')).toBe(false);
  });

  it('persists the event before it is broadcast', async () => {
    const { p, stub } = await started();
    p.send(bump('r1'));
    const { event } = await p.next('event');
    const stored = await runInDurableObject(stub, (_, s) => s.storage.get<Event>(`ev:${String(event.seq).padStart(10, '0')}`));
    expect(stored).toMatchObject({ seq: event.seq, actor: 's2', kind: 'counter', value: 1 });
  });

  it('redacts each event once per connected seat, GM included', async () => {
    const { gm, p } = await started();
    const spy = vi.spyOn(engine, 'redactEvent');
    p.send(bump('r1'));
    await p.next('event');
    await gm.next('event');
    expect(spy.mock.calls.map((c) => c[1]).sort()).toEqual(['s1', 's2']);
  });

  it('rejects go only to the sender and game intents wait for start', async () => {
    const { gm, p } = await lobby();
    p.send(bump('r1'));
    expect(await p.next('reject')).toMatchObject({ reqId: 'r1', reason: 'game not started' });
    gm.send({ type: 'intent', reqId: 'g5', intent: { type: 'start' } });
    await gm.next('event');
    expect(gm.inbox.some((m) => m.type === 'reject')).toBe(false);
  });
});

describe('real Rummy through the room', () => {
  it('3 seats play draw/discard turns, nobody ever sees another hidden face, and the end reveals a deck that verifies', async () => {
    const { gm, players, started: st } = await started(2);
    const clients = [gm, ...players];
    const seatOf = ['s1', 's2', 's3'];
    let n = 0;
    let last: ServerMsg | undefined;
    for (let turn = 0; turn < 6; turn++) {
      const i = turn % 3;
      const me = seatOf[i]!;
      const c = clients[i]!;
      for (const intent of [
        { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: me }, cards: { top: 1 } },
        { type: 'move', from: { zone: 'hand', seat: me }, to: { zone: 'discard' }, cards: { at: [0] } },
        { type: 'endTurn' },
      ] as GameIntent[]) {
        c.send(act(`t${n}`, intent));
        last = await c.answer(`t${n}`);
        expect(last.type).toBe('event');
        n++;
      }
    }
    expect(last).toMatchObject({ event: { kind: 'turn', seat: 's1' } }); // two full rounds

    players[0]!.send(act('nope', { type: 'end' }));
    expect(await players[0]!.next('reject')).toMatchObject({ reason: 'GM only' });
    gm.send(act('end', { type: 'end' }));
    const ends = await Promise.all(clients.map((c) => c.until('ended')));
    const ended = ends[0]!;
    if (st.kind !== 'started' || ended.kind !== 'ended') throw new Error('bad events');
    expect(ended.deckOrder).toHaveLength(106);
    expect(verifyDeck(st.deckHash, ended.deckOrder, ended.salt)).toBe(true);

    // Each seat saw its own 13 dealt cards at least, and nothing it shouldn't.
    clients.forEach((c, i) => expect(assertNoLeak(c.all, seatOf[i]!)).toBeGreaterThanOrEqual(13));
  });

  it('pause blocks players until resume; GM remove closes that seat and passes its turn', async () => {
    const { gm, players, welcomes, code } = await started(2);
    gm.send(act('pz', { type: 'pause' }));
    await players[0]!.until('phase');
    players[0]!.send(bump('b1'));
    expect(await players[0]!.next('reject')).toMatchObject({ reason: 'game is paused' });
    gm.send(act('rs', { type: 'resume' }));
    await players[0]!.until('phase');

    gm.send(act('et', { type: 'endTurn' })); // turn → s2
    await players[1]!.until('turn');
    gm.send(act('rm', { type: 'remove', seat: 's2' }));
    expect(await players[0]!.until('seatRemoved')).toMatchObject({ seat: 's2' });
    expect(await players[0]!.next('error')).toMatchObject({ code: 'denied' });
    expect(await players[0]!.closed).toBe(4000);
    expect(await players[1]!.until('seatRemoved')).toMatchObject({ seat: 's2' });
    expect(await players[1]!.until('turn')).toMatchObject({ seat: 's3' });

    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: welcomes[0]!.seatToken, lastSeq: 0 });
    expect(await back.next('error')).toMatchObject({ code: 'bad-token' });
  });

  it('room close (ended event) kills the code for new joiners', async () => {
    const { code, gm, p } = await started();
    gm.send(act('end', { type: 'end' }));
    expect((await p.next('event')).event.kind).toBe('ended');
    const late = await connect(code, '10.0.0.7');
    late.send({ type: 'hello', roomCode: code, name: 'Late', lastSeq: 0 });
    expect(await late.next('error')).toMatchObject({ code: 'room-closed' });
  });
});

describe('turn timer', () => {
  it('is off by default: no alarm, so the room can hibernate', async () => {
    const { stub } = await started();
    expect(await alarm(stub)).toBeNull();
  });

  it('expiry skips the current player (actor null); pause clears it, resume re-arms', async () => {
    const { gm, p, stub } = await started(1, { turnSeconds: 30 });
    const at = await alarm(stub);
    expect(at).toBeGreaterThan(Date.now() + 25_000);
    await expireTurn(stub);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const ev = await p.until('turn');
    expect(ev).toMatchObject({ seat: 's2', actor: null });
    expect(await gm.until('turn')).toMatchObject({ seat: 's2' });
    expect(await alarm(stub)).not.toBeNull(); // re-armed for s2

    gm.send(act('pz', { type: 'pause' }));
    await gm.next('event');
    expect(await alarm(stub)).toBeNull();
    gm.send(act('rs', { type: 'resume' }));
    await gm.next('event');
    expect(await alarm(stub)).not.toBeNull();

    gm.send(act('end', { type: 'end' }));
    await gm.next('event');
    expect(await alarm(stub)).toBeNull();
  });
});

describe('GM successor', () => {
  const gmAway = (c: Client) => lobbyWhere(c, (m) => m.seats[0]?.connected === false);

  it('only the GM sets it, to another seat; lobby carries it; GM back before the timeout cancels the takeover', async () => {
    const { code, gm, p, gmWelcome, stub } = await started(1);
    p.send(act('s0', { type: 'setSuccessor', seat: 's2' }));
    expect(await p.next('reject')).toMatchObject({ reason: 'GM only' });
    gm.send(act('s1', { type: 'setSuccessor', seat: 's1' }));
    expect(await gm.next('reject')).toMatchObject({ reason: 'cannot pick that seat' });
    gm.send(act('s2', { type: 'setSuccessor', seat: 's2' }));
    expect(await lobbyWhere(p, (m) => m.successor === 's2')).toMatchObject({ successor: 's2', votes: {} });
    expect(await alarm(stub)).toBeNull();

    gm.close();
    await gmAway(p);
    const at = await alarm(stub);
    expect(at).toBeGreaterThan(Date.now() + 55_000); // default 60s
    const back = await connect(code);
    back.send({ type: 'hello', roomCode: code, seatToken: gmWelcome.seatToken, lastSeq: 0 });
    await back.next('welcome');
    await lobbyWhere(p, (m) => m.seats[0]?.connected === true);
    expect(await alarm(stub)).toBeNull();
    expect(await runDurableObjectAlarm(stub)).toBe(false);
    expect(p.inbox.some((m) => m.type === 'event' && m.event.kind === 'gmChanged')).toBe(false);
  });

  it('GM gone past the timeout → alarm makes the successor GM (actor null) and clears the successor', async () => {
    const { gm, p, stub } = await started(1, { gmTimeoutSeconds: 0 });
    gm.send(act('s', { type: 'setSuccessor', seat: 's2' }));
    await lobbyWhere(p, (m) => m.successor === 's2');
    gm.close();
    await gmAway(p);
    await runDurableObjectAlarm(stub); // may already have fired on its own: the deadline is now
    expect(await p.until('gmChanged')).toMatchObject({ seat: 's2', actor: null });
    expect(await lobbyWhere(p, (m) => m.seats[1]?.role === 'gm')).toMatchObject({ successor: null });
    expect(await alarm(stub)).toBeNull();
  });

  it('coexists with the turn timer: one alarm at the earliest deadline, each fires its own action', async () => {
    const { gm, p, stub } = await started(1, { turnSeconds: 30, gmTimeoutSeconds: 10 });
    gm.send(act('s', { type: 'setSuccessor', seat: 's2' }));
    await lobbyWhere(p, (m) => m.successor === 's2');
    gm.close();
    await gmAway(p);
    const [turnAt, handAt] = await runInDurableObject(stub, (room) => [room.turnAt!, room.handoverAt()!]);
    expect(handAt).toBeLessThan(turnAt);
    expect(await alarm(stub)).toBe(handAt);

    await expireTurn(stub); // turn first: skip only, takeover still pending
    await runDurableObjectAlarm(stub);
    expect(await p.until('turn')).toMatchObject({ seat: 's2', actor: null });
    expect(await alarm(stub)).toBe(handAt);

    await runInDurableObject(stub, (room) => void (room.gmGoneAt = Date.now() - 11_000)); // now the takeover is due
    await runDurableObjectAlarm(stub);
    expect(await p.until('gmChanged')).toMatchObject({ seat: 's2', actor: null });
    expect(await alarm(stub)).toBe(await runInDurableObject(stub, (room) => room.turnAt));
  });

  it('removing the successor clears it', async () => {
    const { gm, players } = await started(2);
    gm.send(act('s', { type: 'setSuccessor', seat: 's3' }));
    await lobbyWhere(gm, (m) => m.successor === 's3');
    gm.send(act('rm', { type: 'remove', seat: 's3' }));
    expect(await lobbyWhere(players[0]!, (m) => m.seats.length === 2)).toMatchObject({ successor: null });
  });
});

describe('GM handover', () => {
  it('GM hands over manually', async () => {
    const { gm, p } = await started();
    gm.send(act('h', { type: 'handover', seat: 's2' }));
    expect(await p.until('gmChanged')).toMatchObject({ seat: 's2', actor: 's1' });
    let seats: Msg<'lobby'>['seats'] = [];
    while (seats[1]?.role !== 'gm') seats = (await p.next('lobby')).seats;
    p.send(act('pz', { type: 'pause' }));
    expect((await p.next('event')).event.kind).toBe('phase');
  });

  it('players cannot vote while the GM is connected or before the timeout', async () => {
    const { gm, p } = await started(1);
    p.send(act('v0', { type: 'handover', seat: 's2' }));
    expect(await p.next('reject')).toMatchObject({ reason: 'GM only' });
    gm.close();
    let seats: Msg<'lobby'>['seats'] = [];
    while (seats[0]?.connected !== false) seats = (await p.next('lobby')).seats;
    p.send(act('v1', { type: 'handover', seat: 's2' }));
    expect((await p.next('reject')).reason).toMatch(/vote in \d+s/);
  });

  it('a majority of connected players votes in a new GM once the GM is gone', async () => {
    const { gm, players, stub } = await started(2, { gmTimeoutSeconds: 0 });
    const [p2, p3] = players as [Client, Client];
    gm.close();
    let seats: Msg<'lobby'>['seats'] = [];
    while (seats[0]?.connected !== false) seats = (await p2.next('lobby')).seats;
    p2.send(act('v1', { type: 'handover', seat: 's3' }));
    expect(await p2.next('reject')).toMatchObject({ reason: 'vote recorded (1/2)' });
    expect(await lobbyWhere(p3, (m) => !!m.votes?.s3)).toMatchObject({ votes: { s3: 1 } });
    await evictDurableObject(stub); // votes survive a restart
    p3.send(act('v2', { type: 'handover', seat: 's3' }));
    expect(await p3.next('event')).toMatchObject({ reqId: 'v2', event: { kind: 'gmChanged', seat: 's3', actor: null } });
    expect(await p2.until('gmChanged')).toMatchObject({ seat: 's3' });
    p3.send(act('pz', { type: 'pause' }));
    expect((await p3.next('event')).event.kind).toBe('phase');
  });
});

describe('resume', () => {
  const play = async (p: Client, n: number) => {
    for (let i = 0; i < n; i++) p.send(bump(`x${i}`));
    for (let i = 0; i < n; i++) await p.next('event');
  };

  it('small gap → missing events; lastSeq 0 → snapshot', async () => {
    const { code, p, pWelcome, stub } = await started();
    const base = (await head(stub))!;
    await play(p, 3);
    p.close();
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: base + 1 });
    expect(await back.next('welcome')).toMatchObject({ seat: 's2', snapshot: null });
    expect([(await back.next('event')).event.seq, (await back.next('event')).event.seq]).toEqual([base + 2, base + 3]);

    const fresh = await connect(code, '10.0.0.2');
    fresh.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    const w = await fresh.next('welcome');
    expect(w.snapshot?.seq).toBe(base + 3);
    expect(assertNoLeak([w], 's2')).toBeGreaterThanOrEqual(13);
  });

  it('a restarted room reloads identical state (deck commit included) from snapshot + log', async () => {
    const { code, gm, p, pWelcome, stub, started: st } = await started();
    await play(p, 120); // crosses two snapshots (50, 100)
    const before = await runInDurableObject(stub, (room) => room.state);
    expect(before?.commit?.deckOrder).toHaveLength(106);
    await evictDurableObject(stub);
    expect(await runInDurableObject(stub, (room) => room.state)).toEqual(before);

    const h = (await head(stub))!;
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 70 });
    await back.next('welcome');
    const seqs = [];
    for (let i = 70; i < h; i++) seqs.push((await back.next('event')).event.seq);
    expect(seqs).toEqual(Array.from({ length: h - 70 }, (_, i) => 71 + i));

    gm.send(act('end', { type: 'end' }));
    const ended = await back.until('ended');
    if (st.kind !== 'started' || ended.kind !== 'ended') throw new Error('bad events');
    expect(verifyDeck(st.deckHash, ended.deckOrder, ended.salt)).toBe(true);
    expect(ended.deckOrder).toEqual((before as GameState).commit!.deckOrder);
  });
});

describe('next game with the same people', () => {

  it('only the host, and only between games', async () => {
    const { code, gm, gmWelcome, pWelcome } = await started();
    expect(await next(code, {})).toMatchObject({ status: 400 });
    expect(await next(code, { gmToken: pWelcome.seatToken })).toMatchObject({ status: 403 });
    expect(await next(code, { gmToken: 'nope' })).toMatchObject({ status: 403 });
    expect(await next(code, { gmToken: gmWelcome.seatToken })).toMatchObject({ status: 409 });
    expect(await next('ZZZZZZ', { gmToken: gmWelcome.seatToken })).toMatchObject({ status: 404 });
    gm.send(act('end', { type: 'end' }));
    await gm.until('ended');
    expect(await next(code, { gmToken: gmWelcome.seatToken, game: 'chess' })).toMatchObject({ status: 400 });
    expect(await next(code, { gmToken: gmWelcome.seatToken })).toMatchObject({ status: 200, ok: true });
  });

  it('everyone keeps their seat, nothing of the old game stays, a latecomer can join, and the new game deals fresh', async () => {
    const { code, gm, p, gmWelcome, pWelcome, stub, started: first } = await started();
    for (let i = 0; i < 60; i++) p.send(bump(`x${i}`)); // past a saved snapshot
    for (let i = 0; i < 60; i++) await p.next('event');
    gm.send(act('end', { type: 'end' }));
    await p.until('ended');
    expect(await next(code, { gmToken: gmWelcome.seatToken })).toMatchObject({ ok: true });
    expect(await p.next('reset')).toEqual({ type: 'reset', game: 2 });
    expect((await lobbyWhere(gm, (m) => m.seats.length === 2)).game?.name).toBe(rummy.name);
    const left = await runInDurableObject(stub, async (_, s) => [...(await s.storage.list()).keys()]);
    expect(left.filter((k) => /^(ev|snap|req):|^(head|rules|drawing|turnAt|votes)$/.test(k))).toEqual([]);

    const late = await connect(code, '10.0.0.9');
    late.send({ type: 'hello', roomCode: code, name: 'Late', lastSeq: 0 });
    const { pending } = await lobbyWhere(gm, (m) => m.pending.length === 1);
    gm.send(act('in', { type: 'approveJoin', joinId: pending[0]!.joinId }));
    expect(await late.next('welcome')).toMatchObject({ seat: 's3', game: 2 });

    gm.inbox.length = p.inbox.length = 0;
    gm.send(act('go2', { type: 'start' }));
    const again = (await p.next('event')).event;
    expect(again).toMatchObject({ kind: 'started', seq: 1 });
    expect(again).not.toMatchObject({ deckHash: (first as { deckHash: string }).deckHash });

    // A phone that slept through the switch holds a seq of the old game: it must start over, not get the new game's tail.
    const slept = await connect(code, '10.0.0.2');
    slept.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 3 });
    expect(await slept.next('reset')).toEqual({ type: 'reset', game: 2 });
    expect((await slept.next('welcome')).snapshot).not.toBeNull();
    // One that already knows this game just catches up.
    const awake = await connect(code, '10.0.0.2');
    awake.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 3, game: 2 });
    expect(await awake.next('welcome')).toMatchObject({ snapshot: null, game: 2 });
    expect((await awake.next('event')).event.seq).toBe(4);
  });

  it('switches to another game, and survives a restart of the room', async () => {
    const { code, gm, gmWelcome, stub } = await started();
    gm.send(act('end', { type: 'end' }));
    await gm.until('ended');
    expect(await next(code, { gmToken: gmWelcome.seatToken, game: 'bluff', turnSeconds: 30 })).toMatchObject({ ok: true });
    expect((await lobbyWhere(gm, (m) => m.game?.name === 'Bluff')).seats).toHaveLength(2);
    await evictDurableObject(stub);
    expect(await runInDurableObject(stub, (room) => [room.state, room.meta!.def?.name, room.meta!.turnSeconds, room.meta!.closed])).toEqual([null, 'Bluff', 30, false]);
  });

  it('a host gone after the end: the chosen successor takes over, back in the lobby, and can start the next game', async () => {
    const { code, gm, p, pWelcome, stub } = await started();
    gm.send(act('s', { type: 'setSuccessor', seat: 's2' }));
    await lobbyWhere(p, (m) => m.successor === 's2');
    gm.send(act('end', { type: 'end' }));
    await p.until('ended');
    gm.close();
    await lobbyWhere(p, (m) => m.seats[0]?.connected === false);
    expect(await alarm(stub)).not.toBeNull();
    await runInDurableObject(stub, (room) => void (room.gmGoneAt = Date.now() - 61_000));
    await runDurableObjectAlarm(stub);
    expect(await p.next('reset')).toEqual({ type: 'reset', game: 2 });
    expect((await lobbyWhere(p, (m) => m.seats[1]?.role === 'gm')).seats[0]).toMatchObject({ role: 'player' });
    expect(await alarm(stub)).toBeNull(); // done once, not over and over
    expect(await next(code, { gmToken: pWelcome.seatToken })).toMatchObject({ ok: true });
  });

  it('a host gone before a game starts: the others vote, so nobody is stuck in the lobby', async () => {
    const { gm, players, stub } = await lobby(2);
    gm.close();
    await lobbyWhere(players[0]!, (m) => m.seats[0]?.connected === false);
    players[0]!.send(act('v0', { type: 'handover', seat: 's2' }));
    expect(await players[0]!.next('reject')).toMatchObject({ reason: expect.stringContaining('may still come back') });
    await runInDurableObject(stub, (room) => void (room.gmGoneAt = Date.now() - 61_000));
    players[0]!.send(act('v1', { type: 'handover', seat: 's2' }));
    expect(await players[0]!.next('reject')).toMatchObject({ reason: 'vote recorded (1/2)' });
    players[1]!.send(act('v2', { type: 'handover', seat: 's2' }));
    expect((await lobbyWhere(players[1]!, (m) => m.seats[1]?.role === 'gm')).seats[0]).toMatchObject({ role: 'player' });
  });
});

describe('game night', () => {
  const night = async () => {
    const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ night: true, name: 'Avya' }) });
    expect(res.status).toBe(201);
    const { code, gmToken } = (await res.json()) as { code: string; gmToken: string };
    const gm = await connect(code);
    gm.send({ type: 'hello', roomCode: code, seatToken: gmToken, lastSeq: 0 });
    await gm.next('welcome');
    return { code, gmToken, gm, stub: env.ROOM.get(env.ROOM.idFromName(code)) };
  };
  const join = async (code: string, gm: Client, name: string, ip: string) => {
    const p = await connect(code, ip);
    p.send({ type: 'hello', roomCode: code, name, lastSeq: 0 });
    const { pending } = await lobbyWhere(gm, (m) => m.pending.some((x) => x.name === name));
    gm.send(act(`in-${name}`, { type: 'approveJoin', joinId: pending.find((x) => x.name === name)!.joinId }));
    await p.next('welcome');
    return p;
  };
  /** Ends the game under way as if the rules had named `winners`. */
  const finish = async (stub: DurableObjectStub<import('../src/room').Room>, gm: Client, winners: string[], id: string) => {
    await runInDurableObject(stub, (room) => void (room.rs = { ...room.rs!, winners }));
    gm.send(act(id, { type: 'end' }));
    await gm.until('ended');
  };

  it('someone let in after a game ends keeps their seat for the next one', async () => {
    const { code, gmToken, gm, stub } = await night();
    await join(code, gm, 'Bea', '10.0.0.2');
    expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
    gm.send(act('go', { type: 'start' }));
    await gm.until('turn');
    await finish(stub, gm, ['s2'], 'end1');
    await join(code, gm, 'Cy', '10.0.0.3');
    expect(await next(code, { gmToken })).toMatchObject({ ok: true });
    expect((await lobbyWhere(gm, (m) => !m.playing && m.night?.games.length === 1 && m.seats.length !== 2)).seats.map((s) => s.name)).toEqual(['Avya', 'Bea', 'Cy']);
  });

  const ask = async (code: string, name: string, ip: string) => {
    const p = await connect(code, ip);
    p.send({ type: 'hello', roomCode: code, name, lastSeq: 0 });
    return p;
  };

  it('auto accept: seats people at once, even with the host away, but not someone the host removed', async () => {
    const { code, gm } = await night();
    const early = await ask(code, 'Bea', '10.0.0.2');
    await lobbyWhere(gm, (m) => m.pending.length === 1);
    early.send(act('x', { type: 'setAutoJoin', on: true })); // not seated: refused
    expect(await early.next('error')).toMatchObject({ message: 'not seated' });
    gm.send(act('auto', { type: 'setAutoJoin', on: true }));
    expect(await early.next('welcome')).toMatchObject({ seat: 's2' }); // was already waiting
    early.send(act('y', { type: 'setAutoJoin', on: false }));
    expect(await early.next('reject')).toMatchObject({ reason: 'GM only' });

    gm.send(act('out', { type: 'remove', seat: 's2' }));
    expect(await early.next('error')).toMatchObject({ code: 'denied' });
    await ask(code, ' bea', '10.0.0.2');
    const { pending } = await lobbyWhere(gm, (m) => m.pending.length === 1);
    gm.send(act('ok', { type: 'approveJoin', joinId: pending[0]!.joinId })); // the host's own yes still counts
    await lobbyWhere(gm, (m) => m.seats.length === 2);

    gm.close();
    const cy = await ask(code, 'Cy', '10.0.0.3');
    expect(await cy.next('welcome')).toMatchObject({ role: 'player' });
  });

  it('during a game nobody comes in, not even with auto accept; once it ends they do', async () => {
    const { code, gmToken, gm, stub } = await night();
    await join(code, gm, 'Bea', '10.0.0.2');
    expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
    const cy = await ask(code, 'Cy', '10.0.0.3');
    const { pending } = await lobbyWhere(gm, (m) => m.pending.length === 1);
    gm.send(act('go', { type: 'start' }));
    await gm.until('turn');
    gm.send(act('in', { type: 'approveJoin', joinId: pending[0]!.joinId }));
    expect(await gm.next('reject')).toMatchObject({ reason: expect.stringMatching(/has ended/) });
    gm.send(act('auto', { type: 'setAutoJoin', on: true }));
    const dee = await ask(code, 'Dee', '10.0.0.4');
    expect((await lobbyWhere(gm, (m) => !!m.playing)).seats).toHaveLength(2);
    expect([...cy.all, ...dee.all]).toEqual([]);
    await finish(stub, gm, ['s2'], 'end1');
    for (const c of [cy, dee]) expect(await c.next('welcome')).toMatchObject({ snapshot: null });
    expect((await lobbyWhere(gm, (m) => m.seats.length === 4)).over).toBe(true);
  });

  it('the host leaves a running game: it goes on with a new host, and they can come back after it', async () => {
    const { code, gmToken, gm, stub } = await night();
    gm.send(act('auto', { type: 'setAutoJoin', on: true }));
    const bea = await ask(code, 'Bea', '10.0.0.2');
    await bea.next('welcome');
    await (await ask(code, 'Cy', '10.0.0.3')).next('welcome');
    expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
    gm.send(act('go', { type: 'start' }));
    await bea.until('turn');
    gm.send(act('bye', { type: 'leave' }));
    expect(await gm.closed).toBe(4000);
    const lobby = await lobbyWhere(bea, (m) => !!m.playing && m.seats.length === 2);
    expect([lobby.playing, lobby.seats.find((x) => x.role === 'gm')!.name]).toEqual([true, 'Bea']);
    const back = await ask(code, 'Avya', '10.0.0.1');
    await finish(stub, bea, ['s3'], 'end1');
    expect(await back.next('welcome')).toMatchObject({ role: 'player' });
  });

  it('a player can leave: from the lobby, during a game and after it; the host can not, and coming back needs no yes', async () => {
    const { code, gmToken, gm, stub } = await night();
    gm.send(act('auto', { type: 'setAutoJoin', on: true }));
    const people: Client[] = [];
    for (const [i, name] of ['Bea', 'Cy', 'Dee', 'Eli'].entries()) {
      const p = await ask(code, name, `10.0.0.${i + 2}`);
      await p.next('welcome');
      people.push(p);
    }
    const [bea, cy, dee] = people as [Client, Client, Client, Client];
    const names = async () => (await runInDurableObject(stub, (room) => room.seats())).map((s) => s.name);
    gm.send(act('no', { type: 'leave' }));
    expect(await gm.next('reject')).toMatchObject({ reason: expect.stringMatching(/end the night/) });
    bea.send(act('b', { type: 'leave' }));
    expect(await bea.next('error')).toMatchObject({ code: 'denied' });
    expect(await names()).toEqual(['Avya', 'Cy', 'Dee', 'Eli']);
    await (await ask(code, 'Bea', '10.0.0.2')).next('welcome');

    expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
    gm.send(act('go', { type: 'start' }));
    await gm.until('turn');
    cy.send(act('c', { type: 'leave' }));
    await gm.until('seatRemoved');
    expect(await names()).toEqual(['Avya', 'Dee', 'Eli', 'Bea']);
    expect(await runInDurableObject(stub, (room) => room.meta!.barred ?? [])).toEqual([]);

    await finish(stub, gm, ['s4'], 'end1');
    dee.send(act('d', { type: 'leave' }));
    expect(await dee.next('error')).toMatchObject({ code: 'denied' });
    await lobbyWhere(gm, (m) => !!m.over && m.seats.length === 3); // the others stay on the leaderboard
    expect(await next(code, { gmToken })).toMatchObject({ ok: true });
    expect(await names()).toEqual(['Avya', 'Eli', 'Bea']);
    expect(await runInDurableObject(stub, (room) => room.meta!.gone)).toBeUndefined();
  });

  it('starts with no game, keeps the same people and code across games, adds up the wins, and ends on a leaderboard', async () => {
    const { code, gmToken, gm, stub } = await night();
    const first = await gm.next('lobby');
    expect(first.game).toBeUndefined();
    expect(first.night).toEqual({ games: [], scores: [], ended: false });
    const p = await join(code, gm, 'Bea', '10.0.0.2');
    gm.send(act('early', { type: 'start' }));
    expect(await gm.next('reject')).toMatchObject({ reason: 'pick a game first' });
    expect(await next(code, { gmToken })).toMatchObject({ status: 400 });

    expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
    gm.send(act('go', { type: 'start' }));
    await p.until('turn');
    gm.send(act('soon', { type: 'endNight' }));
    expect(await gm.next('reject')).toMatchObject({ reason: 'finish the current game first' });
    await finish(stub, gm, ['s2'], 'end1');
    expect((await lobbyWhere(p, (m) => !!m.night?.games.length)).night).toEqual({
      games: [{ name: rummy.name, winners: ['s2'] }],
      scores: [{ seat: 's2', name: 'Bea', wins: 1, played: 1 }, { seat: 's1', name: 'Avya', wins: 0, played: 1 }],
      ended: false,
    });

    // Someone arriving after a game waits for the next one.
    const late = await connect(code, '10.0.0.3');
    late.send({ type: 'hello', roomCode: code, name: 'Cy', lastSeq: 0 });
    await lobbyWhere(gm, (m) => m.pending.length === 1);

    await evictDurableObject(stub);
    expect(await next(code, { gmToken })).toMatchObject({ ok: true });
    gm.send(act('go2', { type: 'start' }));
    await expect.poll(() => runInDurableObject(stub, (room) => room.state?.phase)).toBe('playing');
    await finish(stub, gm, ['s1', 's2'], 'end2');

    gm.send(act('bye', { type: 'endNight' }));
    const over = (await lobbyWhere(p, (m) => !!m.night?.ended)).night!;
    expect(over.scores.map((s) => [s.name, s.wins, s.played])).toEqual([['Bea', 2, 2], ['Avya', 1, 2]]);
    expect(await late.next('error')).toMatchObject({ code: 'room-closed' });
    expect(await next(code, { gmToken, game: 'bluff' })).toMatchObject({ status: 409 });
    // Someone who was away still finds the leaderboard.
    const back = await connect(code);
    back.send({ type: 'hello', roomCode: code, seatToken: gmToken, lastSeq: 0 });
    expect((await back.next('lobby')).night?.ended).toBe(true);
  });

  it('a game ended straight away with no winner is not counted; one played for a while is', async () => {
    const { code, gmToken, gm, stub } = await night();
    await join(code, gm, 'Bea', '10.0.0.2');
    for (const [i, ago] of [0, 3 * 60_000].entries()) {
      expect(await next(code, { gmToken, game: 'rummy-13' })).toMatchObject({ ok: true });
      gm.send(act(`go${i}`, { type: 'start' }));
      await gm.until('turn');
      await runInDurableObject(stub, (room) => void (room.meta!.night!.startedAt! -= ago));
      await finish(stub, gm, [], `end${i}`);
      expect(await runInDurableObject(stub, (room) => room.meta!.night!.games.length)).toBe(i);
    }
  });

  it('Bluff: only the first to get out has won', async () => {
    const { code, gmToken, gm, stub } = await night();
    await join(code, gm, 'Bea', '10.0.0.2');
    await join(code, gm, 'Cy', '10.0.0.3');
    expect(await next(code, { gmToken, game: 'bluff' })).toMatchObject({ ok: true });
    gm.send(act('go', { type: 'start' }));
    await gm.until('turn');
    await finish(stub, gm, ['s3', 's1'], 'end');
    expect(await runInDurableObject(stub, (room) => room.meta!.night!.games[0]!.winners)).toEqual(['s3']);
  });

  it('only the host ends the night, and only a game night has one', async () => {
    const { code, gm } = await night();
    const p = await join(code, gm, 'Bea', '10.0.0.2');
    p.send(act('x', { type: 'endNight' }));
    expect(await p.next('reject')).toMatchObject({ reason: 'GM only' });
    const plain = await lobby();
    plain.gm.send(act('x', { type: 'endNight' }));
    expect(await plain.gm.next('reject')).toMatchObject({ reason: 'this is not a game night' });
  });
});

describe('abandoned rooms', () => {
  it('deleted a month after the last phone leaves; anyone coming back keeps it', async () => {
    const { code, gm, p, gmWelcome, stub } = await started();
    expect(await alarm(stub)).toBeNull(); // someone is here
    gm.close();
    p.close();
    await expect.poll(() => alarm(stub)).toBeGreaterThan(Date.now() + ROOM_TTL_MS - 60_000);

    const back = await connect(code);
    back.send({ type: 'hello', roomCode: code, seatToken: gmWelcome.seatToken, lastSeq: 0 });
    await back.next('welcome');
    expect(await alarm(stub)).toBeNull();
    back.close();
    await expect.poll(() => alarm(stub)).not.toBeNull();

    await runDurableObjectAlarm(stub); // early: nothing is deleted
    expect(await runInDurableObject(stub, (room) => !!room.meta)).toBe(true);
    await runInDurableObject(stub, (room) => void (room.emptyAt = Date.now() - ROOM_TTL_MS));
    await runDurableObjectAlarm(stub);
    expect(await runInDurableObject(stub, async (_, s) => (await s.storage.list()).size)).toBe(0);
    const gone = await connect(code);
    expect(await gone.next('error')).toMatchObject({ code: 'room-not-found' });
  });
});

describe('Golf through the room', () => {
  it('nobody is sent a face-down card, and a phone that comes back sees the same table', async () => {
    const { code, gm, p, pWelcome, stub } = await lobby(1, { game: 'golf' });
    gm.send(act('go', { type: 'start' }));
    await gm.answer('go');
    for (const [who, c] of [['g', gm], ['p', p]] as const)
      for (const slot of [0, 4]) {
        c.send(act(`${who}${slot}`, { type: 'golf', act: 'flip', slot }));
        expect(await c.answer(`${who}${slot}`)).toMatchObject({ type: 'event' });
      }
    gm.send(act('draw', { type: 'golf', act: 'draw' }));
    await gm.answer('draw');
    gm.send(act('place', { type: 'golf', act: 'place', slot: 1 }));
    await gm.answer('place');
    const golf = (await runInDurableObject(stub, (room) => room.rs!.golf))!;
    const secret = [...Object.values(golf.hands).flatMap((h) => h.filter((c) => !c.up).map((c) => c.card)), ...golf.draw];
    const back = await connect(code, '10.0.0.2');
    back.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    const { snapshot } = await back.next('welcome');
    expect(snapshot!.rules!.golf).toMatchObject({ turn: 's2', stock: golf.draw.length, discard: golf.pile.at(-1) });
    expect(snapshot!.rules!.golf!.grids.s1!.map(Boolean)).toEqual([true, true, false, false, true, false]);
    for (const c of [gm, p, back]) {
      const seen = JSON.stringify(c.all);
      expect(secret.filter((id) => seen.includes(`"${id}"`))).toEqual([]);
    }
  });
});

describe('the turn timer in Sea Battle', () => {
  it('starts when both fleets are placed, though the first shot belongs to the player already on turn', async () => {
    const { gm, p, stub } = await lobby(1, { game: 'sea-battle', turnSeconds: 30 });
    gm.send(act('go', { type: 'start' }));
    await gm.answer('go');
    const ships = [0, 20, 40, 60, 80].map((at) => ({ at, down: false }));
    const turnAt = () => runInDurableObject(stub, (room) => room.turnAt);
    gm.send(act('f1', { type: 'fleet', ships }));
    await gm.answer('f1');
    expect(await turnAt()).toBeUndefined();
    p.send(act('f2', { type: 'fleet', ships }));
    await p.answer('f2');
    expect(await turnAt()).toBeGreaterThan(Date.now());
    await expireTurn(stub);
    await runDurableObjectAlarm(stub);
    expect(await runInDurableObject(stub, (room) => room.rs!.battle!.turn)).toBe('s2');
  });
});
