import type { Event, GameIntent, GameState, ServerMsg, Snapshot } from '@cardtable/schema';
import { verifyDeck } from '@cardtable/engine';
import { rummy } from '@cardtable/templates';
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

afterEach(() => vi.restoreAllMocks());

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
    for (let i = 0; i < 11; i++) {
      const c = await connect(code, '10.9.9.9');
      c.send({ type: 'hello', roomCode: code, seatToken: 'guess' + i, lastSeq: 0 });
      codes.push((await c.next('error')).code);
    }
    expect(codes.slice(0, 10).every((c) => c === 'bad-token')).toBe(true);
    expect(codes[10]).toBe('rate-limited');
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
  const next = async (code: string, body: unknown) => {
    const res = await SELF.fetch(`${BASE}/rooms/${code}/next`, { method: 'POST', body: JSON.stringify(body) });
    return { status: res.status, ...((await res.json()) as { ok?: boolean; error?: string }) };
  };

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
    expect(await runInDurableObject(stub, (room) => [room.state, room.meta!.def.name, room.meta!.turnSeconds, room.meta!.closed])).toEqual([null, 'Bluff', 30, false]);
  });

  it('a host gone after the end never re-arms a takeover the finished game would refuse', async () => {
    const { gm, p, stub } = await started();
    gm.send(act('s', { type: 'setSuccessor', seat: 's2' }));
    await lobbyWhere(p, (m) => m.successor === 's2');
    gm.send(act('end', { type: 'end' }));
    await p.until('ended');
    gm.close();
    await lobbyWhere(p, (m) => m.seats[0]?.connected === false);
    expect(await alarm(stub)).toBeNull();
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
