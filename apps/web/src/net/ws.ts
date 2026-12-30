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
  /** Called once, for the first message we can't read: where it failed, never what it held (it may carry cards). */
  onUnreadable?: (issues: string[]) => void;
  /** Injectables for tests. */
  WebSocket?: typeof WebSocket;
  random?: () => number;
}

type Out = Extract<ClientMsg, { type: 'intent' }>;
type EventMsg = Extract<ServerMsg, { type: 'event' }>;

/** Intents that supersede an earlier queued one with the same key (only the latest choice may be resent). */
const supersedeKey = ({ intent: i }: Out) =>
  i.type === 'setSuccessor' ? 'successor' : i.type === 'setAutoJoin' ? 'autojoin' : i.type === 'approveJoin' || i.type === 'denyJoin' ? `join:${i.joinId}` : undefined;

/**
 * Online link to a room Durable Object (D1). Says hello on every (re)connect with the seat token and last seq,
 * reconnects with exponential backoff + full jitter, and keeps the event stream gap-free:
 * an out-of-order event triggers `resync{fromSeq}`, and events before we hold any state trigger a full snapshot (fromSeq 0).
 * Unconfirmed intents are resent after each welcome; the room applies a reqId at most once, but only remembers the last 50,
 * so every outbox entry must get confirmed by what the room really sends back for it (see `receive`).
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
  /** Which of the room's games `lastSeq` counts in; undefined = its first. */
  private game?: number;
  private resyncing = false;
  /** Unconfirmed intents; `sent` = written to the current socket after its welcome. */
  private outbox: { m: Out; sent: boolean }[] = [];
  /** Own (reqId-carrying) events dropped during a seq gap; passed on as acks once lastSeq covers them. */
  private held: EventMsg[] = [];
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private unreadable = false;
  private WS: typeof WebSocket;
  private random: () => number;

  constructor(private opts: WsOptions) {
    this.token = opts.seatToken;
    this.WS = opts.WebSocket ?? WebSocket;
    this.random = opts.random ?? Math.random;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wake);
      document.addEventListener('visibilitychange', this.wake);
      window.addEventListener('pagehide', this.leave);
      window.addEventListener('pageshow', this.wake);
    }
    this.connect();
  }

  send(msg: ClientMsg): void {
    if (msg.type === 'hello') return; // the transport says hello itself on every connect
    if (msg.type !== 'intent') return void this.raw(msg);
    const key = supersedeKey(msg);
    if (key) this.outbox = this.outbox.filter((o) => supersedeKey(o.m) !== key);
    this.outbox.push({ m: msg, sent: this.raw(msg) });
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
      window.removeEventListener('pagehide', this.leave);
      window.removeEventListener('pageshow', this.wake);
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
    for (const o of this.outbox) o.sent = false;
    ws.onopen = () => {
      const hello: ClientMsg = this.token
        ? { type: 'hello', roomCode: this.opts.code, seatToken: this.token, lastSeq: this.lastSeq ?? 0, ...(this.game && { game: this.game }) }
        : { type: 'hello', roomCode: this.opts.code, name: this.opts.name ?? 'Player', lastSeq: 0 };
      ws.send(JSON.stringify(hello));
    };
    ws.onmessage = (e) => {
      let parsed;
      try {
        parsed = ServerMsg.safeParse(JSON.parse(String(e.data)));
      } catch {}
      if (parsed?.success) return this.receive(parsed.data);
      if (this.unreadable) return;
      this.unreadable = true;
      this.opts.onUnreadable?.(parsed?.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.code}`) ?? ['not JSON']);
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

  private hangUp() {
    const old = this.ws;
    this.ws = null; // first, so its close is not taken for a lost connection
    if (!old) return;
    old.onopen = old.onmessage = null;
    old.close();
  }

  /**
   * Going to another page. Browsers keep the old page, socket and all, for the Back button: without this the room would
   * think the player is still here, and wait for them. Coming Back (pageshow) connects again.
   */
  private leave = () => {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.hangUp();
    this.setStatus('connecting');
  };

  /** Back online or back in front: retry now instead of waiting out the backoff. */
  // shortcut: a socket a suspended phone left half-dead still counts as connected until the browser fires close; add an app-level ping if resume feels slow.
  private wake = (e?: Event) => {
    if (this.stopped || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (this.ws) {
      // The phone was off the network and is on one again: the old socket belongs to the old network.
      if (e?.type !== 'online') return;
      this.hangUp();
    }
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
        this.game = msg.game;
        if (msg.snapshot) this.lastSeq = msg.snapshot.seq;
        this.setStatus('open');
        this.emit(msg);
        this.flushHeld();
        for (const o of this.outbox) o.sent = this.raw(o.m);
        return;
      case 'reset':
        // The old game is gone, and so is anything we still wanted to do in it.
        this.game = msg.game;
        this.lastSeq = null;
        this.resyncing = false;
        this.outbox = [];
        this.held = [];
        return this.emit(msg);
      case 'snapshot':
        this.lastSeq = msg.snapshot.seq;
        this.resyncing = false;
        this.emit(msg);
        return this.flushHeld();
      case 'event': {
        const { seq } = msg.event;
        if (msg.reqId) this.ack(msg.reqId);
        if (this.lastSeq === null || seq > this.lastSeq + 1) {
          // Resync replays carry no reqId: keep the ack and pass it on once the gap is filled or a snapshot covers it.
          // (No base state = start/reload: nothing of ours can be pending in the view yet.)
          if (msg.reqId && this.lastSeq !== null) this.held = [...this.held.filter((m) => m.reqId !== msg.reqId), msg]; // one ack per reqId: its last event
          return this.resync(); // no base state, or a gap
        }
        if (seq <= this.lastSeq) return msg.reqId ? this.emit(msg) : undefined;
        this.lastSeq = seq;
        this.resyncing = false;
        this.emit(msg);
        return this.flushHeld();
      }
      case 'reject':
        this.ack(msg.reqId);
        return this.emit(msg);
      case 'lobby':
        // A success with no events (setSuccessor, approve/denyJoin, pre-start remove) is answered only by this broadcast,
        // and a resend the room remembers is answered by nothing; the lobby after the welcome covers that case.
        // shortcut: any lobby confirms such sent intents, even one broadcast for another reason; if the socket then drops before the
        // room read them they are lost (never replayed stale). Upgrade: a server ack message carrying the reqId.
        this.outbox = this.outbox.filter((o) => !(o.sent && this.lobbyAcked(o.m)));
        return this.emit(msg);
      case 'drawing':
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
    this.outbox = this.outbox.filter((o) => o.m.reqId !== reqId);
  }

  /** Intents whose success the room answers with no event (start answers with its setup events). */
  private lobbyAcked({ intent: i }: Out) {
    return i.type === 'setSuccessor' || i.type === 'setAutoJoin' || i.type === 'approveJoin' || i.type === 'denyJoin' || i.type === 'endNight' || ((i.type === 'remove' || i.type === 'handover') && this.lastSeq === null);
  }

  /** Pass on held own events that the state we hold now includes; the reducer treats them as reqId-only acks. */
  private flushHeld() {
    const covered = this.held.filter((m) => this.lastSeq !== null && m.event.seq <= this.lastSeq);
    this.held = this.held.filter((m) => !covered.includes(m));
    for (const m of covered) this.emit(m);
  }

  /** True if written to an open, welcomed socket. */
  private raw(msg: ClientMsg): boolean {
    if (this.ws?.readyState !== 1 || this.status !== 'open') return false;
    this.ws.send(JSON.stringify(msg));
    return true;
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
