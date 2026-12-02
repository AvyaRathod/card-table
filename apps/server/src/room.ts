import { DurableObject } from 'cloudflare:workers';
import {
  ClientMsg,
  type ErrorCode,
  type Event,
  type EventBody,
  type GameDef,
  type GameIntent,
  type GameState,
  type Intent,
  type RedactedEvent,
  type RoomIntent,
  type Seat,
  type SeatId,
  type ServerMsg,
} from '@cardtable/schema';
import { cryptoRng, engine } from './engine';
import type { Env } from './index';

const SNAP_EVERY = 50; // full GameState saved at every multiple of this seq
const MAX_GAP = 200; // resume further behind than this gets a snapshot instead of events
const REQ_KEEP = 50; // reqIds remembered per seat
const JOIN_LIMIT = 10; // join attempts per IP per room per minute

type Meta = { code: string; def: GameDef; seats: Seat[]; nextSeat: number; closed: boolean };
/** Per-socket identity, survives hibernation. `seat` once seated, `joinId`+`name` while waiting in the lobby. */
type Att = { ip: string; seat?: SeatId; joinId?: string; name?: string };
/** Remembered outcome of one reqId: the events as the sender saw them, or the refusal. */
type ReqResult = { reqId: string; events: RedactedEvent[]; reason?: string };
type Result = { ok: true; events: EventBody[] } | { ok: false; reason: string };

const pad = (n: number) => String(n).padStart(10, '0');
const evKey = (seq: number) => `ev:${pad(seq)}`;
const snapKey = (seq: number) => `snap:${pad(Math.floor(seq / SNAP_EVERY) * SNAP_EVERY)}`;
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
const ROOM_INTENTS = new Set(['start', 'approveJoin', 'denyJoin']);
const isRoomIntent = (i: Intent): i is RoomIntent => ROOM_INTENTS.has(i.type);
const send = (ws: WebSocket, msg: ServerMsg) => {
  try {
    ws.send(JSON.stringify(msg));
  } catch {} // socket already closing; it will resync on reconnect
};

/**
 * One game room. Storage (DO KV):
 *   meta           Meta (def, lobby seats, closed flag)
 *   tok:<token>    SeatId — seat tokens stored plain: storage already holds every hidden card, so a reader wins anyway
 *   head           seq of the last committed event (present once started)
 *   ev:<seq>       committed Event (full log, never trimmed)
 *   snap:<seq>     GameState at seq 0 (init) and every SNAP_EVERY
 *   req:<seat>     last REQ_KEEP ReqResults for that seat
 */
export class Room extends DurableObject<Env> {
  meta?: Meta;
  state: GameState | null = null;
  // shortcut: rate-limit counters live in memory and reset when the room hibernates; persist them if abuse shows up.
  joins = new Map<string, { n: number; t: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  /** Cold start: latest snapshot + tail of the log. */
  async load() {
    this.meta = await this.ctx.storage.get<Meta>('meta');
    const head = await this.ctx.storage.get<number>('head');
    this.state = head === undefined ? null : await this.stateAt(head);
  }

  async stateAt(seq: number, onEvent?: (e: Event, before: GameState) => void): Promise<GameState> {
    let s = (await this.ctx.storage.get<GameState>(snapKey(seq)))!;
    const tail = await this.ctx.storage.list<Event>({ prefix: 'ev:', start: evKey(s.seq + 1) });
    for (const e of tail.values()) {
      if (e.seq > seq && !onEvent) break;
      onEvent?.(e, s);
      s = engine.reduce(s, e);
    }
    return s;
  }

  /** RPC from the Worker. Returns the GM's seat token, or null if the code is taken. */
  async create(code: string, def: GameDef, name: string, plays: boolean): Promise<string | null> {
    if (this.meta) return null;
    const token = newToken();
    this.meta = { code, def, seats: [{ id: 's1', name, role: 'gm', plays }], nextSeat: 2, closed: false };
    await this.ctx.storage.put({ meta: this.meta, [`tok:${token}`]: 's1' });
    return token;
  }

  async fetch(req: Request): Promise<Response> {
    if (!this.meta) return new Response('room not found', { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ip: req.headers.get('CF-Connecting-IP') ?? 'local' } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let parsed;
    try {
      parsed = ClientMsg.safeParse(JSON.parse(raw as string));
    } catch {}
    if (!parsed?.success) return send(ws, { type: 'error', code: 'bad-message', message: 'unreadable message' });
    const msg = parsed.data;
    const att = ws.deserializeAttachment() as Att;
    if (msg.type === 'hello') return this.hello(ws, att, msg);
    if (!att.seat) return send(ws, { type: 'error', code: 'bad-message', message: 'not seated' });
    if (msg.type === 'resync') return this.sync(ws, att.seat, msg.fromSeq);
    return this.intent(att.seat, msg.reqId, msg.intent);
  }

  webSocketClose() {
    this.lobby();
  }

  seats(): Seat[] {
    return this.state?.seats ?? this.meta!.seats;
  }

  sockets() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, att: ws.deserializeAttachment() as Att }));
  }

  fail(ws: WebSocket, code: ErrorCode, message: string = code) {
    send(ws, { type: 'error', code, message });
    ws.close(4000, code);
  }

  limited(ip: string): boolean {
    const now = Date.now();
    const j = this.joins.get(ip);
    if (!j || now - j.t > 60_000) this.joins.set(ip, { n: 1, t: now });
    else if (++j.n > JOIN_LIMIT) return true;
    return false;
  }

  async hello(ws: WebSocket, att: Att, msg: Extract<ClientMsg, { type: 'hello' }>) {
    if (att.seat || att.joinId) return send(ws, { type: 'error', code: 'bad-message', message: 'already said hello' });
    if (msg.roomCode !== this.meta!.code) return this.fail(ws, 'room-not-found');
    if (msg.seatToken) {
      const seat = await this.ctx.storage.get<SeatId>(`tok:${msg.seatToken}`);
      if (!seat || !this.seats().some((s) => s.id === seat)) return this.fail(ws, this.limited(att.ip) ? 'rate-limited' : 'bad-token');
      ws.serializeAttachment({ ip: att.ip, seat } satisfies Att);
      await this.sync(ws, seat, msg.lastSeq, msg.seatToken);
      return this.lobby();
    }
    if (this.limited(att.ip)) return this.fail(ws, 'rate-limited');
    if (this.meta!.closed) return this.fail(ws, 'room-closed');
    if (!msg.name) return this.fail(ws, 'bad-message', 'name required to join');
    ws.serializeAttachment({ ip: att.ip, joinId: newToken().slice(0, 8), name: msg.name } satisfies Att);
    this.lobby();
  }

  /** Bring a seat up to date: events after `lastSeq` if the gap is small, else a full snapshot. With `token`, wraps it in `welcome`. */
  async sync(ws: WebSocket, seat: SeatId, lastSeq: number, token?: string) {
    const st = this.state;
    const full = st !== null && (lastSeq === 0 || lastSeq > st.seq || st.seq - lastSeq > MAX_GAP);
    const snapshot = full ? engine.redactState(st, seat) : null;
    if (token) send(ws, { type: 'welcome', seat, role: this.seats().find((s) => s.id === seat)!.role, seatToken: token, snapshot });
    else if (snapshot) send(ws, { type: 'snapshot', snapshot });
    if (!st || full || lastSeq === st.seq) return;
    const missed: RedactedEvent[] = [];
    await this.stateAt(lastSeq, (e, before) => e.seq > lastSeq && missed.push(engine.redactEvent(e, seat, before)));
    for (const event of missed) send(ws, { type: 'event', event });
  }

  lobby() {
    const socks = this.sockets();
    const on = new Set(socks.map((s) => s.att.seat));
    const msg: ServerMsg = {
      type: 'lobby',
      seats: this.seats().map((s) => ({ ...s, connected: on.has(s.id) })),
      pending: socks.flatMap(({ att }) => (att.joinId ? [{ joinId: att.joinId, name: att.name! }] : [])),
    };
    for (const { ws, att } of socks) if (att.seat) send(ws, msg);
  }

  async intent(seat: SeatId, reqId: string, intent: Intent) {
    const reqKey = `req:${seat}`;
    const done = (await this.ctx.storage.get<ReqResult[]>(reqKey)) ?? [];
    const prev = done.find((r) => r.reqId === reqId);
    if (prev) return this.reply(seat, reqId, prev);

    const puts: Record<string, unknown> = {};
    const after: (() => void)[] = [];
    let res: Result;
    try {
      res = isRoomIntent(intent) ? await this.roomIntent(seat, intent, puts, after) : this.state ? engine.apply(this.state, seat, intent as GameIntent, cryptoRng) : { ok: false, reason: 'game not started' };
    } catch (err) {
      res = { ok: false, reason: `engine error: ${(err as Error).message}` };
    }
    if (!res.ok) {
      const r = { reqId, events: [], reason: res.reason };
      await this.ctx.storage.put(reqKey, [...done, r].slice(-REQ_KEEP));
      return this.reply(seat, reqId, r);
    }

    // Stamp and reduce in memory (pure), persist everything in one transaction, only then broadcast.
    const actor = intent.type === 'start' ? null : seat;
    let s = this.state;
    const committed: [Event, GameState][] = [];
    for (const body of res.events) {
      const e = { ...body, seq: s!.seq + 1, at: Date.now(), actor } as Event;
      committed.push([e, s!]);
      s = engine.reduce(s!, e);
      puts[evKey(e.seq)] = e;
      if (e.seq % SNAP_EVERY === 0) puts[snapKey(e.seq)] = s;
      if (e.kind === 'ended') puts.meta = { ...this.meta!, closed: true };
    }
    if (s) puts.head = s.seq;
    const mine = committed.map(([e, before]) => engine.redactEvent(e, seat, before));
    puts[reqKey] = [...done, { reqId, events: mine }].slice(-REQ_KEEP);
    await this.ctx.storage.transaction(async (txn) => {
      for (const [k, v] of Object.entries(puts)) await txn.put(k, v);
    });
    this.state = s;
    if (puts.meta) this.meta = puts.meta as Meta;
    for (const f of after) f();

    for (const { ws, att } of this.sockets()) {
      if (!att.seat) continue;
      if (att.seat === seat) for (const event of mine) send(ws, { type: 'event', event, reqId });
      else for (const [e, before] of committed) send(ws, { type: 'event', event: engine.redactEvent(e, att.seat, before) });
    }
    if (isRoomIntent(intent)) this.lobby();
  }

  reply(seat: SeatId, reqId: string, r: ReqResult) {
    for (const { ws, att } of this.sockets()) {
      if (att.seat !== seat) continue;
      if (r.reason !== undefined) send(ws, { type: 'reject', reqId, reason: r.reason });
      else for (const event of r.events) send(ws, { type: 'event', event, reqId });
    }
  }

  /** Lobby/GM intents the room handles itself. Storage writes go into `puts` (committed with the reqId record), sends into `after`. */
  async roomIntent(seat: SeatId, intent: RoomIntent, puts: Record<string, unknown>, after: (() => void)[]): Promise<Result> {
    const meta = this.meta!;
    if (this.seats().find((s) => s.id === seat)?.role !== 'gm') return { ok: false, reason: 'GM only' };
    if (this.state) return { ok: false, reason: 'game already started' }; // shortcut: no mid-game joins; needs an engine seat-added event
    if (intent.type === 'start') {
      const players = meta.seats.filter((s) => s.plays).length;
      if (players < meta.def.players.min || players > meta.def.players.max) return { ok: false, reason: `needs ${meta.def.players.min}-${meta.def.players.max} players` };
      const { state, events } = engine.init(meta.def, meta.seats, cryptoRng);
      puts[snapKey(0)] = state;
      puts.head = 0;
      this.state = state; // committed by the caller together with the setup events
      return { ok: true, events };
    }
    const pending = this.sockets().find(({ att }) => att.joinId === intent.joinId);
    if (!pending) return { ok: false, reason: 'no such join request' };
    if (intent.type === 'denyJoin') {
      this.fail(pending.ws, 'denied');
      return { ok: true, events: [] };
    }
    const token = newToken();
    const joined: Seat = { id: `s${meta.nextSeat}`, name: pending.att.name!, role: 'player', plays: intent.plays ?? true };
    this.meta = { ...meta, seats: [...meta.seats, joined], nextSeat: meta.nextSeat + 1 };
    puts.meta = this.meta;
    puts[`tok:${token}`] = joined.id;
    pending.ws.serializeAttachment({ ip: pending.att.ip, seat: joined.id } satisfies Att);
    after.push(() => send(pending.ws, { type: 'welcome', seat: joined.id, role: 'player', seatToken: token, snapshot: null }));
    return { ok: true, events: [] };
  }
}
