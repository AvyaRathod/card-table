// WebSocket helpers shared by the room tests.
import { type ClientMsg, type Event, GameDef, type Intent, type RedactedEvent, type ServerMsg } from '@cardtable/schema';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { expect } from 'vitest';
import { newCode } from '../src/index';
import type { Room } from '../src/room';

export const BASE = 'http://room.test';
export type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>;

/**
 * A room. By default through POST /rooms with a registered game (`game`, `options`; default 13-card Rummy). With `def`,
 * a custom definition is created straight on the Durable Object: the test-only way in, since the worker refuses
 * anything but registered games.
 */
export async function createRoom(opts: RoomOpts = {}) {
  const { def, ...body } = opts;
  if (def) {
    const code = newCode();
    const turnSeconds = typeof body.turnSeconds === 'number' ? body.turnSeconds : null;
    const gmToken = await env.ROOM.get(env.ROOM.idFromName(code)).create(code, GameDef.parse(def), 'Avya', body.plays !== false, turnSeconds, 60);
    expect(gmToken).toBeTruthy();
    return { code, gmToken: gmToken! };
  }
  const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ game: 'rummy-13', name: 'Avya', ...body }) });
  expect(res.status).toBe(201);
  return (await res.json()) as { code: string; gmToken: string };
}
/** `def`: any definition (fixtures are plain JSON), parsed here. */
export type RoomOpts = Record<string, unknown>;

export async function connect(code: string, ip = '10.0.0.1') {
  const res = await SELF.fetch(`${BASE}/rooms/${code}/ws`, { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
  const ws = res.webSocket!;
  ws.accept();
  const inbox: ServerMsg[] = [];
  /** Every message ever received, for leak checks. */
  const all: ServerMsg[] = [];
  const waiters: (() => void)[] = [];
  const closed = new Promise<number>((r) => ws.addEventListener('close', (e) => r(e.code)));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data as string) as ServerMsg;
    inbox.push(m);
    all.push(m);
    waiters.splice(0).forEach((f) => f());
  });
  return {
    inbox,
    all,
    closed,
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    /** Wait for and remove the first message of this type. */
    async next<T extends ServerMsg['type']>(type: T): Promise<Msg<T>> {
      for (;;) {
        const i = inbox.findIndex((m) => m.type === type);
        if (i >= 0) return inbox.splice(i, 1)[0] as Msg<T>;
        await new Promise<void>((r) => waiters.push(r));
      }
    },
    /** Wait for the next event, dropping everything before it. */
    async until(kind: Event['kind']): Promise<RedactedEvent> {
      for (;;) {
        const { event } = await this.next('event');
        if (event.kind === kind) return event;
      }
    },
    /** Wait for the answer to `reqId` (its first event, or its reject), dropping messages before it. */
    async answer(reqId: string): Promise<ServerMsg> {
      for (;;) {
        const i = inbox.findIndex((m) => (m.type === 'event' || m.type === 'reject') && m.reqId === reqId);
        if (i >= 0) return inbox.splice(0, i + 1).at(-1)!;
        await new Promise<void>((r) => waiters.push(r));
      }
    },
    close: () => ws.close(),
  };
}
export type Client = Awaited<ReturnType<typeof connect>>;

/** GM (s1) + `n` approved players (s2..), game not started. */
export async function lobby(n = 1, opts: RoomOpts = {}) {
  const { code, gmToken } = await createRoom(opts);
  const gm = await connect(code);
  gm.send({ type: 'hello', roomCode: code, seatToken: gmToken, lastSeq: 0 });
  const gmWelcome = await gm.next('welcome');
  const players: Client[] = [];
  const welcomes: Msg<'welcome'>[] = [];
  for (let i = 0; i < n; i++) {
    const p = await connect(code, `10.0.0.${i + 2}`);
    p.send({ type: 'hello', roomCode: code, name: `P${i + 2}`, lastSeq: 0 });
    let pending: Msg<'lobby'>['pending'] = [];
    while (!pending.length) pending = (await gm.next('lobby')).pending;
    gm.send({ type: 'intent', reqId: `a${i}`, intent: { type: 'approveJoin', joinId: pending[0]!.joinId } });
    welcomes.push(await p.next('welcome'));
    players.push(p);
  }
  return { code, gm, p: players[0]!, players, gmWelcome, pWelcome: welcomes[0]!, welcomes, stub: env.ROOM.get(env.ROOM.idFromName(code)) };
}

/** Lobby + started game; drains the setup events (`started` … first `turn`) from every client. */
export async function started(n = 1, opts: RoomOpts = {}) {
  const r = await lobby(n, opts);
  r.gm.send({ type: 'intent', reqId: 'go', intent: { type: 'start' } });
  const firsts = [];
  for (const c of [r.gm, ...r.players]) {
    firsts.push((await c.next('event')).event);
    await c.until('turn');
  }
  expect(firsts.every((e) => e.kind === 'started')).toBe(true);
  return { ...r, started: firsts[0]! };
}

export const act = (reqId: string, intent: Intent): ClientMsg => ({ type: 'intent', reqId, intent });
/** A harmless intent any seat may send at any time: bump your own points counter. */
export const bump = (reqId: string, seat = 's2') => act(reqId, { type: 'counter', counter: { counter: 'points', seat }, delta: 1 });
export const head = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (_, s) => s.storage.get<number>('head'));
export const alarm = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (_, s) => s.storage.getAlarm());
/** Pretend the turn deadline has passed (the alarm handler checks which deadline is due). */
export const expireTurn = (stub: DurableObjectStub<Room>) => runInDurableObject(stub, (room) => void (room.turnAt = Date.now() - 1));
export const lobbyWhere = async (c: Client, ok: (m: Msg<'lobby'>) => boolean) => {
  for (;;) {
    const m = await c.next('lobby');
    if (ok(m)) return m;
  }
};

/** Users test/setup.ts creates in the local database: one admin, two players. */
export const ADMIN_ID = '00000000-0000-4000-8000-00000000a001';
export const PLAYER_ID = '00000000-0000-4000-8000-00000000b001';
export const FRIEND_ID = '00000000-0000-4000-8000-00000000b002';

/** A token as Neon Auth would sign it for user `sub` (vitest.config.ts holds the test key). */
export async function accessToken(sub = ADMIN_ID, claims: { aud?: string; iss?: string; exp?: number; email?: string; emailVerified?: boolean } = {}) {
  const { SignJWT, importJWK } = await import('jose');
  const jwk = JSON.parse(env.TEST_AUTH_KEY) as import('jose').JWK;
  return new SignJWT({ role: 'authenticated', email: claims.email, emailVerified: claims.emailVerified })
    .setProtectedHeader({ alg: 'EdDSA', kid: jwk.kid })
    .setSubject(sub)
    .setIssuer(claims.iss ?? new URL(env.NEON_AUTH_URL!).origin)
    .setAudience(claims.aud ?? new URL(env.NEON_AUTH_URL!).origin)
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '1h')
    .sign(await importJWK(jwk, 'EdDSA'));
}
export const asAdmin = async (sub?: string) => ({ Authorization: `Bearer ${await accessToken(sub)}` });

/** Partner cafes: cafe A has an owner and staff, cafe B only an owner. `twoCafes` puts them in the database. */
export const OWNER_A = '00000000-0000-4000-8000-00000000c001';
export const STAFF_A = '00000000-0000-4000-8000-00000000c002';
export const OWNER_B = '00000000-0000-4000-8000-00000000c003';
export const CAFE_A = '00000000-0000-4000-8000-0000000ca00a';
export const CAFE_B = '00000000-0000-4000-8000-0000000ca00b';
/** Two tables a cafe. The tokens are what their QR codes hold. */
export const TABLES = {
  A1: { id: '00000000-0000-4000-8000-00000ca0a001', token: 'tableA1-0123456789abcd' },
  A2: { id: '00000000-0000-4000-8000-00000ca0a002', token: 'tableA2-0123456789abcd' },
  B1: { id: '00000000-0000-4000-8000-00000ca0b001', token: 'tableB1-0123456789abcd' },
  B2: { id: '00000000-0000-4000-8000-00000ca0b002', token: 'tableB2-0123456789abcd' },
};

/** A direct line to the test database; end it when done. */
export const testDb = async () => (await import('postgres')).default(env.HYPERDRIVE.connectionString, { max: 1, onnotice: () => {} });

/** Fresh cafes A (Hop House, INR, Asia/Kolkata) and B (Blue Door, EUR, Europe/Berlin), whatever was there before. */
export async function twoCafes() {
  const sql = await testDb();
  await sql.begin(async (tx) => {
    await tx`DELETE FROM cafes WHERE id IN (${CAFE_A}::uuid, ${CAFE_B}::uuid)`;
    await tx`INSERT INTO cafes (id, slug, name, timezone, currency, lat, lng, wifi_name, wifi_password, updated_by) VALUES
      (${CAFE_A}::uuid, 'hop-house', 'Hop House', 'Asia/Kolkata', 'INR', 12.9716, 77.5946, 'HopHouse-Guest', 'hops-and-malt', 'test'),
      (${CAFE_B}::uuid, 'blue-door', 'Blue Door', 'Europe/Berlin', 'EUR', 52.52, 13.405, null, '', 'test')`;
    await tx`INSERT INTO cafe_members (cafe_id, user_id, role) VALUES
      (${CAFE_A}::uuid, ${OWNER_A}::uuid, 'admin'), (${CAFE_A}::uuid, ${STAFF_A}::uuid, 'staff'), (${CAFE_B}::uuid, ${OWNER_B}::uuid, 'admin')`;
    for (const [name, t] of Object.entries(TABLES))
      await tx`INSERT INTO cafe_tables (id, cafe_id, label, token, position) VALUES (${t.id}::uuid, ${name[0] === 'A' ? CAFE_A : CAFE_B}::uuid, ${`Table ${name[1]}`}, ${t.token}, ${Number(name[1])})`;
  });
  await sql.end();
}
