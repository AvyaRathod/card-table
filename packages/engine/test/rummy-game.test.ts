import { describe, expect, it } from 'vitest';
import { GameDef, type SeatId, zoneKey } from '@cardtable/schema';
import { engine } from '../src';
import rummyJson from '../../schema/test/fixtures/rummy-13.json';
import { room } from './table';

const rummy = GameDef.parse(rummyJson);

// Phase 0 exit test, engine half: a whole 13-card Rummy game on one device, every move through apply/reduce.
describe('scripted Rummy game', () => {
  it('plays draw/discard turns until a declare, then the GM scores and ends', () => {
    const t = room(rummy, 3, 2026);
    const hand = (s: SeatId) => ({ zone: 'hand', seat: s });
    const cards = (s: SeatId) => t.state.zones[zoneKey(hand(s))]!.cards;

    for (let turn = 0; turn < 12; turn++) {
      const me = t.state.turn!;
      // Alternate drawing from the face-down pile and taking the face-up discard.
      if (turn % 2) t.act(me, { type: 'move', from: { zone: 'discard' }, to: hand(me), cards: { top: 1 }, faceUp: false });
      else t.act(me, { type: 'move', from: { zone: 'draw' }, to: hand(me), cards: { top: 1 } });
      expect(cards(me)).toHaveLength(14);
      t.act(me, { type: 'sort', zone: hand(me), order: cards(me).map((c) => c.id).sort() });
      t.act(me, { type: 'move', from: hand(me), to: { zone: 'discard' }, cards: { ids: [cards(me)[0]!.id] } });
      expect(cards(me)).toHaveLength(13);
      expect(t.state.zones.discard!.cards.at(-1)!.faceUp).toBe(true);
      t.act(me, { type: 'endTurn' });
      expect(t.state.turn).not.toBe(me);
    }

    // Declare: draw, lay 13 cards out as melds (4+3+3+3), discard the last card.
    const winner = t.state.turn!;
    t.act(winner, { type: 'move', from: { zone: 'draw' }, to: hand(winner), cards: { top: 1 } });
    for (const n of [4, 3, 3, 3]) t.act(winner, { type: 'move', from: hand(winner), to: { zone: 'melds', seat: winner }, cards: { at: [0, 1, 2, 3].slice(0, n) } });
    t.act(winner, { type: 'move', from: hand(winner), to: { zone: 'discard' }, cards: { top: 1 } });
    expect(cards(winner)).toHaveLength(0);
    expect(t.state.zones[`melds@${winner}`]!.cards).toHaveLength(13);

    // GM scores the losers and ends the game.
    for (const s of t.state.seats.filter((x) => x.id !== winner)) t.act('s1', { type: 'counter', counter: { counter: 'points', seat: s.id }, delta: 20 });
    t.act('s1', { type: 'end' });
    expect(t.state.phase).toBe('ended');

    // Every card exactly once, and the log replays to the same state.
    const ids = Object.values(t.state.zones).flatMap((z) => z.cards.map((c) => c.id));
    expect(new Set(ids).size).toBe(106);
    expect(ids).toHaveLength(106);
    expect(t.log.reduce((s, e) => engine.reduce(s, e), t.initial)).toEqual(t.state);
    expect(t.state.counters[`points@${winner}`]).toBe(0);

    // Each player's redacted stream ends where the server's view does; melds are public, other hands are not.
    for (const v of t.state.seats.map((s) => s.id)) {
      let full = t.initial;
      let snap = engine.redactState(full, v);
      for (const e of t.log) {
        snap = engine.reduce(snap, engine.redactEvent(e, v, full));
        full = engine.reduce(full, e);
      }
      expect(snap).toEqual(engine.redactState(t.state, v));
      expect(snap.zones[`melds@${winner}`]!.cards.every((c) => 'id' in c)).toBe(true);
      for (const s of t.state.seats) if (s.id !== v) expect(snap.zones[`hand@${s.id}`]!.cards.every((c) => 'hidden' in c)).toBe(true);
    }
  });
});
