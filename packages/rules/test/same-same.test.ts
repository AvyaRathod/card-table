import { buildDeck } from '@cardtable/engine';
import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { SAME_LOCK_MS, SAME_SECONDS, deadline, sameMatch, sameSymbols, skipTurn, viewOf } from '../src';
import { room } from './harness';

/** packages/templates sameSameDef (rules can't import templates). */
const def = (cards = 20) => ({
  schema: 1, id: 'same-same', name: 'Same Same', players: { min: 2, max: 8 }, deck: { base: 'same' },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'same', cards }, counters: [],
});
type Room = ReturnType<typeof room>;
const g = (r: Room) => r.rs.same!;
const answer = (r: Room, seat: string) => sameMatch(g(r).centre!, g(r).tops[seat]!);
const wrong = (r: Room, seat: string) => sameSymbols(g(r).centre!).find((s) => s !== answer(r, seat))!;
const tap = (r: Room, seat: string, symbol = answer(r, seat), now = 0, card = g(r).centre!) => r.rule(seat, { type: 'same', card, symbol }, now);
const late = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('the deck', () => {
  it('57 cards of 8 different symbols out of 57; any two cards share exactly one; every symbol is on 8 cards', () => {
    const cards = Array.from({ length: 57 }, (_, i) => sameSymbols(i));
    expect(buildDeck({ base: 'same' })).toHaveLength(57);
    for (const c of cards) expect(new Set(c).size).toBe(8);
    const on = new Map<number, number>();
    for (const s of cards.flat()) on.set(s, (on.get(s) ?? 0) + 1);
    expect([on.size, new Set(on.values())]).toEqual([57, new Set([8])]);
    for (const [i, a] of cards.entries())
      for (const [j, b] of cards.entries())
        if (i !== j) {
          expect(a.filter((s) => b.includes(s))).toEqual([sameMatch(i, j)]);
        }
  });
});

describe('Same Same', () => {
  it('deals one card each and one in the centre; short plays for 20, full for all that are left', () => {
    for (const [cards, players, total] of [[20, 2, 20], [20, 8, 20], [57, 2, 55], [57, 8, 49]] as const) {
      const r = room(def(cards), players);
      expect([g(r).centre !== null, g(r).pile.length + 1, Object.keys(g(r).tops).length]).toEqual([true, total, players]);
      expect(new Set([g(r).centre, ...g(r).pile, ...Object.values(g(r).tops)]).size).toBe(total + players);
    }
    expect(g(room(def(), 3, 7))).toEqual(g(room(def(), 3, 7))); // same seed, same game
    expect(g(room(def(), 3, 7)).pile).not.toEqual(g(room(def(), 3, 8)).pile);
  });

  it('a right tap takes the centre card and the next comes up; everyone may tap, whoever has the turn', () => {
    const r = room(def(), 3);
    const [card, symbol, coming] = [g(r).centre!, answer(r, 's3'), g(r).pile[0]];
    expect(tap(r, 's3').ok).toBe(true);
    expect(g(r)).toMatchObject({ centre: coming, n: 2, tops: { s3: card }, won: { s1: 1, s2: 1, s3: 2 }, last: { seat: 's3', card, symbol } });
  });

  it('a wrong tap locks only that player, for 2 seconds; a picture on neither card is refused', () => {
    const r = room(def(), 2);
    expect(tap(r, 's1', wrong(r, 's1'), 1000).ok).toBe(true);
    expect(g(r)).toMatchObject({ n: 1, won: { s1: 1 }, misses: { s1: 1, s2: 0 } });
    tap(r, 's1', answer(r, 's1'), 1000 + SAME_LOCK_MS - 1); // right, but too soon
    tap(r, 's1', wrong(r, 's1'), 1000 + SAME_LOCK_MS - 1); // and more tapping does not make it longer
    expect(g(r)).toMatchObject({ n: 1, misses: { s1: 1 } });
    tap(r, 's1', answer(r, 's1'), 1000 + SAME_LOCK_MS);
    expect(g(r)).toMatchObject({ n: 2, won: { s1: 2 } });
    tap(r, 's1', wrong(r, 's1'), 5000);
    tap(r, 's2', answer(r, 's2'), 5001);
    expect(g(r).won).toEqual({ s1: 2, s2: 2 });
    const neither = Array.from({ length: 57 }, (_, i) => i).find((s) => ![g(r).centre!, g(r).tops.s2!].some((c) => sameSymbols(c).includes(s)))!;
    expect(tap(r, 's2', neither, 9000).ok).toBe(false);
    expect(g(r).misses.s2).toBe(0);
  });

  it('two race for one card: the first to arrive takes it, the late tap does nothing and locks nobody', () => {
    const r = room(def(), 2);
    const [card, mine] = [g(r).centre!, answer(r, 's2')];
    tap(r, 's1');
    const after = JSON.stringify(r.rs);
    expect(tap(r, 's2', mine, 0, card).ok).toBe(true);
    expect(JSON.stringify(r.rs)).toBe(after);
    tap(r, 's2');
    expect(g(r).won).toEqual({ s1: 2, s2: 2 });
  });

  it('after 30 seconds with no match the centre card goes out; a wrong tap does not restart that clock', () => {
    const r = room(def(), 2);
    const clock = deadline(r.rs, 60);
    expect(clock.seconds).toBe(SAME_SECONDS);
    tap(r, 's1', wrong(r, 's1'));
    expect(deadline(r.rs, null)).toEqual(clock);
    const [card, coming] = [g(r).centre, g(r).pile[0]];
    late(r);
    expect(g(r)).toMatchObject({ centre: coming, n: 2, won: { s1: 1, s2: 1 }, last: { seat: null, card, symbol: null } });
    expect(deadline(r.rs, null).key).not.toBe(clock.key);
  });

  it('ends when the last centre card goes, taken or not: most cards win, ties share', () => {
    const r = room(def(3), 3);
    for (const s of ['s1', 's2', 's2']) tap(r, s);
    expect([r.state.phase, r.rs.winners, g(r).won, g(r).centre]).toEqual(['ended', ['s2'], { s1: 2, s2: 3, s3: 1 }, null]);
    expect(tap(r, 's1', 0, 0, 0).ok).toBe(false);
    expect(deadline(r.rs, null).seconds).toBeNull();

    const tie = room(def(3), 3);
    tap(tie, 's1');
    tap(tie, 's3');
    late(tie);
    expect([tie.state.phase, tie.rs.winners]).toEqual(['ended', ['s1', 's3']]);
  });

  it('plays both lengths to the end', () => {
    for (const [cards, takes] of [[20, 20], [57, 53]] as const) {
      const r = room(def(cards), 4);
      let n = 0;
      while (r.state.phase === 'playing') tap(r, `s${(n++ % 4) + 1}`);
      expect(n).toBe(takes);
      expect(Object.values(g(r).won).reduce((a, b) => a + b)).toBe(takes + 4);
    }
  });

  it('a removed player is gone and the others go on; the last one left wins', () => {
    const r = room(def(), 3);
    tap(r, 's2');
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(g(r)).toMatchObject({ order: ['s1', 's3'], step: 'play', last: null });
    expect(tap(r, 's2', 0).ok).toBe(false);
    tap(r, 's3');
    expect(g(r).won).toEqual({ s1: 1, s3: 2 });
    r.act('s1', { type: 'remove', seat: 's3' });
    expect([r.state.phase, r.rs.winners]).toEqual(['ended', ['s1']]);
  });

  it('phones see how many cards are to come, never which, nor the waits', () => {
    const r = room(def(), 2);
    tap(r, 's1', wrong(r, 's1'), 1000);
    for (const seat of ['s1', 's2']) {
      const v = redactRulesView(viewOf(r.rs), seat).same!;
      expect(Object.keys(v).sort()).toEqual(['centre', 'last', 'left', 'misses', 'n', 'order', 'step', 'tops', 'won']);
      expect(v.left).toBe(19);
    }
  });
});
