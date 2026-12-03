'use client';
import { type NearbyClientMsg, type NearbyPerson, NearbyServerMsg } from '@cardtable/schema';
import { SERVER_URL, WsTransport } from '../net/ws';

/** What the GM sees per invited person. `wait` = rate-limited, try again in a few seconds. */
export type InviteState = 'invited' | 'joining' | 'declined' | 'wait';
export type IncomingInvite = Extract<NearbyServerMsg, { type: 'invite' }>;
export type NearbyState = { open: boolean; people: NearbyPerson[]; incoming: IncomingInvite[]; sent: Record<string, InviteState> };
export type Me = { id: string; name: string; visible: boolean };

export interface NearbyOptions {
  server?: string;
  /** Injectables for tests. */
  WebSocket?: typeof WebSocket;
  random?: () => number;
}

/**
 * Socket to the server's Nearby object for this network. Connected while anyone uses it (`acquire`) and the tab is
 * visible; reconnects with the same backoff as rooms; says hello again whenever name or visibility changes.
 */
export class NearbyClient {
  state: NearbyState = { open: false, people: [], incoming: [], sent: {} };
  private ws: WebSocket | null = null;
  private me: Me | null = null;
  private users = 0;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cbs = new Set<() => void>();
  private WS?: typeof WebSocket;

  constructor(private opts: NearbyOptions = {}) {
    this.WS = opts.WebSocket ?? (typeof WebSocket === 'undefined' ? undefined : WebSocket);
  }

  subscribe = (cb: () => void) => {
    this.cbs.add(cb);
    return () => void this.cbs.delete(cb);
  };
  get = () => this.state;

  /** Start using the connection; returns the release function. */
  acquire(): () => void {
    if (this.users++ === 0) {
      document.addEventListener('visibilitychange', this.wake);
      window.addEventListener('online', this.wake);
      this.wake();
    }
    return () => {
      if (--this.users > 0) return;
      document.removeEventListener('visibilitychange', this.wake);
      window.removeEventListener('online', this.wake);
      this.drop();
    };
  }

  setMe(me: Me) {
    if (this.me && this.me.id === me.id && this.me.name === me.name && this.me.visible === me.visible) return;
    this.me = me;
    this.hello();
  }

  invite(to: string, code: string, game: string, from: string) {
    if (this.raw({ type: 'invite', to, code, game, from })) this.set({ sent: { ...this.state.sent, [to]: 'invited' } });
  }

  reply(inv: IncomingInvite, accepted: boolean) {
    this.raw({ type: 'inviteReply', to: inv.fromId, accepted });
    this.set({ incoming: this.state.incoming.filter((i) => i !== inv) });
  }

  private wake = () => {
    if (document.visibilityState === 'hidden') return this.drop(); // pause: no socket while the tab is in the background
    if (this.ws || !this.users || !this.WS) return;
    clearTimeout(this.timer);
    this.attempt = 0;
    this.connect();
  };

  private connect() {
    const ws = new this.WS!(`${(this.opts.server ?? SERVER_URL).replace(/^http/, 'ws')}/nearby/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.set({ open: true });
      this.hello();
    };
    ws.onmessage = (e) => {
      let m;
      try {
        m = NearbyServerMsg.safeParse(JSON.parse(String(e.data)));
      } catch {}
      if (m?.success) this.receive(m.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.set({ open: false, people: [] });
      if (this.users && document.visibilityState !== 'hidden') this.timer = setTimeout(() => this.connect(), WsTransport.delay(this.attempt++, this.opts.random ?? Math.random));
    };
  }

  private drop() {
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    if (this.state.open) this.set({ open: false, people: [] });
  }

  private receive(m: NearbyServerMsg) {
    const sent = (to: string | undefined, s: InviteState | null) => {
      if (!to) return;
      const { [to]: _, ...rest } = this.state.sent;
      this.set({ sent: s ? { ...rest, [to]: s } : rest });
    };
    switch (m.type) {
      case 'presence':
        return this.set({ people: m.people });
      case 'invite':
        // One pending invite per inviter: a repeat replaces the old one.
        return this.set({ incoming: [...this.state.incoming.filter((i) => i.fromId !== m.fromId), m] });
      case 'inviteReply':
        return sent(m.fromId, m.accepted ? 'joining' : 'declined');
      case 'error':
        return sent(m.to, m.code === 'rate-limited' ? 'wait' : null);
    }
  }

  private hello() {
    if (this.me) this.raw({ type: 'hello', ...this.me });
  }

  private raw(m: NearbyClientMsg): boolean {
    if (this.ws?.readyState !== 1) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  private set(p: Partial<NearbyState>) {
    this.state = { ...this.state, ...p };
    for (const cb of this.cbs) cb();
  }
}
