import type { RulesIntent } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { deadline, latAll, latMoves, latStep, skipTurn } from '../src';
import { room } from './harness';

const def = (simple = false) => ({
  schema: 1, id: 'latrunculi', name: 'Latrunculi', players: { min: 2, max: 2 }, deck: { base: 'standard52', copies: 2, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'latrunculi', simple }, counters: [],
});
type Room = ReturnType<typeof room>;
type Act = Extract<RulesIntent, { type: 'latrunculi' }>;
const send = (r: Room, seat: string, act: Act['act'], at?: number, to?: number) => r.rule(seat, { type: 'latrunculi', act, ...(at !== undefined && { at }), ...(to !== undefined && { to }) });
const ok = (...a: Parameters<typeof send>) => expect(send(...a)).toMatchObject({ ok: true });
const no = (...a: Parameters<typeof send>) => expect(send(...a).ok).toBe(false);

/** 'a' = s1, 'b' = s2, capitals = prisoners; rows from the top, short ones filled with empty squares. */
const board = (...rows: string[]) => {
  const all = Array.from({ length: 64 }, (_, i) => rows[Math.floor(i / 8)]?.[i % 8] ?? '.');
  return { cells: all.map((c) => (/a/i.test(c) ? 's1' : /b/i.test(c) ? 's2' : null)), captives: all.flatMap((c, i) => (/[AB]/.test(c) ? [i] : [])) };
};
/** A game past the placing, with s1 to move on this board. */
const at = (b: ReturnType<typeof board>, simple = false) => {
  const r = room(def(simple), 2);
  Object.assign(r.rs.latrunculi!, b, { step: 'play', hand: { s1: 0, s2: 0 } });
  return r;
};
const lat = (r: Room) => r.rs.latrunculi!;

describe('latrunculi moves', () => {
  it('one square any way, or over one free friend', () => {
    expect(latMoves(board('.a', 'aaa', '.b'), 9, false).sort((x, y) => x - y)).toEqual([11]);
    expect(latMoves(board('.a', 'aaa', '.b'), 9, true)).toEqual([]);
    expect(latMoves(board('...', '.aA.', ''), 9, false).sort((x, y) => x - y)).toEqual([1, 8, 17]);
    expect(latMoves(board('A'), 0, false)).toEqual([]);
    expect(latMoves(board('......aa'), 6, false)).toEqual([14, 5]);
  });

  it('traps in a row, a column and a corner, several at once, only through the soldier that moved', () => {
    expect(latStep(board('.ab', '...a'), 11, 3, false).trapped).toEqual([2]);
    expect(latStep(board('a', 'b', '.a'), 17, 16, false).trapped).toEqual([8]);
    expect(latStep(board('b.a', 'a'), 2, 1, false).trapped).toEqual([0]);
    expect(latStep(board('.ab.ba', '...a'), 11, 3, false).trapped.sort()).toEqual([2, 4]);
    // b steps between two a's: safe. An unrelated move traps nobody already standing in line.
    expect(latStep(board('a.a', '.b'), 9, 1, false).trapped).toEqual([]);
    expect(latStep(board('aba', '....a'), 12, 13, false)).toMatchObject({ trapped: [], captives: [] });
  });

  it('a prisoner does not guard; a guard who walks away or is trapped frees his prisoner', () => {
    expect(latStep(board('.Ab', '...a'), 11, 3, false).trapped).toEqual([]);
    expect(latStep(board('aBa'), 0, 8, false)).toMatchObject({ freed: [1], captives: [] });
    // The third picture: red goes under the light guard, below another red.
    const saved = latStep(board('..b', 'aBa', '...b'), 19, 18, false);
    expect(saved).toMatchObject({ trapped: [10], freed: [9], captives: [10] });
  });
});

describe('latrunculi', () => {
  it('places in turn, on empty squares, trapping nobody, then the first player marches', () => {
    const r = room(def(), 2);
    no(r, 's2', 'place', 0);
    no(r, 's1', 'move', 0, 1);
    for (let i = 0; i < 40; i++) ok(r, i % 2 ? 's2' : 's1', 'place', i);
    no(r, 's1', 'place', 0);
    expect(lat(r)).toMatchObject({ step: 'play', turn: 's1', captives: [], hand: { s1: 0, s2: 0 } });
    expect(r.state.turn).toBe('s1');
  });

  it('places the rest for one player on their turns, or for both at once; the same seed places the same', () => {
    const both = (seed: number) => {
      const r = room(def(), 2, seed);
      ok(r, 's2', 'fill');
      expect(lat(r).cells.some(Boolean)).toBe(false);
      ok(r, 's1', 'place', 0);
      expect(lat(r)).toMatchObject({ turn: 's1', hand: { s1: 19, s2: 19 } });
      ok(r, 's1', 'fill');
      expect(lat(r)).toMatchObject({ step: 'play', turn: 's1', hand: { s1: 0, s2: 0 } });
      expect(lat(r).cells.filter((s) => s === 's1')).toHaveLength(20);
      return lat(r).cells;
    };
    expect(both(1)).toEqual(both(1));
    expect(both(1)).not.toEqual(both(2));
    const first = Array<number>(64).fill(0);
    for (let seed = 1; seed <= 1280; seed++) {
      const r = room(def(), 2, seed);
      ok(r, 's1', 'fill');
      first[lat(r).cells.indexOf('s1')]!++;
    }
    expect(Math.min(...first)).toBeGreaterThan(4); // 20 each on average
  });

  it('a prisoner is taken away at the start of the next turn, unless saved', () => {
    const r = at(board('.ab', '...a', '', '', '', '', 'bb', 'aa'));
    ok(r, 's1', 'move', 11, 3);
    expect(lat(r)).toMatchObject({ captives: [2], turn: 's2', taken: { s1: 0 } });
    no(r, 's2', 'move', 2, 10);
    ok(r, 's2', 'move', 49, 50);
    expect(lat(r)).toMatchObject({ captives: [], turn: 's1', step: 'play', taken: { s1: 1 }, last: { gone: [{ at: 2, seat: 's2' }] } });
    expect(lat(r).cells[2]).toBeNull();
  });

  it('several prisoners: pick one to take away, then move', () => {
    const r = at(board('.ab.ba', '...a', '', '', '', '', 'bb', 'aa'));
    ok(r, 's1', 'move', 11, 3);
    ok(r, 's2', 'move', 49, 50);
    expect(lat(r).step).toBe('take');
    no(r, 's1', 'move', 1, 0);
    no(r, 's1', 'take', 48);
    ok(r, 's1', 'take', 4);
    expect(lat(r)).toMatchObject({ step: 'play', turn: 's1', captives: [2], taken: { s1: 1 } });
    ok(r, 's1', 'move', 57, 58);
    ok(r, 's2', 'move', 50, 49);
    expect(lat(r)).toMatchObject({ captives: [], taken: { s1: 2 } });
  });

  it('one soldier left loses, prisoners count until they are taken away', () => {
    const r = at(board('.ab', '...a', '', '', 'b'));
    ok(r, 's1', 'move', 11, 3);
    expect(lat(r).step).toBe('play');
    ok(r, 's2', 'move', 32, 33);
    expect(lat(r)).toMatchObject({ step: 'over', why: 'last' });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('the simple game: the trapped leave at once', () => {
    const r = at(board('.ab.ba', '...a', '', '', 'bb'), true);
    ok(r, 's1', 'move', 11, 3);
    expect(lat(r)).toMatchObject({ captives: [], taken: { s1: 2 }, turn: 's2' });
    expect([2, 4].map((i) => lat(r).cells[i])).toEqual([null, null]);
  });

  it('not there and back a third time', () => {
    const r = at(board('a', '', 'a', '', 'b', '', 'bb'));
    for (const [a, b] of [[0, 1], [1, 0], [0, 1], [1, 0]] as const) {
      ok(r, 's1', 'move', a, b);
      const [from, to] = latAll(lat(r), 's2')[0]!;
      ok(r, 's2', 'move', from, to);
    }
    no(r, 's1', 'move', 0, 1);
    ok(r, 's1', 'move', 0, 8);
  });

  it('stuck, or 100 moves without a capture: whoever took more wins, the same shares it', () => {
    const corner = () => at(board('b.a', 'ba', 'a', '.....a'));
    const r = corner();
    ok(r, 's1', 'move', 2, 1);
    expect(lat(r)).toMatchObject({ step: 'over', why: 'stuck' });
    expect(r.rs.winners).toEqual(['s1', 's2']);
    const q = at(board('aa', '', '', '', 'bb'));
    Object.assign(lat(q), { quiet: 99, taken: { s1: 3, s2: 4 } });
    ok(q, 's1', 'move', 0, 8);
    expect(lat(q).why).toBe('quiet');
    expect(q.rs.winners).toEqual(['s2']);
  });

  it('a timeout plays something legal; a player leaving gives the other the game', () => {
    const r = room(def(), 2);
    const late = () => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
    expect(deadline(r.rs, 30)).toEqual({ key: 'latrunculi:1', seconds: 30 });
    late();
    expect(lat(r)).toMatchObject({ turn: 's2', hand: { s1: 19, s2: 20 } });
    for (let i = 0; i < 39; i++) late();
    expect(lat(r).step).toBe('play');
    late();
    expect(lat(r)).toMatchObject({ turn: 's2', last: { kind: 'move', seat: 's1' } });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('random games always end, with every soldier accounted for', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = room(def(seed % 3 === 0), 2, seed);
      for (let i = 0; i < 20000 && lat(r).step !== 'over'; i++) {
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
      }
      const l = lat(r);
      expect(l.step).toBe('over');
      expect(l.cells.filter(Boolean).length + l.taken.s1! + l.taken.s2!).toBe(40);
    }
  });
});
