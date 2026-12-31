import { describe, expect, it } from 'vitest';
import { redactRulesView } from '@cardtable/schema';
import { KRIEG_CELLS, KRIEG_MISSIONS, deadline, kriegDice, kriegGoals, kriegGround, kriegLate, kriegReach, kriegRoute, missionDone, skipTurn, viewOf } from '../src';
import { room } from './harness';

const def = {
  schema: 1, id: 'krieg', name: 'Kriegsspiel', players: { min: 2, max: 2 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'krieg' }, counters: [],
};
type Room = ReturnType<typeof room>;
const sq = (name: string) => (Number(name.slice(1)) - 1) * 7 + name.charCodeAt(0) - 65; // "B7": column B, row 7
const send = (r: Room, seat: string, orders: [number, string][] = [], final = true) => r.rule(seat, { type: 'orders', orders: orders.map(([unit, to]) => ({ unit, to: sq(to) })), send: final });
const both = (r: Room, a: [number, string][] = [], b: [number, string][] = []) => {
  expect(send(r, 's1', a)).toMatchObject({ ok: true });
  expect(send(r, 's2', b)).toMatchObject({ ok: true });
};
/** Only these units, on these squares. */
const place = (r: Room, s1: Record<number, string>, s2: Record<number, string>) => {
  const army = (units: Record<number, string>) => Array.from({ length: 9 }, (_, i) => (units[i] ? { at: sq(units[i]), strength: [3, 3, 3, 3, 2, 2, 2, 2, 1][i]!, to: sq(units[i]), next: null } : null));
  r.rs.krieg!.armies = { s1: army(s1), s2: army(s2) };
};
const where = (r: Room, seat: string, unit: number) => r.rs.krieg!.armies[seat]![unit]?.at;
/** The first seed for which the turn ends so. */
const until = (set: (r: Room) => void, play: (r: Room) => void, ok: (r: Room) => boolean) => {
  for (let seed = 1; seed < 200; seed++) {
    const r = room(def, 2, seed);
    set(r);
    play(r);
    if (ok(r)) return r;
  }
  throw new Error('never happened');
};

describe('the map', () => {
  it('is the same from both sides', () => {
    for (let c = 0; c < KRIEG_CELLS; c++) expect(kriegGround(KRIEG_CELLS - 1 - c)).toBe(kriegGround(c));
  });
  it('moves: by arm, one more on the road, no river, no guns in a wood; a wood and the ford end the move', () => {
    const can = (kind: 'infantry' | 'cavalry' | 'guns', from: string, to: string) => kriegReach(kind, sq(from)).has(sq(to));
    expect(can('infantry', 'D11', 'D10')).toBe(true);
    expect(can('infantry', 'B11', 'B9')).toBe(true);
    expect(can('infantry', 'A11', 'A9')).toBe(false);
    expect(can('cavalry', 'B11', 'B8')).toBe(true);
    expect(can('cavalry', 'B11', 'B7')).toBe(false);
    expect(can('guns', 'C11', 'D10')).toBe(false);
    expect(can('guns', 'D11', 'D10')).toBe(false);
    expect(can('cavalry', 'D11', 'D9')).toBe(false); // through the wood
    expect(can('cavalry', 'D7', 'D6')).toBe(true);
    expect(can('cavalry', 'D7', 'D5')).toBe(false); // stops in the ford
    expect(kriegRoute('infantry', sq('A11'), sq('A7'))).toBeNull(); // river
    expect(kriegRoute('infantry', sq('B11'), sq('B1'))).toMatchObject({ turns: 5 });
  });
  it('every mission square can be reached by infantry from home', () => {
    for (const red of [false, true]) for (const m of KRIEG_MISSIONS.keys()) for (const c of kriegGoals(m, red)) expect(kriegRoute('infantry', sq(red ? 'D1' : 'D11'), c)!.turns, `${m} ${c}`).toBeLessThan(12);
  });
});

describe('krieg', () => {
  it('no secret of one side is in the other’s view, nor in the public part or the log, before the end', () => {
    const r = room(def, 2, 3);
    for (let i = 0; i < 12; i++) {
      const raw = viewOf(r.rs);
      const view = redactRulesView(raw, 's1');
      expect(Object.keys(view.kriegMine!)).toEqual(['s1']);
      expect(redactRulesView(raw, 's9').kriegMine).toEqual({});
      expect(view.krieg).toEqual({ step: 'orders', order: ['s1', 's2'], turn: i + 1, sent: [], result: null });
      expect(send(r, 's2', r.rs.krieg!.armies.s2![0] ? [[0, 'B1']] : [], false)).toMatchObject({ ok: true });
      expect(redactRulesView(viewOf(r.rs), 's1')).toEqual(view); // a draft changes nothing for the other side
      const alive = (seat: string, orders: [number, string][]) => orders.filter(([u]) => r.rs.krieg!.armies[seat]![u]);
      both(r, alive('s1', [[4, 'F6'], [0, 'B6']]), alive('s2', [[4, 'B6'], [1, 'F6']]));
    }
    expect(r.log.every((l) => /^(winner: |game over$)/.test(l))).toBe(true);
    expect(viewOf(r.rs).krieg!.result!.frames).toHaveLength(13);
    expect(r.state.phase).toBe('ended');
  });

  it('refuses bad orders and a second sending', () => {
    const r = room(def, 2);
    expect(send(r, 's1', [[0, 'A7']]).ok).toBe(false); // river
    expect(send(r, 's1', [[0, 'A9'], [0, 'A10']]).ok).toBe(false);
    expect(send(r, 's1').ok).toBe(true);
    expect(send(r, 's1').ok).toBe(false);
  });

  it('a unit keeps its order, and far from the General it hears a turn late', () => {
    const r = room(def, 2);
    place(r, { 0: 'B11', 1: 'B7', 8: 'D11' }, { 0: 'G1', 8: 'D1' });
    expect(kriegLate(r.rs.krieg!.armies.s1!, 1, false)).toBe(true);
    both(r, [[0, 'B7'], [1, 'B5']]);
    expect([where(r, 's1', 0), where(r, 's1', 1)]).toEqual([sq('B9'), sq('B7')]);
    expect(r.rs.krieg!.news.s1).toContainEqual({ what: 'late', unit: 1 });
    both(r);
    expect([where(r, 's1', 0), where(r, 's1', 1)]).toEqual([sq('B7'), sq('B5')]);
  });

  it('sees 2 squares in the open, 3 from a hill, 1 into a wood or village; at the edge only that someone is there', () => {
    const foes = (mine: string, theirs: string) => {
      const r = room(def, 2);
      place(r, { 4: mine }, { 4: theirs });
      both(r);
      return r.rs.krieg!.foes.s1!.map((f) => f.kind);
    };
    expect(foes('A10', 'A9').length).toBe(1);
    expect(foes('E10', 'E11')).toEqual(['cavalry']);
    expect(foes('E10', 'G10')).toEqual([null]);
    expect(foes('E10', 'E7')).toEqual([]);
    expect(foes('D8', 'G8')).toEqual([]); // G8 is a wood
    expect(foes('E8', 'E11')).toEqual([null]);
    expect(foes('E8', 'E10')).toEqual(['cavalry']);
    expect(foes('E10', 'D9')).toEqual([]); // a village, 2 away
  });

  it('guns fire if they stood still; infantry only next door; a hit costs 1', () => {
    const r = until((x) => place(x, { 6: 'E8' }, { 0: 'E10' }), (x) => both(x), (x) => x.rs.krieg!.armies.s2![0]!.strength === 2);
    expect(r.rs.krieg!.news.s1).toContainEqual({ what: 'hit', unit: 6, at: sq('E10'), kind: 'infantry' });
    expect(r.rs.krieg!.news.s2).toContainEqual({ what: 'struck', unit: 0, n: 1 });
    const m = room(def, 2);
    place(m, { 6: 'E9' }, { 0: 'E11' });
    both(m, [[6, 'F9']]);
    expect(m.rs.krieg!.news.s1).toEqual([]);
  });

  it('a charge: the lower total loses 2 and falls back, a tie costs both 1 and they fight on', () => {
    const set = (x: Room) => place(x, { 0: 'F10', 1: 'F10' }, { 0: 'E10' });
    const go = (x: Room) => both(x, [[0, 'E10'], [1, 'E10']]);
    const won = until(set, go, (x) => x.rs.krieg!.news.s1!.some((n) => n.what === 'won') && x.rs.krieg!.armies.s2![0]?.strength === 1);
    expect(where(won, 's1', 0)).toBe(sq('E10'));
    expect(where(won, 's2', 0)).not.toBe(sq('E10'));
    const tie = until(set, go, (x) => x.rs.krieg!.news.s1!.some((n) => n.what === 'tie'));
    expect(where(tie, 's2', 0)).toBe(sq('E10'));
  });

  it('an enemy who reaches the General makes every order late next turn, and he falls back', () => {
    const r = room(def, 2);
    place(r, { 0: 'B11', 8: 'E10' }, { 4: 'E11', 8: 'D1' });
    both(r, [], [[4, 'E10']]);
    // Cavalry far from its own General hears a turn late, so it arrives on the second turn.
    both(r);
    expect(r.rs.krieg!.reached).toEqual(['s1']);
    expect(where(r, 's1', 8)).not.toBe(sq('E10'));
    both(r, [[0, 'B9']]);
    expect(where(r, 's1', 0)).toBe(sq('B11'));
  });

  it('missions: holding needs troops and no enemy; both can win, or neither', () => {
    const r = room(def, 2);
    place(r, { 0: 'B7', 1: 'D6', 8: 'F5' }, { 0: 'F5' });
    r.rs.krieg!.missions = { s1: 0, s2: 0 };
    expect([missionDone(r.rs.krieg!, 's1'), missionDone(r.rs.krieg!, 's2')]).toEqual([true, false]);
    r.rs.krieg!.missions.s1 = 1;
    expect(missionDone(r.rs.krieg!, 's1')).toBe(false);
    r.rs.krieg!.turn = 12;
    both(r);
    expect(r.rs.winners).toEqual([]);
    expect(r.state.phase).toBe('ended');
  });

  it('a timeout sends the orders as they stand; the last army wins; a leaver loses', () => {
    const r = room(def, 2);
    place(r, { 0: 'B11', 8: 'D11' }, { 0: 'B1' });
    expect(deadline(r.rs, 60)).toEqual({ key: 'krieg:1', seconds: 60 });
    send(r, 's1', [[0, 'B9']], false);
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(where(r, 's1', 0)).toBe(sq('B9'));
    expect(r.rs.krieg).toMatchObject({ turn: 2, sent: [] });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs.winners).toEqual(['s1']);
    const t = room(def, 2);
    place(t, { 0: 'B11' }, { 8: 'D1' });
    both(t);
    expect(t.rs.winners).toEqual(['s1']);
  });

  it('dice are fair; the same seed gives the same battle', () => {
    const roll = kriegDice(['a', 'b', 'c']);
    const count = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) count[roll(6)]!++;
    for (const c of count) expect(c).toBeGreaterThan(880);
    const play = () => {
      const r = room(def, 2, 9);
      for (let i = 0; i < 12; i++) if (r.rs.krieg!.armies.s1![4] && r.rs.krieg!.armies.s2![4]) both(r, [[4, 'F6']], [[4, 'B6']]);
      return viewOf(r.rs);
    };
    expect(play()).toEqual(play());
  });
});
