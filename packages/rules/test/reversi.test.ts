import { describe, expect, it } from 'vitest';
import { deadline, reversiCatch, reversiMoves, skipTurn } from '../src';
import { room } from './harness';

const def = (old = false) => ({
  schema: 1, id: 'reversi', name: 'Reversi', players: { min: 2, max: 2 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'reversi', old }, counters: [],
});
type Room = ReturnType<typeof room>;
const ok = (r: Room, seat: string, at: number) => expect(r.rule(seat, { type: 'disc', at })).toMatchObject({ ok: true });
/** A board from rows of B (s1), W (s2) and dots; missing rows are empty. */
const board = (...rows: string[]) => Array.from({ length: 64 }, (_, i) => ({ B: 's1', W: 's2' })[rows[Math.floor(i / 8)]?.[i % 8] ?? '.'] ?? null);
const set = (r: Room, turn: string, ...rows: string[]) => Object.assign(r.rs.reversi!, { cells: board(...rows), turn });

describe('reversi', () => {
  it('starts with the printed four, black first, on the four classic squares', () => {
    const r = room(def(), 2);
    expect([27, 28, 35, 36].map((i) => r.rs.reversi!.cells[i])).toEqual(['s2', 's1', 's1', 's2']);
    expect(r.rs.reversi).toMatchObject({ step: 'play', turn: 's1', left: null });
    expect(reversiMoves(r.rs.reversi!, 's1')).toEqual([19, 26, 37, 44]);
  });

  it('catches whole lines in all directions, outward, and only ones closed by its own disc', () => {
    expect(reversiCatch(board('.WWWB'), 's1', 0)).toEqual([1, 2, 3]);
    expect(reversiCatch(board('.WWW'), 's1', 0)).toEqual([]);
    expect(reversiCatch(board('.WW.B'), 's1', 0)).toEqual([]);
    expect(reversiCatch(board('.WWWWWWW', 'B'), 's1', 0)).toEqual([]); // never round the edge
    expect(reversiCatch(board('B.B.B', '.WWW.', 'BW.WB', '.WWW.', 'B.B.B'), 's1', 18).sort((a, b) => a - b)).toEqual([9, 10, 11, 17, 19, 25, 26, 27]);
    expect(reversiCatch(board('BW'), 's1', 0)).toEqual([]);
  });

  it('turns the caught discs, and refuses a square that is taken, catches nothing, or out of turn', () => {
    const r = room(def(), 2);
    expect(r.rule('s1', { type: 'disc', at: 27 })).toMatchObject({ ok: false, reason: 'that square is taken' });
    expect(r.rule('s1', { type: 'disc', at: 0 })).toMatchObject({ ok: false, reason: 'that square catches nothing' });
    expect(r.rule('s2', { type: 'disc', at: 20 }).ok).toBe(false);
    ok(r, 's1', 19);
    expect(r.rs.reversi).toMatchObject({ turn: 's2', last: { n: 1, seat: 's1', at: 19, turned: [27] } });
    expect(r.rs.reversi!.cells[27]).toBe('s1');
  });

  it('passes for a player who can catch nothing, and says so', () => {
    const r = room(def(), 2);
    set(r, 's1', '.WWWWWWB', '........', '.WWWWWWB');
    ok(r, 's1', 0);
    expect(r.rs.reversi).toMatchObject({ passed: 's2', turn: 's1', step: 'play' });
    expect(r.state.turn).toBe('s1');
    ok(r, 's1', 16);
    expect(r.rs.reversi).toMatchObject({ step: 'over', turn: null });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('the same number of discs is a draw', () => {
    const r = room(def(), 2);
    set(r, 's1', '.WB....W', '.......W', '.......W'); // 3 black, 3 white after the move, and nobody can play
    ok(r, 's1', 0);
    expect(r.rs.reversi!.step).toBe('over');
    expect(r.rs.winners).toEqual(['s1', 's2']);
  });

  it('the old London way: fill the middle in turn, then play with 32 discs each', () => {
    const r = room(def(true), 2);
    expect(r.rule('s1', { type: 'disc', at: 0 })).toMatchObject({ ok: false, reason: 'start on one of the four middle squares' });
    ok(r, 's1', 27);
    ok(r, 's2', 35);
    ok(r, 's1', 28);
    expect(r.rs.reversi!.step).toBe('start');
    ok(r, 's2', 36);
    expect(r.rs.reversi).toMatchObject({ step: 'play', turn: 's1', left: { s1: 30, s2: 30 }, last: { turned: [] } });
    set(r, 's1', '.WB.....', '........', '.WB.....', '........', '.BW');
    r.rs.reversi!.left = { s1: 5, s2: 0 };
    ok(r, 's1', 0);
    expect(r.rs.reversi).toMatchObject({ passed: 's2', turn: 's1', left: { s1: 4, s2: 0 } });
  });

  it('plays whole games to the end on every kind of start, and the clock plays a legal random square', () => {
    const run = (seed: number, old: boolean) => {
      const r = room(def(old), 2, seed);
      expect(deadline(r.rs, 30)).toEqual({ key: 'reversi:1', seconds: 30 });
      for (let n = 0; r.rs.reversi!.step !== 'over'; n++) {
        if (n > 70) throw new Error('never ends');
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
        expect(r.rs.reversi!.last!.n).toBe(n + 1);
      }
      const count = (s: string) => r.rs.reversi!.cells.filter((c) => c === s).length;
      expect(r.rs.winners).toEqual(count('s1') === count('s2') ? ['s1', 's2'] : [count('s1') > count('s2') ? 's1' : 's2']);
      return r.rs.reversi!.cells;
    };
    for (let seed = 1; seed <= 30; seed++) run(seed, seed % 2 === 0);
    expect(run(5, false)).toEqual(run(5, false));
    expect(run(5, false)).not.toEqual(run(6, false));
  });

  it('a player who leaves loses', () => {
    const r = room(def(), 2);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
  });
});
