import { type ClientMsg, ServerMsg, type Transport, type TransportStatus } from '@cardtable/schema';

const FATAL = new Set(['room-not-found', 'room-closed', 'bad-token', 'denied', 'rate-limited']);

export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:8787';

export interface WsOptions {
  code: string;
  /** Rejoin this seat. Without it, `name` asks the GM to seat us. */
  seatToken?: string;
  name?: string;
  server?: string;
  /** Called with the token from every `welcome`; store it to rejoin after a reload. */
  onToken?: (token: string) => void;
  /** Injectables for tests. */
  WebSocket?: typeof WebSocket;
  random?: () => number;
}

type Out = Extract<ClientMsg, { type: 'intent' }>;

/**
 * Online link to a room Durable Object (D1). Says hello on every (re)connect with the seat token and last seq,
 * reconnects with exponential backoff + full jitter, and keeps the event stream gap-free:
 * an out-of-order event triggers `resync{fromSeq}`, and events before we hold any state trigger a full snapshot (fromSeq 0).
 * Unconfirmed intents are resent after each welcome; the room applies a reqId at most once.
 * Duplicate events (seq already held) are passed on only when they carry a reqId, as the ack for that intent.
 */
export class WsTransport implements Transport {
  status: TransportStatus = 'connecting';
  private ws: WebSocket | null = null;
  private msgCbs = new Set<(m: ServerMsg) => void>();
  private statusCbs = new Set<(s: TransportStatus) => void>();
  private token?: string;
  /** Seq of the last event applied on top of a snapshot we hold; null = no game state yet. */
  private lastSeq: number | null = null;
  private resyncing = false;
  private outbox: Out[] = [];
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private WS: typeof WebSocket;
  private random: () => number;

  constructor(private opts: WsOptions) {
    this.token = opts.seatToken;
    this.WS = opts.WebSocket ?? WebSocket;
    this.random = opts.random ?? Math.random;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wake);
      document.addEventListener('visibilitychange', this.wake);
    }
    this.connect();
  }

  send(msg: ClientMsg): void {
    if (msg.type === 'hello') return; // the transport says hello itself on every connect
    if (msg.type === 'intent') this.outbox.push(msg);
    this.raw(msg);
  }

  onMessage(cb: (m: ServerMsg) => void) {
    this.msgCbs.add(cb);
    return () => void this.msgCbs.delete(cb);
  }

  onStatus(cb: (s: TransportStatus) => void) {
    this.statusCbs.add(cb);
    return () => void this.statusCbs.delete(cb);
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.wake);
      document.removeEventListener('visibilitychange', this.wake);
    }
    this.ws?.close();
    this.setStatus('closed');
  }

  /** Backoff before reconnect attempt `n` (0-based): full jitter over 0.5s·2^n, capped at 15s. */
  static delay(n: number, random: () => number) {
    return Math.round(random() * Math.min(15_000, 500 * 2 ** n));
  }

  private connect() {
    if (this.stopped) return;
    this.setStatus('connecting');
    const url = `${(this.opts.server ?? SERVER_URL).replace(/^http/, 'ws')}/rooms/${this.opts.code}/ws`;
    const ws = new this.WS(url);
    this.ws = ws;
    ws.onopen = () => {
      const hello: ClientMsg = this.token
        ? { type: 'hello', roomCode: this.opts.code, seatToken: this.token, lastSeq: this.lastSeq ?? 0 }
        : { type: 'hello', roomCode: this.opts.code, name: this.opts.name ?? 'Player', lastSeq: 0 };
      ws.send(JSON.stringify(hello));
    };
    ws.onmessage = (e) => {
      let parsed;
      try {
        parsed = ServerMsg.safeParse(JSON.parse(String(e.data)));
      } catch {}
      if (parsed?.success) this.receive(parsed.data);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      // 4000 = the room refused us for good (removed, denied, bad token), even if its error message got lost.
      if (e?.code === 4000) this.stopped = true;
      if (this.stopped) return this.setStatus('closed');
      this.setStatus('connecting');
      this.timer = setTimeout(() => this.connect(), WsTransport.delay(this.attempt++, this.random));
    };
  }

  /** Back online or back in front: retry now instead of waiting out the backoff. */
  // shortcut: a socket a suspended phone left half-dead still counts as connected until the browser fires close; add an app-level ping if resume feels slow.
  private wake = () => {
    if (this.stopped || this.ws || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    clearTimeout(this.timer);
    this.attempt = 0;
    this.connect();
  };

  private receive(msg: ServerMsg) {
    switch (msg.type) {
      case 'welcome':
        this.token = msg.seatToken;
        this.opts.onToken?.(msg.seatToken);
        this.attempt = 0;
        this.resyncing = false;
        if (msg.snapshot) this.lastSeq = msg.snapshot.seq;
        this.setStatus('open');
        this.emit(msg);
        for (const m of this.outbox) this.raw(m);
        return;
      case 'snapshot':
        this.lastSeq = msg.snapshot.seq;
        this.resyncing = false;
        return this.emit(msg);
      case 'event': {
        const { seq } = msg.event;
        if (msg.reqId) this.ack(msg.reqId);
        if (this.lastSeq === null || seq > this.lastSeq + 1) return this.resync(); // no base state, or a gap
        if (seq <= this.lastSeq) return msg.reqId ? this.emit(msg) : undefined;
        this.lastSeq = seq;
        this.resyncing = false;
        return this.emit(msg);
      }
      case 'reject':
        this.ack(msg.reqId);
        return this.emit(msg);
      case 'lobby':
        // Room intents emit no events; the lobby update is their ack.
        this.outbox = this.outbox.filter((m) => !['start', 'approveJoin', 'denyJoin'].includes(m.intent.type));
        return this.emit(msg);
      case 'error':
        if (FATAL.has(msg.code)) {
          this.stopped = true;
          this.ws?.close();
          this.setStatus('closed');
        }
        return this.emit(msg);
    }
  }

  private resync() {
    if (this.resyncing) return;
    this.resyncing = true;
    this.raw({ type: 'resync', fromSeq: this.lastSeq ?? 0 });
  }

  private ack(reqId: string) {
    this.outbox = this.outbox.filter((m) => m.reqId !== reqId);
  }

  private raw(msg: ClientMsg) {
    if (this.ws?.readyState === 1 && this.status === 'open') this.ws.send(JSON.stringify(msg));
  }

  private emit(msg: ServerMsg) {
    for (const cb of this.msgCbs) cb(msg);
  }

  private setStatus(s: TransportStatus) {
    if (s === this.status) return;
    this.status = s;
    for (const cb of this.statusCbs) cb(s);
  }
}
