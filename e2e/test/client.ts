import { engine } from '@cardtable/engine';
import type { Intent, ServerMsg } from '@cardtable/schema';
import { SELF } from 'cloudflare:test';
// The real web client code: reconnect/resume/gap rules (WsTransport) and state folding (roomReducer).
import { WsTransport } from '../../apps/web/src/net/ws';
import { type RoomView, emptyRoom, roomReducer } from '../../apps/web/src/table/useRoom';

export const BASE = 'http://room.test';
export const tick = () => new Promise((r) => setTimeout(r, 1));

/** Poll `ok` until true; throws `what` after `ms`. */
export async function waitFor(ok: () => boolean, what: string, ms = 5000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await tick();
  }
}

/**
 * One simulated phone: the web app's WsTransport over a real WebSocket to the Worker (SELF.fetch upgrade),
 * folding every message with the web app's roomReducer (engine.reduce). `online=false` holds the next connect
 * attempt until the phone comes back, so a drop can last several steps.
 */
export class Client {
  room: RoomView = emptyRoom;
  /** Every message the socket ever delivered (leak scan), and how far the scan got. */
  raw: ServerMsg[] = [];
  scanned = 0;
  online = true;
  token?: string;
  transport!: WsTransport;
  sock?: { drop(code?: number): void };
  /** Gap/order violations seen while applying events. */
  errors: string[] = [];
  /** First time each seq was applied (latency). */
  appliedAt = new Map<number, number>();
  /** Unanswered tracked intents. */
  outstanding = new Set<string>();
  /** Every answer seen per reqId: seqs of its events, or 'rejected'. More than one distinct answer = applied twice. */
  acks = new Map<string, Set<number | 'rejected'>>();
  arrivals = new Map<string, number>();
  sentIntents = new Map<string, Intent>();
  private n = 0;
  private wake?: () => void;

  constructor(
    readonly name: string,
    readonly ip: string,
    readonly code: string,
  ) {}

  get seat() {
    return this.room.seat;
  }

  /** (Re)create the transport with fresh client state, like a page load. */
  start(seatToken?: string) {
    this.room = emptyRoom;
    this.outstanding.clear();
    this.transport = new WsTransport({
      code: this.code,
      seatToken,
      name: this.name,
      server: BASE,
      WebSocket: this.socketClass() as unknown as typeof WebSocket,
      random: () => 0, // reconnect at once; `online` models how long the phone is away
      onToken: (t) => (this.token = t),
    });
    this.transport.onMessage((m) => this.receive(m));
  }

  send(intent: Intent, track = true): string {
    const reqId = `${this.name}.${++this.n}`;
    if (track) this.outstanding.add(reqId);
    this.sentIntents.set(reqId, intent);
    this.transport.send({ type: 'intent', reqId, intent });
    return reqId;
  }

  /** Resend an earlier reqId verbatim (a retry the room must not apply twice). */
  resend(reqId: string, intent: Intent) {
    this.outstanding.add(reqId);
    this.transport.send({ type: 'intent', reqId, intent });
  }

  drop() {
    this.online = false;
    this.sock?.drop();
  }

  setOnline() {
    this.online = true;
    this.wake?.();
  }

  private ack(reqId: string, a: number | 'rejected') {
    this.outstanding.delete(reqId);
    this.arrivals.set(reqId, (this.arrivals.get(reqId) ?? 0) + 1);
    const s = this.acks.get(reqId) ?? new Set();
    this.acks.set(reqId, s.add(a));
  }

  private receive(m: ServerMsg) {
    if (m.type === 'event') {
      const s = this.room.snapshot;
      if (s && m.event.seq > s.seq) {
        if (m.event.seq !== s.seq + 1) this.errors.push(`${this.name}: applied seq ${m.event.seq} on top of ${s.seq}`);
        if (!this.appliedAt.has(m.event.seq)) this.appliedAt.set(m.event.seq, performance.now());
      }
      if (m.reqId) this.ack(m.reqId, m.event.seq);
    }
    if (m.type === 'reject') this.ack(m.reqId, 'rejected');
    this.room = roomReducer(engine, this.room, m);
  }

  private gate(): Promise<void> {
    return this.online ? Promise.resolve() : new Promise((r) => (this.wake = r));
  }

  /** A WebSocket-shaped class (what WsTransport news up) over a Worker WebSocket from SELF.fetch. */
  private socketClass() {
    const c = this;
    return class SimSocket {
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      private ws?: WebSocket;
      constructor(url: string) {
        c.sock = this;
        void this.open(url);
      }
      private async open(url: string) {
        await c.gate();
        if (this.readyState === 3) return;
        const res = await SELF.fetch(url.replace(/^ws/, 'http'), { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': c.ip } });
        const ws = res.webSocket;
        if (!ws) return this.drop();
        ws.accept();
        this.ws = ws;
        ws.addEventListener('message', (e) => {
          if (this.readyState !== 1) return;
          const data = String(e.data);
          c.raw.push(JSON.parse(data) as ServerMsg);
          this.onmessage?.({ data });
        });
        ws.addEventListener('close', (e) => this.drop(e.code));
        this.readyState = 1;
        this.onopen?.();
      }
      send(data: string) {
        if (this.readyState === 1) this.ws!.send(data);
      }
      close() {
        this.drop(1000);
      }
      /** Network drop: the room sees the socket close, the transport sees onclose and starts reconnecting. */
      drop(code = 1006) {
        if (this.readyState === 3) return;
        this.readyState = 3;
        try {
          this.ws?.close();
        } catch {}
        this.onclose?.({ code });
      }
    };
  }
}
