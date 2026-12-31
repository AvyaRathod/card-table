import { describe, expect, it } from 'vitest';
import { deadline, skipTurn } from '../src';
import { dieOf, mansionMove } from '../src/patterns/mansion';
import { room } from './harness';

const def = {
  schema: 1, id: 'mansion-of-happiness', name: 'Mansion', players: { min: 2, max: 6 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'mansion' }, counters: [],
};
type M = Parameters<typeof mansionMove>[0];
const board = (pos: Record<string, number>, more: Partial<M> = {}): M => ({ step: 'play', order: Object.keys(pos), seated: Object.keys(pos), turn: 'a', turns: 1, pos, locked: {}, over: [], last: null, ...more });
/** Player a throws: [their stops…], and everyone's squares after. */
const go = (m: M, die: number) => ({ stops: mansionMove(m, 'a', die).map((x) => x.legs.map((l) => l.to)), pos: m.pos, m });

describe('mansion', () => {
  it('a virtue carries 6 further, a vice sends back, the other pictures to their square', () => {
    expect(go(board({ a: 0, b: 0 }), 2).stops).toEqual([[2, 8]]);
    for (const at of [7, 20, 25, 61]) expect(go(board({ a: at - 3, b: 0 }), 3).stops, `${at}`).toEqual([[at, at - 3]]);
    for (const [at, to] of [[6, 10], [9, 12], [14, 6], [17, 11], [26, 18], [28, 22], [43, 36], [47, 40], [63, 55]] as const)
      expect(go(board({ a: at - 1, b: 0 }), 1).stops, `${at}`).toEqual([[at, to]]);
  });

  it('only the guilty are punished: landing with the die on a place of punishment does nothing', () => {
    for (const at of [11, 22, 30, 36, 40, 50, 55]) expect(go(board({ a: at - 1, b: 0 }), 1).m).toMatchObject({ pos: { a: at }, locked: {} });
  });

  it('the newcomer takes the place, also after being sent there; outside the board nobody is moved', () => {
    expect(go(board({ a: 1, b: 5, c: 0 }), 4)).toMatchObject({ stops: [[5], [1]], pos: { a: 5, b: 1, c: 0 } });
    expect(go(board({ a: 0, b: 5 }), 5).pos).toEqual({ a: 5, b: 0 });
    expect(go(board({ a: 3, b: 10 }), 3)).toMatchObject({ stops: [[6, 10], [3]], pos: { a: 10, b: 3 } });
    expect(go(board({ a: 3, b: 6 }), 3).pos).toEqual({ a: 10, b: 6 });
  });

  it('crimes lock you up; the same crime takes the cell, and the die alone is turned away', () => {
    expect(go(board({ a: 33, b: 0 }), 1).m).toMatchObject({ pos: { a: 30 }, locked: { a: 1 } });
    expect(go(board({ a: 56, b: 50 }, { locked: { b: 1 } }), 1).m).toMatchObject({ pos: { a: 50, b: 0 }, locked: { a: 2 } });
    expect(go(board({ a: 56, b: 50 }), 1).m).toMatchObject({ pos: { a: 50, b: 50 }, locked: { a: 2 } }); // a visitor stays
    expect(go(board({ a: 27, b: 30 }, { locked: { b: 1 } }), 3)).toMatchObject({ stops: [[30, 27]], pos: { a: 27, b: 30 } });
    expect(go(board({ a: 27, b: 30 }), 3).pos).toEqual({ a: 30, b: 27 });
  });

  it('67 exactly; too much goes to 60, a second time back to the start with a clean slate', () => {
    expect(go(board({ a: 62, b: 0 }), 5).pos.a).toBe(67);
    const m = board({ a: 65, b: 0 });
    expect(go(m, 3)).toMatchObject({ stops: [[60]], m: { over: ['a'] } });
    m.pos.a = 66;
    expect(go(m, 2)).toMatchObject({ stops: [[0]], pos: { a: 0 }, m: { over: [] } });
  });

  it('a prisoner misses the turns, then starts again and throws', () => {
    const r = room(def, 2);
    Object.assign(r.rs.mansion!, { pos: { s1: 10, s2: 50 }, locked: { s2: 2 } });
    for (const left of [1, 0]) {
      r.rs.mansion!.pos.s1 = 10; // a throw from 10 never reaches s2
      expect(r.rule('s1', { type: 'spin' })).toMatchObject({ ok: true });
      expect(r.rs.mansion).toMatchObject({ turn: 's1', locked: { s2: left } });
    }
    r.rs.mansion!.pos.s1 = 10;
    r.rule('s1', { type: 'spin' });
    expect(r.rs.mansion).toMatchObject({ turn: 's2', locked: {}, pos: { s2: 0 } });
    expect(r.rs.mansion!.last!.moves.at(-1)).toEqual({ seat: 's2', from: 50, legs: [{ to: 0, why: 'served' }] });
  });

  it('plays to the end by the clock alone, the same every time; only the turn player throws', () => {
    const play = () => {
      const r = room(def, 4, 7);
      expect(r.rule('s2', { type: 'spin' }).ok).toBe(false);
      expect(deadline(r.rs, 30)).toEqual({ key: 'mansion:1', seconds: 30 });
      for (let i = 0; r.rs.mansion!.step !== 'over'; i++) {
        if (i > 3000) throw new Error('no winner');
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
        const spots = Object.entries(r.rs.mansion!.pos).filter(([, p]) => p && p !== 30 && p !== 50).map(([, p]) => p);
        expect(new Set(spots).size).toBe(spots.length); // one player to a square
      }
      return r;
    };
    const [a, b] = [play(), play()];
    expect(a.rs.mansion!.pos[a.rs.winners[0]!]).toBe(67);
    expect(a.state.phase).toBe('ended');
    expect([b.events, b.rs, b.log]).toEqual([a.events, a.rs, a.log]);
  });

  it('a player leaving hands on the turn; the last one left wins', () => {
    const r = room(def, 3);
    r.rule('s1', { type: 'spin' });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.mansion).toMatchObject({ turn: 's3', order: ['s1', 's3'] });
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('every face of the die turns up about as often', () => {
    const r = room(def, 2, 3);
    const seen = Array(7).fill(0);
    for (const e of r.events) if (e.kind === 'shuffled') seen[dieOf(e.cards.map((c) => c.id))]++;
    for (let i = 0; i < 600 && r.rs.mansion!.step !== 'over'; i++) {
      Object.assign(r.rs.mansion!, { pos: { s1: 10, s2: 10 }, locked: {} });
      r.rule(r.rs.mansion!.turn!, { type: 'spin' });
      seen[r.rs.mansion!.last!.dice[0]!]++;
    }
    for (const n of seen.slice(1)) expect(n).toBeGreaterThan(60);
  });
});
