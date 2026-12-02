import { rummy } from '@cardtable/templates';
import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { BASE, Client, waitFor } from './client';

/** GM + one player through the real WsTransport, game started. */
async function table() {
  const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ def: rummy, name: 'GM' }) });
  const { code, gmToken } = (await res.json()) as { code: string; gmToken: string };
  const stub = env.ROOM.get(env.ROOM.idFromName(code));
  const gm = new Client('GM', '10.8.0.1', code);
  gm.start(gmToken);
  await waitFor(() => !!gm.room.lobby, 'GM welcome');
  const p = new Client('P2', '10.8.0.2', code);
  p.start();
  await waitFor(() => !!gm.room.lobby?.pending.length, 'join request');
  gm.send({ type: 'approveJoin', joinId: gm.room.lobby!.pending[0]!.joinId }, false);
  await waitFor(() => !!p.seat, 'P2 welcome');
  gm.send({ type: 'start' }, false);
  await waitFor(() => !!gm.room.snapshot && !!p.room.snapshot, 'start');
  return { gm, p, stub };
}

describe('found by the simulation', () => {
  // BUG (apps/web/src/net/ws.ts, lane D): only start/approveJoin/denyJoin are dropped from the outbox on a `lobby`
  // message; setSuccessor (and lobby `remove`) emit no event, so they stay in the outbox forever and are resent after
  // every welcome. Once the room has forgotten the reqId (REQ_KEEP = 50 per seat) the stale resend is applied again,
  // silently undoing a later choice. Here: successor s2, 50 more GM intents, successor cleared, reconnect → s2 again.
  it.fails('a reconnect does not replay an old setSuccessor over a newer one', async () => {
    const { gm, p, stub } = await table();
    gm.send({ type: 'setSuccessor', seat: 's2' }, false);
    await waitFor(() => p.room.lobby?.successor === 's2', 'successor s2');
    for (let i = 0; i < 50; i++) gm.send({ type: 'counter', counter: { counter: 'points', seat: 's1' }, delta: 1 });
    await waitFor(() => gm.outstanding.size === 0, '50 bumps answered');
    gm.send({ type: 'setSuccessor', seat: null }, false);
    await waitFor(() => p.room.lobby?.successor === null, 'successor cleared');

    gm.drop();
    await waitFor(() => p.room.lobby?.seats[0]?.connected === false, 'GM gone');
    gm.setOnline();
    await waitFor(() => p.room.lobby?.seats[0]?.connected === true, 'GM back');
    await waitFor(() => gm.transport.status === 'open', 'GM open');
    // Give the resent outbox time to land.
    for (let i = 0; i < 20; i++) await runInDurableObject(stub, () => 0);
    expect(await runInDurableObject(stub, (room) => room.meta!.successor)).toBeNull();
  });

  // GAP (fairness, PRD "Fairness and hidden information"): the `started` event (deckHash) is the first event of the
  // game, which reaches every phone before it holds any state, so WsTransport swaps it for a snapshot and the client
  // log never holds it; Snapshot has no deckHash either (nor after a reload). A phone therefore cannot check
  // `ended` against the commitment from what the client keeps. Needs a contract decision (e.g. deckHash in Snapshot).
  it.fails('each phone keeps the deck commitment it needs to verify the deck at the end', async () => {
    const { gm, p } = await table();
    for (const c of [gm, p]) {
      const hasHash = c.room.log.some((e) => e.kind === 'started') || 'deckHash' in (c.room.snapshot ?? {});
      expect(hasHash, `${c.name} holds the deck hash`).toBe(true);
    }
  });
});
