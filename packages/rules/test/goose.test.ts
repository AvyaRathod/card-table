import { describe, expect, it } from 'vitest';
import { GEESE, deadline, goosePath, skipTurn, twoDice } from '../src';
import { room } from './harness';

const def = {
  schema: 1, id: 'goose', name: 'Goose', players: { min: 2, max: 6 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'goose' }, counters: [],
};
type Room = ReturnType<typeof room>;
const throwNow = (r: Room) => expect(r.rule(r.rs.goose!.turn!, { type: 'spin' })).toMatchObject({ ok: true });
const stops = (from: number, a: number, b: number) => goosePath(from, a, b).map((l) => l.to);
/** Throw with everyone put on set squares until `ok`, from fresh rooms (dice are random, so look for the throw we need). */
const until = (n: number, set: (r: Room) => void, ok: (r: Room) => boolean) => {
  for (let seed = 1; seed < 400; seed++) {
    const r = room(def, n, seed);
    set(r);
    throwNow(r);
    if (ok(r)) return r;
  }
  throw new Error('never happened');
};

describe('goose path', () => {
  it('follows the printed rules', () => {
    expect(stops(0, 1, 2)).toEqual([3]);
    expect(stops(0, 6, 3)).toEqual([26]);
    expect(stops(0, 3, 6)).toEqual([26]);
    expect(stops(0, 4, 5)).toEqual([53]);
    expect(stops(0, 5, 4)).toEqual([53]);
    expect(stops(1, 5, 4)).toEqual([10]);
    expect(stops(0, 3, 2)).toEqual([5, 10]);
    expect(stops(4, 2, 3)).toEqual([9, 14, 19]);
    expect(stops(0, 3, 3)).toEqual([6, 12]);
    expect(stops(40, 1, 1)).toEqual([42, 30]);
    expect(stops(55, 1, 2)).toEqual([58, 1]);
    expect(stops(60, 1, 2)).toEqual([63]);
    expect(stops(60, 2, 2)).toEqual([63, 62]);
    expect(stops(62, 3, 2)).toEqual([63, 59, 54, 49]);
  });

  it('always ends, on the board, never on a goose or a square that sends you on', () => {
    for (let from = 0; from < 63; from++)
      if (![...GEESE, 6, 42, 58].includes(from)) // nobody ever stays on these
        for (let a = 1; a <= 6; a++)
          for (let b = 1; b <= 6; b++) {
            const all = stops(from, a, b);
            expect(all.every((x) => x >= 1 && x <= 63), `${from} ${a} ${b}`).toBe(true);
            expect([...GEESE, 6, 42, 58]).not.toContain(all.at(-1));
          }
  });
});

describe('goose', () => {
  it('dice are fair, and the same seed gives the same game', () => {
    const count = Array.from({ length: 6 }, () => [0, 0]);
    const run = () => {
      const r = room(def, 2, 7);
      const all: number[][] = [];
      for (let i = 0; i < 40 && r.rs.goose!.turn; i++) (throwNow(r), all.push(r.rs.goose!.last!.dice));
      return all;
    };
    expect(run()).toEqual(run());
    for (let seed = 1; seed <= 1200; seed++) {
      const r = room(def, 2, seed);
      throwNow(r);
      r.rs.goose!.last!.dice.forEach((d, i) => count[d - 1]![i]!++);
    }
    for (const c of count.flat()) expect(c).toBeGreaterThan(140);
    expect(twoDice(Array.from({ length: 12 }, (_, i) => String.fromCharCode(97 + i)))).toEqual([6, 6]);
  });

  it('only the turn player throws, and the turn moves on', () => {
    const r = room(def, 3);
    expect(r.rule('s2', { type: 'spin' }).ok).toBe(false);
    throwNow(r);
    expect(r.rs.goose).toMatchObject({ turn: 's2', turns: 2, last: { n: 1 } });
    expect(r.state.turn).toBe('s2');
    expect(r.rs.goose!.pos.s1).toBe(r.rs.goose!.last!.moves[0]!.legs.at(-1)!.to);
  });

  it('the inn: misses one turn', () => {
    const r = until(2, (x) => (x.rs.goose!.pos = { s1: 17, s2: 0 }), (x) => x.rs.goose!.pos.s1 === 19);
    expect(r.rs.goose).toMatchObject({ resting: ['s1'], turn: 's2' });
    r.rs.goose!.pos.s2 = 1;
    throwNow(r);
    expect(r.rs.goose).toMatchObject({ resting: [], turn: 's2' });
  });

  it('the well: waits, skipped, until someone else lands there and takes the place', () => {
    const r = until(3, (x) => (x.rs.goose!.pos = { s1: 24, s2: 0, s3: 0 }), (x) => x.rs.goose!.pos.s1 === 31);
    expect(r.rs.goose).toMatchObject({ stuck: ['s1'], turn: 's2' });
    const f = until(3, (x) => Object.assign(x.rs.goose!, { pos: { s1: 24, s2: 31, s3: 0 }, stuck: ['s2'] }), (x) => x.rs.goose!.pos.s1 === 31);
    expect(f.rs.goose).toMatchObject({ stuck: ['s1'], turn: 's2', last: { freed: 's2' } });
  });

  it('nobody can move: everyone is let out', () => {
    const r = until(2, (x) => Object.assign(x.rs.goose!, { pos: { s1: 24, s2: 52 }, stuck: ['s2'] }), (x) => x.rs.goose!.pos.s1 === 31);
    expect(r.rs.goose).toMatchObject({ stuck: [], turn: 's2', last: { opened: true } });
  });

  it('the last player free keeps throwing', () => {
    const r = until(2, (x) => Object.assign(x.rs.goose!, { pos: { s1: 1, s2: 52 }, stuck: ['s2'] }), () => true);
    expect(r.rs.goose!.turn).toBe('s1');
    throwNow(r);
    expect(r.rs.goose!.last!.n).toBe(2);
  });

  it('63 wins', () => {
    const r = until(2, (x) => (x.rs.goose!.pos.s1 = 56), (x) => x.rs.goose!.pos.s1 === 63);
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('a timeout throws for the player', () => {
    const r = room(def, 2);
    expect(deadline(r.rs, 30)).toEqual({ key: 'goose:1', seconds: 30 });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.goose).toMatchObject({ turn: 's2', last: { n: 1 } });
  });

  it('a player who leaves: their turn passes, the only free one leaving lets the rest out, the last one wins', () => {
    const r = room(def, 3);
    throwNow(r);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.goose).toMatchObject({ turn: 's3', order: ['s1', 's3'], scarves: ['s1', 's2', 's3'] });
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(r.rs.winners).toEqual(['s1']);
    const t = room(def, 3);
    throwNow(t);
    Object.assign(t.rs.goose!, { stuck: ['s1', 's3'] });
    t.act('s1', { type: 'remove', seat: 's2' });
    expect(t.rs.goose).toMatchObject({ stuck: [], turn: 's3' });
  });
});
