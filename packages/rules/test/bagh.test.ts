import { describe, expect, it } from 'vitest';
import { baghMoves, baghTrapped, deadline, skipTurn, viewOf } from '../src';
import { room } from './harness';

const def = (games: number) => ({
  schema: 1, id: 'bagh', name: 'Bagh Chal', players: { min: 2, max: 2 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'bagh', games }, counters: [],
});
type Room = ReturnType<typeof room>;
/** A board drawn as five rows, `.` empty. */
const board = (rows: string) => [...rows.replace(/\s/g, '')].map((x) => (x === '.' ? null : (x as 'T' | 'G')));
const go = (r: Room, from: number | null, to: number) => r.rule(r.rs.bagh!.turn!, { type: 'bagh', from, to });
const ok = (r: Room, from: number | null, to: number) => expect(go(r, from, to)).toMatchObject({ ok: true });
/** s1 plays goats, s2 tigers (game 1), with this board. */
const set = (rows: string, turn: 's1' | 's2', more: object = {}, games = 1) => {
  const r = room(def(games), 2);
  if (turn === 's2') ok(r, null, 2);
  Object.assign(r.rs.bagh!, { cells: board(rows), left: 0, eaten: 0, seen: [], ...more });
  return r;
};
const reach = (rows: string, from: number) => baghMoves(board(rows), 'tigers', 0).filter((m) => m.from === from).map((m) => m.to).sort((a, b) => a - b);

describe('bagh moves', () => {
  it('follows the lines of the board: diagonals only where row + column is even', () => {
    const at = (n: number) => reach(Array.from({ length: 25 }, (_, i) => (i === n ? 'T' : '.')).join(''), n);
    expect(at(0)).toEqual([1, 5, 6]);
    expect(at(1)).toEqual([0, 2, 6]);
    expect(at(6)).toEqual([0, 1, 2, 5, 7, 10, 11, 12]);
    expect(at(7)).toEqual([2, 6, 8, 12]);
    expect(at(12)).toEqual([6, 7, 8, 11, 13, 16, 17, 18]);
  });

  it('jumps one goat onto the empty point behind; not two in a row, not a tiger, not round the edge', () => {
    expect(reach('TG... ..... ..... ..... .....', 0)).toEqual([2, 5, 6]);
    expect(reach('TGG.. ..... ..... ..... .....', 0)).toEqual([5, 6]);
    expect(reach('TT... G.... ..... ..... .....', 0)).toEqual([6, 10]);
    expect(reach('...GT G.... ..... ..... .....', 4)).toEqual([2, 8, 9]);
    expect(baghTrapped(board('TGG.. GG... G.G.. ..... ....T'))).toEqual([0]);
  });
});

describe('bagh', () => {
  it('goats start and come in one a turn; none moves before all 20 are in', () => {
    const r = room(def(1), 2);
    expect(r.rs.bagh).toMatchObject({ turn: 's1', tigers: 's2', left: 20 });
    expect(r.rule('s2', { type: 'bagh', from: 0, to: 1 }).ok).toBe(false);
    expect(go(r, null, 0).ok).toBe(false);
    ok(r, null, 2);
    expect(r.rs.bagh).toMatchObject({ left: 19, turn: 's2' });
    expect(go(r, 0, 2).ok).toBe(false);
    ok(r, 0, 1);
    expect(go(r, 2, 7)).toMatchObject({ ok: false, reason: 'no goat can move until all 20 are in' });
  });

  it('a jump eats; the fifth goat wins the game', () => {
    const r = set('T..GT GG... GGGG. GGGG. T...T', 's2', { eaten: 4 });
    ok(r, 4, 2);
    expect(r.rs.bagh).toMatchObject({ eaten: 5, step: 'over', last: { from: 4, to: 2, ate: 3 }, result: { winner: 'tigers', why: 'eaten' } });
    expect(r.rs.bagh!.cells[3]).toBeNull();
    expect(r.rs.winners).toEqual(['s2']);
    expect(r.state.phase).toBe('ended');
  });

  it('no tiger can move: the goats win', () => {
    const r = set('TG.GT GGGGG G.G.G GG.GG TGGGT', 's1');
    expect(baghTrapped(r.rs.bagh!.cells)).toEqual([20, 24]);
    ok(r, 7, 2);
    expect(r.rs.bagh).toMatchObject({ step: 'over', result: { winner: 'goats', why: 'trapped' } });
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('once all the goats are in, a position may not come back', () => {
    const r = set('T...T ..... ..... GGG.. T...T', 's1');
    ok(r, 17, 18);
    ok(r, 0, 1);
    ok(r, 18, 17);
    ok(r, 1, 0);
    expect(viewOf(r.rs).bagh!.banned).toContainEqual({ from: 17, to: 18 });
    expect(go(r, 17, 18)).toMatchObject({ ok: false, reason: 'that would bring back a position you have already seen' });
    ok(r, 16, 11);
    expect('seen' in viewOf(r.rs).bagh!).toBe(false);
  });

  it('goats that can’t move lose; tigers that could only repeat lose', () => {
    // Every goat is walled in by tigers and goats: only the tiger's own last point would free them.
    const g = set('GTTTT T.... ..... ..... .....', 's2');
    g.rs.bagh!.cells = board('GT.TT .T... T.... ..... .....');
    ok(g, 10, 5);
    expect(g.rs.bagh).toMatchObject({ result: { winner: 'tigers', why: 'stuck' }, step: 'over' });
    const t = set('TGG.. G.... G.... ..... .....', 's1');
    t.rs.bagh!.cells = board('TGG.. G.... G...G ..... .....');
    // The lone tiger could go to 6 only, and that position has been seen.
    t.rs.bagh!.seen = ['.GG..GT...G........G.....g'];
    ok(t, 14, 19);
    expect(t.rs.bagh).toMatchObject({ result: { winner: 'goats', why: 'stuck' } });
  });

  it('two games: sides swap, more goats eaten wins, the same is a draw', () => {
    const start = () => {
      const r = set('T..GT GG... GGGG. GGGG. T...T', 's2', { eaten: 4 }, 2);
      ok(r, 4, 2);
      expect(r.rs.bagh).toMatchObject({ step: 'reveal', turn: null, scores: { s2: 5 } });
      expect(r.state.phase).not.toBe('ended');
      ok2(r);
      expect(r.rs.bagh).toMatchObject({ step: 'play', game: 2, tigers: 's1', turn: 's2', left: 20, eaten: 0, last: null });
      ok(r, null, 2);
      return r;
    };
    const ok2 = (r: Room) => expect(r.rule('s1', { type: 'done' })).toMatchObject({ ok: true });
    const draw = start();
    Object.assign(draw.rs.bagh!, { cells: board('T..GT GG... GGGG. GGGG. T...T'), left: 0, eaten: 4 });
    ok(draw, 4, 2);
    expect(draw.rs).toMatchObject({ winners: [], phase: 'over' });
    const less = start();
    Object.assign(less.rs.bagh!, { cells: board('GT.TT .T... T.... ..... .....'), left: 0, eaten: 2 });
    ok(less, 10, 5);
    expect(less.rs.winners).toEqual(['s2']);
  });

  it('time runs out: a random legal move, the same for the same seed; leaving gives the other the match', () => {
    const run = () => {
      const r = room(def(2), 2, 5);
      expect(deadline(r.rs, 30)).toEqual({ key: 'bagh:1', seconds: 30 });
      for (let i = 0; i < 60 && r.rs.bagh!.step === 'play'; i++) {
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
      }
      return r;
    };
    expect(run().rs.bagh).toEqual(run().rs.bagh);
    expect(run().rs.bagh!.turns).toBeGreaterThan(20);
    const r = room(def(2), 2);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
  });
});
