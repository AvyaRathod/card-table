import type { NearbyClientMsg, NearbyServerMsg } from '@cardtable/schema';
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { networkHash, networkKey } from '../src/nearby';
import { BASE } from './helpers';

type M<T extends NearbyServerMsg['type']> = Extract<NearbyServerMsg, { type: T }>;

/** Raw text of every frame, for leak checks. */
const frames: string[] = [];

async function join(ip: string | null, id: string, name = id, visible = true) {
  const headers: Record<string, string> = { Upgrade: 'websocket' };
  if (ip) headers['CF-Connecting-IP'] = ip;
  const res = await SELF.fetch(`${BASE}/nearby/ws`, { headers });
  const ws = res.webSocket!;
  ws.accept();
  const inbox: NearbyServerMsg[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener('message', (e) => {
    frames.push(e.data as string);
    inbox.push(JSON.parse(e.data as string));
    waiters.splice(0).forEach((f) => f());
  });
  const c = {
    inbox,
    send: (m: NearbyClientMsg) => ws.send(JSON.stringify(m)),
    async next<T extends NearbyServerMsg['type']>(type: T, ok: (m: M<T>) => boolean = () => true): Promise<M<T>> {
      for (;;) {
        const i = inbox.findIndex((m) => m.type === type && ok(m as M<T>));
        if (i >= 0) return inbox.splice(0, i + 1).at(-1) as M<T>;
        await new Promise<void>((r) => waiters.push(r));
      }
    },
    /** Wait until the presence list names exactly these ids. */
    sees: (...ids: string[]) => c.next('presence', (m) => m.people.map((p) => p.id).sort().join() === [...ids].sort().join()),
    close: () => ws.close(),
  };
  c.send({ type: 'hello', id, name, visible });
  return c;
}

const invite = (to: string, code = 'ABCDEF'): NearbyClientMsg => ({ type: 'invite', to, code, game: 'Bluff', from: 'Asha' });

describe('nearby', () => {
  it('same network sees each other; another network does not; leaving updates the list', async () => {
    const a = await join('203.0.113.7', 'a', 'Asha');
    const b = await join('203.0.113.7', 'b', 'Ravi');
    const x = await join('198.51.100.9', 'x', 'Xavier');
    expect((await a.sees('b')).people).toEqual([{ id: 'b', name: 'Ravi' }]);
    await b.sees('a');
    await x.sees(); // alone on its network
    b.close();
    await a.sees();
    a.close();
    x.close();
  });

  it('IPv6 groups by /64; missing header and private addresses share the "local" network', async () => {
    expect(networkKey('2001:db8:1:2:aaaa::1')).toBe(networkKey('2001:0db8:0001:0002:ffff:1:2:3'));
    expect(networkKey('2001:db8:1:3::1')).not.toBe(networkKey('2001:db8:1:2::1'));
    expect(networkKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect([null, '127.0.0.1', '::1', '192.168.1.20', '10.1.2.3'].map(networkKey)).toEqual(Array(5).fill('local'));
    expect(await networkHash('203.0.113.7', 's1')).not.toBe(await networkHash('203.0.113.7', 's2'));
    const a = await join('2001:db8:1:2::10', 'a6');
    const b = await join('2001:db8:1:2:9::20', 'b6');
    const l = await join(null, 'l1');
    const m = await join('127.0.0.1', 'l2');
    await a.sees('b6');
    await l.sees('l2');
    await m.sees('l1');
    [a, b, l, m].forEach((c) => c.close());
  });

  it('invisible clients see others but are not listed; turning visible lists them', async () => {
    const a = await join('203.0.113.20', 'a');
    const hidden = await join('203.0.113.20', 'h', 'Hidden', false);
    await hidden.sees('a');
    await a.sees();
    hidden.send({ type: 'hello', id: 'h', name: 'Hidden', visible: true });
    await a.sees('h');
    a.close();
    hidden.close();
  });

  it('an invite reaches only its target, and the reply only the inviter', async () => {
    const gm = await join('203.0.113.30', 'gm', 'Asha');
    const ravi = await join('203.0.113.30', 'ravi', 'Ravi');
    const other = await join('203.0.113.30', 'other', 'Other');
    const far = await join('198.51.100.30', 'ravi', 'Ravi elsewhere'); // same id, other network
    await gm.sees('ravi', 'other');
    gm.send(invite('ravi'));
    expect(await ravi.next('invite')).toEqual({ type: 'invite', fromId: 'gm', from: 'Asha', code: 'ABCDEF', game: 'Bluff' });
    // A reply to someone who never invited you is refused.
    other.send({ type: 'inviteReply', to: 'gm', accepted: true });
    expect(await other.next('error')).toMatchObject({ code: 'bad-message' });
    ravi.send({ type: 'inviteReply', to: 'gm', accepted: false });
    expect(await gm.next('inviteReply')).toEqual({ type: 'inviteReply', fromId: 'ravi', name: 'Ravi', accepted: false });
    // Answered once: a second reply is refused.
    ravi.send({ type: 'inviteReply', to: 'gm', accepted: true });
    await ravi.next('error');
    // Someone not on this network can't be invited.
    gm.send(invite('nobody'));
    expect(await gm.next('error')).toEqual({ type: 'error', code: 'not-here', to: 'nobody' });
    // Drain with a round trip, then check nobody else got an invite.
    other.send({ type: 'hello', id: 'other', name: 'Other', visible: true });
    await other.next('presence');
    await far.next('presence');
    expect([...other.inbox, ...far.inbox].some((m) => m.type === 'invite')).toBe(false);
    [gm, ravi, other, far].forEach((c) => c.close());
  });

  it('rate limit: 1 invite per target per 10s, 20 per minute per sender', async () => {
    const gm = await join('203.0.113.40', 'gm');
    const targets = await Promise.all(Array.from({ length: 21 }, (_, i) => join('203.0.113.40', `t${i}`)));
    await gm.next('presence', (m) => m.people.length === 21);
    gm.send(invite('t0'));
    gm.send(invite('t0'));
    expect(await gm.next('error')).toEqual({ type: 'error', code: 'rate-limited', to: 't0' });
    for (let i = 1; i < 21; i++) gm.send(invite(`t${i}`));
    expect(await gm.next('error')).toEqual({ type: 'error', code: 'rate-limited', to: 't20' });
    for (let i = 0; i < 20; i++) await targets[i]!.next('invite');
    expect(targets[20]!.inbox.some((m) => m.type === 'invite')).toBe(false);
    [gm, ...targets].forEach((c) => c.close());
  });

  it('rejects bad messages and never sends an IP or the network hash', async () => {
    const a = await join('203.0.113.50', 'a');
    a.send({ type: 'invite', to: 'a', code: 'nope', game: 'x', from: 'y' } as unknown as NearbyClientMsg);
    expect(await a.next('error')).toMatchObject({ code: 'bad-message' });
    const hashes = await Promise.all(['203.0.113.7', '203.0.113.50', null].map((ip) => networkHash(ip, 'cardtable-dev-salt')));
    const all = frames.join('\n');
    for (const leak of [...hashes, '203.0.113', '198.51.100', '2001:db8', 'local']) expect(all).not.toContain(leak);
    a.close();
  });
});
