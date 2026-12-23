import { describe, expect, it } from 'vitest';
import type { BattleShip, RulesIntent } from '@cardtable/schema';
import { redactRulesView } from '@cardtable/schema';
import { WHO_FACES, WHO_TRAITS, deadline, fleetProblem, fourLine, skipTurn, viewOf } from '../src';
import { room } from './harness';

/** The packages/templates definitions (rules can't import templates). */
const def = (turn: object) => ({
  schema: 1, id: 'board', name: 'Board', players: { min: 2, max: 2 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn, counters: [],
});
type Room = ReturnType<typeof room>;
const ok = (r: Room, seat: string, ri: RulesIntent) => expect(r.rule(seat, ri)).toMatchObject({ ok: true });
const no = (r: Room, seat: string, ri: RulesIntent) => expect(r.rule(seat, ri).ok).toBe(false);
const late = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('four', () => {
  const start = (wins = 1) => room(def({ pattern: 'four', wins }), 2);
  const drops = (r: Room, cols: string) => {
    for (const c of cols) ok(r, r.rs.four!.turn!, { type: 'drop', col: Number(c) });
  };

  it('finds a line in all four directions, and none that wraps round the edge', () => {
    const on = (...at: number[]) => Array.from({ length: 42 }, (_, i) => (at.includes(i) ? 's1' : null));
    expect(fourLine(on(35, 36, 37, 38), 36)).toEqual([35, 36, 37, 38]);
    expect(fourLine(on(3, 10, 17, 24), 24)).toEqual([3, 10, 17, 24]);
    expect(fourLine(on(0, 8, 16, 24), 8)).toEqual([0, 8, 16, 24]);
    expect(fourLine(on(6, 12, 18, 24), 6)).toEqual([6, 12, 18, 24]);
    expect(fourLine(on(4, 5, 6, 7), 6)).toBeNull();
    expect(fourLine(on(35, 36, 37), 36)).toBeNull();
  });

  it('drops to the lowest free square, refuses a full column and the wrong player, and wins', () => {
    const r = start();
    no(r, 's2', { type: 'drop', col: 0 });
    drops(r, '000000');
    expect([35, 28, 21].map((i) => r.rs.four!.cells[i])).toEqual(['s1', 's2', 's1']);
    no(r, 's1', { type: 'drop', col: 0 });
    drops(r, '1213141');
    expect(r.rs.four).toMatchObject({ step: 'over', line: [15, 22, 29, 36] });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('plays to the target, the other player starting each round; a full board scores nobody', () => {
    const r = start(2);
    drops(r, '0101010');
    expect(r.rs.four).toMatchObject({ step: 'reveal', wins: { s1: 1, s2: 0 }, turn: null });
    ok(r, 's2', { type: 'done' });
    expect(r.rs.four).toMatchObject({ step: 'play', turn: 's2', last: null });
    r.rs.four!.cells = Array.from({ length: 42 }, (_, i) => (i === 6 ? null : (Math.floor((i % 7) / 2) + Math.floor(i / 7)) % 2 ? 's1' : 's2'));
    drops(r, '6');
    expect(r.rs.four).toMatchObject({ step: 'reveal', line: null, wins: { s1: 1, s2: 0 } });
  });

  it('a timeout passes the turn; a player leaving gives the other the game', () => {
    const r = start();
    expect(deadline(r.rs, 30)).toEqual({ key: 'four:1', seconds: 30 });
    late(r);
    expect(r.rs.four!.turn).toBe('s2');
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
  });
});

describe('battle', () => {
  const FLEET: BattleShip[] = [0, 20, 40, 60, 80].map((at) => ({ at, down: false }));
  const start = (salvo = false) => {
    const r = room(def({ pattern: 'battle', salvo }), 2);
    ok(r, 's1', { type: 'fleet', ships: FLEET });
    ok(r, 's2', { type: 'fleet', ships: FLEET });
    return r;
  };

  it('refuses ships off the board, on top of each other or touching', () => {
    expect(fleetProblem(FLEET)).toBeNull();
    expect(fleetProblem([{ at: 6, down: false }, ...FLEET.slice(1)])).toMatch(/off the board/);
    expect(fleetProblem([{ at: 60, down: true }, ...FLEET.slice(1)])).toMatch(/off the board/);
    expect(fleetProblem([{ at: 0, down: true }, ...FLEET.slice(1)])).toMatch(/overlap/);
    expect(fleetProblem([{ at: 10, down: false }, ...FLEET.slice(1)])).toMatch(/touch/);
    expect(fleetProblem([...FLEET.slice(0, 4), { at: 73, down: false }])).toMatch(/touch/); // corner to corner
    expect(fleetProblem([...FLEET.slice(0, 4), { at: 74, down: false }])).toBeNull();
  });

  it('keeps each fleet to its owner until the end', () => {
    const seen = redactRulesView(viewOf(start().rs), 's1');
    expect(Object.keys(seen.fleets!)).toEqual(['s1']);
    expect(JSON.stringify(seen.battle)).not.toContain('"at"');
    expect(seen.battle!.seas.s2).toEqual({ shots: [], sunk: [], afloat: 5 });
  });

  it('a hit fires again, a miss passes the turn; the last ship ends it', () => {
    const r = start();
    ok(r, 's1', { type: 'fire', cells: [80] });
    no(r, 's2', { type: 'fire', cells: [99] });
    no(r, 's1', { type: 'fire', cells: [80] });
    no(r, 's1', { type: 'fire', cells: [81, 82] });
    ok(r, 's1', { type: 'fire', cells: [99] });
    expect(r.rs.battle!.turn).toBe('s2');
    ok(r, 's2', { type: 'fire', cells: [99] });
    for (const c of [81, 0, 1, 2, 3, 4, 20, 21, 22, 23, 40, 41, 42, 60, 61, 62]) ok(r, 's1', { type: 'fire', cells: [c] });
    expect(r.rs.winners).toEqual(['s1']);
    expect(viewOf(r.rs).battle!.seas.s1!.fleet).toEqual(FLEET);
  });

  it('sinking a ship shows it and clears the squares round it, and only those', () => {
    const r = start();
    ok(r, 's1', { type: 'fire', cells: [80] });
    ok(r, 's1', { type: 'fire', cells: [81] });
    expect(r.rs.battle!.last).toEqual({ seat: 's1', cells: [81], hits: 1, sunk: [4] });
    const { shots, sunk, afloat } = viewOf(r.rs).battle!.seas.s2!;
    expect({ sunk, afloat }).toEqual({ sunk: [{ at: 80, down: false, ship: 4 }], afloat: 4 });
    expect(shots.filter((s) => s.hit).map((s) => s.cell)).toEqual([80, 81]);
    expect(shots.filter((s) => !s.hit).map((s) => s.cell).sort((a, b) => a - b)).toEqual([70, 71, 72, 82, 90, 91, 92]);
    no(r, 's1', { type: 'fire', cells: [82] });
  });

  it('salvo: a shot per ship afloat, and the turn passes even after a hit', () => {
    const r = start(true);
    expect(viewOf(r.rs).battle!.shots).toBe(5);
    ok(r, 's1', { type: 'fire', cells: [80, 81, 97, 98, 99] });
    no(r, 's2', { type: 'fire', cells: [0, 1, 2, 3, 4] });
    ok(r, 's2', { type: 'fire', cells: [0, 1, 2, 3] });
  });

  it('no clock on placing; a late turn passes; leaving loses', () => {
    expect(deadline(room(def({ pattern: 'battle', salvo: false }), 2).rs, 30).seconds).toBeNull();
    const p = start();
    late(p);
    expect(p.rs.battle!.turn).toBe('s2');
    p.act('s1', { type: 'remove', seat: 's2' });
    expect(p.rs.winners).toEqual(['s1']);
  });
});

describe('who', () => {
  const start = (wins = 1, seed = 1) => room(def({ pattern: 'who', wins }), 2, seed);

  it('has 24 different faces and questions that all split them', () => {
    expect(WHO_FACES).toHaveLength(24);
    const looks = WHO_FACES.map((f) => WHO_TRAITS.map((t) => Number(t.is(f))).join(''));
    expect(new Set(looks).size).toBe(24); // no two answer every question alike
    for (const t of WHO_TRAITS) expect(WHO_FACES.filter(t.is).length, t.ask).toBeGreaterThanOrEqual(3);
  });

  it('gives two different faces, each only to its owner, and replays the same', () => {
    for (let seed = 1; seed < 20; seed++) {
      const { faces } = start(1, seed).rs.who!;
      expect(faces.s1).not.toBe(faces.s2);
      expect(start(1, seed).rs.who!.faces).toEqual(faces);
    }
    const seen = redactRulesView(viewOf(start().rs), 's2');
    expect(Object.keys(seen.boards!)).toEqual(['s2']);
    expect(JSON.stringify(seen.who)).not.toContain('faces');
  });

  it('puts a listed question to the other player, and turns no faces down by itself', () => {
    const r = start();
    ok(r, 's1', { type: 'who', act: 'trait', n: 0 });
    expect(r.rs.who).toMatchObject({ step: 'answer', turn: 's1', ask: { seat: 's1', trait: 0, text: null }, log: [] });
    no(r, 's1', { type: 'who', act: 'yes' });
    no(r, 's1', { type: 'who', act: 'trait', n: 1 });
    ok(r, 's2', { type: 'who', act: 'yes' });
    expect(r.rs.who).toMatchObject({ step: 'ask', turn: 's2', ask: null, log: [{ seat: 's1', trait: 0, text: null, yes: true }], down: { s1: [], s2: [] } });
  });

  it('puts your own question to the other player; faces can be turned at any time', () => {
    const r = start();
    ok(r, 's1', { type: 'who', act: 'ask', text: 'Do they look tired?' });
    no(r, 's1', { type: 'who', act: 'yes' });
    ok(r, 's1', { type: 'who', act: 'flip', n: 3 });
    ok(r, 's2', { type: 'who', act: 'no' });
    expect(r.rs.who).toMatchObject({ turn: 's2', step: 'ask', log: [{ seat: 's1', trait: null, text: 'Do they look tired?', yes: false }], down: { s1: [3] } });
    ok(r, 's1', { type: 'who', act: 'flip', n: 3 });
    expect(viewOf(r.rs).who!.left).toEqual({ s1: 24, s2: 24 });
  });

  it('a right name wins the round, a wrong one gives it away; new faces each round', () => {
    const r = start(2);
    ok(r, 's1', { type: 'who', act: 'guess', n: r.rs.who!.faces.s2! });
    expect(r.rs.who).toMatchObject({ step: 'reveal', wins: { s1: 1, s2: 0 } });
    ok(r, 's1', { type: 'done' });
    expect(r.rs.who).toMatchObject({ step: 'ask', turn: 's2', log: [], down: { s1: [], s2: [] } });
    ok(r, 's2', { type: 'who', act: 'guess', n: r.rs.who!.faces.s2! });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('a late question is a missed turn; a late answer goes back to the asker', () => {
    const r = start();
    late(r);
    expect(r.rs.who!.turn).toBe('s2');
    ok(r, 's2', { type: 'who', act: 'ask' });
    late(r);
    expect(r.rs.who).toMatchObject({ turn: 's2', step: 'ask', ask: null });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
  });
});
