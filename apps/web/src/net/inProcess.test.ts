import type { Seat, ServerMsg } from '@cardtable/schema';
import { fakeEngine } from '@cardtable/schema/testing';
import { describe, expect, it, vi } from 'vitest';
import { engine, seededRng } from '@cardtable/engine';
import { bluff, rummy, solitaire } from '@cardtable/templates';
import { emptyRoom, roomReducer } from '../table/useRoom';
import { InProcessTransport } from './inProcess';

const seats: Seat[] = [
  { id: 's1', name: 'Ravi', role: 'gm', plays: true },
  { id: 's2', name: 'Asha', role: 'player', plays: true },
];
const rng = { nextUint32: () => 7 };

function room() {
  const t = new InProcessTransport(fakeEngine, rummy, seats, rng, () => 1000);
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
    const refusing = new InProcessTransport({ ...fakeEngine, apply: () => ({ ok: false, reason: 'not your turn' }) }, rummy, seats, rng);
    const got: ServerMsg[] = [];
    refusing.onMessage((m) => got.push(m));
    refusing.send({ type: 'intent', reqId: 'r9', intent: { type: 'endTurn' } });
    expect(got).toEqual([{ type: 'reject', reqId: 'r9', reason: 'not your turn' }]);
  });

  it('pass-and-play: actAs switches the acting/viewing seat', () => {
    const { t, msgs } = room();
    t.actAs('s2');
    // Welcome from just before the recent events, which are replayed for s2's log.
    expect(msgs[0]).toMatchObject({ type: 'welcome', seat: 's2', role: 'player', snapshot: { seq: 0 } });
    expect(msgs[1]).toMatchObject({ type: 'event', event: { kind: 'started', seq: 1 } });
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'endTurn' } });
    expect(msgs.at(-1)).toMatchObject({ type: 'event', event: { actor: 's2', seat: 's2' } });
  });

  it('feeds the client room reducer: welcome → events update snapshot and log', () => {
    const { t, msgs } = room();
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'endTurn' } });
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'start' } });
    const view = msgs.reduce((r, m) => roomReducer(fakeEngine, r, m), emptyRoom);
    expect(view.seat).toBe('s1');
    expect(view.snapshot).toMatchObject({ seq: 2, turn: 's1' });
    expect(view.log).toHaveLength(1);
    expect(view.error).toBeTruthy();
  });
});

describe('offline Solitaire on the real engine (R9)', () => {
  it('deals Klondike and plays draw, move and flip through InProcessTransport', () => {
    const t = new InProcessTransport(engine, solitaire, [{ id: 's1', name: 'You', role: 'gm', plays: true }], seededRng(42), () => 0);
    let view = emptyRoom;
    t.onMessage((m) => (view = roomReducer(engine, view, m)));
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    const zone = (k: string) => view.snapshot!.zones[k]!.cards;
    const visible = (k: string) => zone(k).filter((c) => !('hidden' in c));

    // Dealt: tableau i holds i cards with only the top one face up; 24 left in the stock.
    expect(zone('stock')).toHaveLength(24);
    for (let i = 1; i <= 7; i++) {
      expect(zone(`t${i}`)).toHaveLength(i);
      expect(visible(`t${i}`)).toEqual([zone(`t${i}`).at(-1)]);
    }

    // Draw: stock top → waste lands face up and visible.
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'move', from: { zone: 'stock' }, to: { zone: 'waste' }, cards: { top: 1 } } });
    expect(zone('stock')).toHaveLength(23);
    expect(visible('waste')).toHaveLength(1);

    // Move t2's face-up card onto t1 by id, then flip the card it uncovered.
    const top = zone('t2').at(-1) as { id: string };
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'move', from: { zone: 't2' }, to: { zone: 't1' }, cards: { ids: [top.id] } } });
    expect(zone('t1').map((c) => ('id' in c ? c.id : '?')).at(-1)).toBe(top.id);
    expect(zone('t2')).toEqual([{ hidden: true }]);
    t.send({ type: 'intent', reqId: 'r3', intent: { type: 'flip', zone: { zone: 't2' }, cards: { at: [0] } } });
    expect(visible('t2')).toHaveLength(1);

    expect(view.error).toBeNull();
    expect(view.log.map((e) => e.kind).slice(-3)).toEqual(['moved', 'moved', 'flipped']);
  });
});

describe('offline Bluff runs the rules in-process, like the room', () => {
  const seats3: Seat[] = [
    { id: 's1', name: 'Ravi', role: 'gm', plays: true },
    { id: 's2', name: 'Asha', role: 'player', plays: true },
    { id: 's3', name: 'Meera', role: 'player', plays: true },
  ];
  function play() {
    const t = new InProcessTransport(engine, bluff, seats3, seededRng(3), () => 0);
    let view = emptyRoom;
    t.onMessage((m) => (view = roomReducer(engine, view, m)));
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    return {
      t,
      view: () => view,
      as: (seat: string) => t.actAs(seat),
      hand: () => view.snapshot!.zones[`hand@${view.seat}`]!.cards as { id: string }[],
    };
  }

  it('starts with the rules view (play phase, s1 to lead) and refuses a player playing out of turn', () => {
    const g = play();
    expect(g.view().snapshot!.rules).toMatchObject({ phase: 'play', claim: null });
    expect(g.view().snapshot!.turn).toBe('s1');
    g.as('s2');
    g.t.send({ type: 'intent', reqId: 'm', intent: { type: 'claim', cards: [g.hand()[0]!.id], rank: '7' } });
    expect(g.view().error).toBe("you can't claim now");
  });

  it('claim → challenge: the lie is shown and the liar picks up the centre', () => {
    const g = play();
    const card = g.hand()[0]!.id;
    const rank = card.startsWith('A') ? 'K' : 'A'; // always a lie
    g.t.send({ type: 'intent', reqId: 'c', intent: { type: 'claim', cards: [card], rank } });
    expect(g.view().snapshot!.rules).toMatchObject({ phase: 'window', claim: { seat: 's1', rank, count: 1 } });
    g.as('s2');
    g.t.send({ type: 'intent', reqId: 'x', intent: { type: 'challenge' } });
    expect(g.view().error).toBeNull();
    expect(g.view().snapshot!.zones.centre!.cards).toEqual([]);
    expect(g.view().snapshot!.rules).toMatchObject({ phase: 'play', claim: null });
    expect(g.view().snapshot!.turn).toBe('s2');
  });

  it('claim → everyone believes → next player; then all pass → the pile is cleared and the claimer leads', () => {
    const g = play();
    g.t.send({ type: 'intent', reqId: 'c', intent: { type: 'claim', cards: [g.hand()[0]!.id], rank: '7' } });
    for (const s of ['s2', 's3']) {
      g.as(s);
      g.t.send({ type: 'intent', reqId: `p${s}`, intent: { type: 'pass' } });
    }
    expect(g.view().snapshot!.turn).toBe('s2');
    expect(g.view().snapshot!.rules).toMatchObject({ phase: 'play', claim: { seat: 's1', rank: '7' } });
    for (const s of ['s2', 's3']) {
      g.as(s);
      g.t.send({ type: 'intent', reqId: `q${s}`, intent: { type: 'pass' } });
    }
    // The claimer gets a turn too: the pile is cleared only once they pass as well.
    expect(g.view().snapshot!.zones.centre!.cards).toHaveLength(1);
    expect(g.view().snapshot!.turn).toBe('s1');
    g.as('s1');
    g.t.send({ type: 'intent', reqId: 'qs1', intent: { type: 'pass' } });
    expect(g.view().snapshot!.zones.centre!.cards).toEqual([]);
    expect(g.view().snapshot!.zones.out!.cards).toHaveLength(1);
    expect(g.view().snapshot!.turn).toBe('s1');
  });

  it('nobody answers a claim within CHALLENGE_SECONDS: the claim stands and the next player plays', () => {
    vi.useFakeTimers();
    try {
      const g = play();
      g.t.send({ type: 'intent', reqId: 'c', intent: { type: 'claim', cards: [g.hand()[0]!.id], rank: '7' } });
      vi.advanceTimersByTime(19_000);
      expect(g.view().snapshot!.rules).toMatchObject({ phase: 'window' });
      vi.advanceTimersByTime(1_000);
      expect(g.view().snapshot!.turn).toBe('s2');
      expect(g.view().snapshot!.rules).toMatchObject({ phase: 'play', claim: { seat: 's1', rank: '7' } });
      expect(g.view().snapshot!.zones.centre!.cards).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0); // closed: nothing left ticking
    } finally {
      vi.useRealTimers();
    }
  });
});
