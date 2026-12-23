import { DurableObject } from 'cloudflare:workers';
import { NearbyClientMsg, type NearbyPerson, type NearbyServerMsg } from '@cardtable/schema';
import { reportError } from './errors';
import type { Env } from './index';

export const TARGET_GAP_MS = 10_000; // one invite per target per 10s
export const SENDER_PER_MIN = 20; // invites per sender per minute

/**
 * Per-socket state, kept in the attachment so it survives hibernation (the DO keeps nothing else).
 * `sent` = this sender's invite times in the last minute, `last` = last invite time per target,
 * `invitedBy` = GM ids whose invite this socket may still answer.
 */
type Att = { id?: string; name?: string; visible?: boolean; sent: number[]; last: Record<string, number>; invitedBy: string[] };

const send = (ws: WebSocket, msg: NearbyServerMsg) => {
  try {
    ws.send(JSON.stringify(msg));
  } catch {} // closing; the client reconnects and says hello again
};

/**
 * One instance per network (named by a salted hash of the network key, which this object never sees in clear and
 * never sends). Lists the visible clients connected right now and relays invites between them.
 */
export class Nearby extends DurableObject<Env> {
  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ sent: [], last: {}, invitedBy: [] } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    try {
      this.message(ws, raw);
    } catch (err) {
      this.ctx.waitUntil(reportError(this.env, err, { where: 'nearby.message' }));
      throw err;
    }
  }

  private message(ws: WebSocket, raw: string | ArrayBuffer) {
    let parsed;
    try {
      parsed = NearbyClientMsg.safeParse(JSON.parse(raw as string));
    } catch {}
    if (!parsed?.success) return send(ws, { type: 'error', code: 'bad-message' });
    const msg = parsed.data;
    const att = ws.deserializeAttachment() as Att;
    if (msg.type === 'hello') {
      ws.serializeAttachment({ ...att, id: msg.id, name: msg.name, visible: msg.visible } satisfies Att);
      return this.broadcast();
    }
    if (!att.id || !att.name) return send(ws, { type: 'error', code: 'bad-message' });
    const targets = this.sockets().filter((s) => s.att.id === msg.to && s.ws !== ws);
    if (!targets.length) return send(ws, { type: 'error', code: 'not-here', to: msg.to });

    if (msg.type === 'invite') {
      const now = Date.now();
      const sent = att.sent.filter((t) => now - t < 60_000);
      const last = Object.fromEntries(Object.entries(att.last).filter(([, t]) => now - t < TARGET_GAP_MS));
      if (sent.length >= SENDER_PER_MIN || last[msg.to]) return send(ws, { type: 'error', code: 'rate-limited', to: msg.to });
      ws.serializeAttachment({ ...att, sent: [...sent, now], last: { ...last, [msg.to]: now } } satisfies Att);
      for (const t of targets) {
        // Capped so one socket's attachment stays small; only the latest inviters can be answered.
        t.ws.serializeAttachment({ ...t.att, invitedBy: [...t.att.invitedBy.filter((i) => i !== att.id), att.id].slice(-10) } satisfies Att);
        send(t.ws, { type: 'invite', fromId: att.id, from: msg.from, code: msg.code, game: msg.game });
      }
      return;
    }
    // inviteReply: only to someone who really invited this person.
    if (!att.invitedBy.includes(msg.to)) return send(ws, { type: 'error', code: 'bad-message', to: msg.to });
    ws.serializeAttachment({ ...att, invitedBy: att.invitedBy.filter((i) => i !== msg.to) } satisfies Att);
    for (const t of targets) send(t.ws, { type: 'inviteReply', fromId: att.id, name: att.name, accepted: msg.accepted });
  }

  webSocketClose(ws: WebSocket) {
    this.broadcast(ws);
  }

  webSocketError(ws: WebSocket) {
    this.broadcast(ws);
  }

  private sockets(except?: WebSocket) {
    return this.ctx.getWebSockets().flatMap((ws) => (ws === except ? [] : [{ ws, att: ws.deserializeAttachment() as Att }]));
  }

  /** Each socket gets the visible people other than itself (one entry per id, even with several tabs open). */
  private broadcast(except?: WebSocket) {
    const all = this.sockets(except);
    const people = new Map<string, NearbyPerson>();
    for (const { att } of all) if (att.visible && att.id && att.name) people.set(att.id, { id: att.id, name: att.name });
    for (const { ws, att } of all) send(ws, { type: 'presence', people: [...people.values()].filter((p) => p.id !== att.id) });
  }
}

/** Network key: the full IPv4 address, or the /64 prefix of an IPv6 address. Missing or private (local dev) = "local". */
export function networkKey(ip: string | null): string {
  if (!ip) return 'local';
  ip = ip.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, ''); // IPv4-mapped IPv6 → plain IPv4
  if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80:)/.test(ip)) return 'local';
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  return groups.slice(0, 4).map((g) => parseInt(g || '0', 16).toString(16)).join(':') + '::/64';
}

/** SHA-256(salt + key) hex: the DO name. Raw IPs never leave the Worker. */
export async function networkHash(ip: string | null, salt: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${networkKey(ip)}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
