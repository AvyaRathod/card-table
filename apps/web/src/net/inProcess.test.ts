import type { Seat, ServerMsg } from '@cardtable/schema';
import { fakeEngine } from '@cardtable/schema/testing';
import { describe, expect, it } from 'vitest';
import { templates } from '../table/fixtures';
import { roomReducer } from '../table/useRoom';
import { InProcessTransport } from './inProcess';

const seats: Seat[] = [
  { id: 's1', name: 'Ravi', role: 'gm', plays: true },
  { id: 's2', name: 'Asha', role: 'player', plays: true },
];
const rng = { nextUint32: () => 7 };

function room() {
  const t = new InProcessTransport(fakeEngine, templates.rummy, seats, rng, () => 1000);
  const msgs: ServerMsg[] = [];
  t.onMessage((m) => msgs.push(m));
  return { t, msgs };
}

describe('InProcessTransport', () => {
  it('answers hello with a welcome holding the redacted snapshot after setup events', () => {
    const { t, msgs } = room();
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    expect(msgs).toHaveLength(1);
    const w = msgs[0] as Extract<ServerMsg, { type: 'welcome' }>;
    expect(w).toMatchObject({ type: 'welcome', seat: 's1', role: 'gm' });
    expect(w.snapshot?.seq).toBe(1); // `started` committed
    expect(Object.keys(w.snapshot!.zones)).toContain('hand@s2');
  });

  it('stamps seq/at/actor and echoes reqId on the resulting events', () => {
    const { t, msgs } = room();
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'endTurn' } });
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'endTurn' } });
    expect(msgs).toEqual([
      { type: 'event', reqId: 'r1', event: { kind: 'turn', seat: 's1', seq: 2, at: 1000, actor: 's1' } },
      { type: 'event', reqId: 'r2', event: { kind: 'turn', seat: 's1', seq: 3, at: 1000, actor: 's1' } },
    ]);
  });

  it('rejects room intents and engine refusals with the reqId', () => {
    const { t, msgs } = room();
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'start' } });
    expect(msgs[0]).toMatchObject({ type: 'reject', reqId: 'r1' });
    const refusing = new InProcessTransport({ ...fakeEngine, apply: () => ({ ok: false, reason: 'not your turn' }) }, templates.rummy, seats, rng);
    const got: ServerMsg[] = [];
    refusing.onMessage((m) => got.push(m));
    refusing.send({ type: 'intent', reqId: 'r9', intent: { type: 'endTurn' } });
    expect(got).toEqual([{ type: 'reject', reqId: 'r9', reason: 'not your turn' }]);
  });

  it('pass-and-play: actAs switches the acting/viewing seat', () => {
    const { t, msgs } = room();
    t.actAs('s2');
    expect(msgs[0]).toMatchObject({ type: 'welcome', seat: 's2', role: 'player' });
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'endTurn' } });
    expect(msgs[1]).toMatchObject({ type: 'event', event: { actor: 's2', seat: 's2' } });
  });

  it('feeds the client room reducer: welcome → events update snapshot and log', () => {
    const { t, msgs } = room();
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'endTurn' } });
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'start' } });
    const view = msgs.reduce((r, m) => roomReducer(fakeEngine, r, m), { seat: null, snapshot: null, log: [], error: null } as Parameters<typeof roomReducer>[1]);
    expect(view.seat).toBe('s1');
    expect(view.snapshot).toMatchObject({ seq: 2, turn: 's1' });
    expect(view.log).toHaveLength(1);
    expect(view.error).toBeTruthy();
  });
});
