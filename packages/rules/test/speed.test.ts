import { type CardId, redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { SPEED_FLIP_SECONDS, SPEED_IDLE_SECONDS, deadline, skipTurn, speedFits, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates speed (rules can't import templates). */
const def = {
  schema: 1,
  id: 'speed',
  name: 'Speed',
  players: { min: 2, max: 2 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'speed' },
  counters: [],
};
type Room = ReturnType<typeof room>;
const g = (r: Room) => r.rs.speed!;
const c = (code: string) => id(code) as CardId;
const cs = (codes: string) => codes.split(' ').filter(Boolean).map(c);
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
const play = (r: Room, seat: string, card: string, pile: number, on: string) => r.rule(seat, { type: 'speed', card: c(card), pile, on: c(on) });
const all = (r: Room) => {
  const { hands, draw, stuck, under, piles } = g(r);
  return [...Object.values(hands).flat(), ...Object.values(draw).flat(), ...stuck.flat(), ...under, ...piles.map((p) => p?.card)].filter(Boolean);
};
/** A table set by hand; personal piles are top last. */
const table = (o: { h1: string; h2: string; d1?: string; d2?: string; piles: string; stuck?: [string, string]; under?: string }) => {
  const r = room(def, 2);
  const [a, b] = cs(o.piles);
  Object.assign(g(r), {
    step: 'play',
    hands: { s1: cs(o.h1), s2: cs(o.h2) },
    draw: { s1: cs(o.d1 ?? ''), s2: cs(o.d2 ?? '') },
    piles: [{ card: a, by: null }, { card: b, by: null }],
    stuck: (o.stuck ?? ['2C', '2D']).map(cs),
    under: cs(o.under ?? ''),
  });
  return r;
};

describe('Speed', () => {
  it('one higher or lower, any suit; the ace connects king and 2', () => {
    const fits = (a: string, b: string) => speedFits(c(a), c(b));
    expect([fits('7S', '8H'), fits('8H', '7S'), fits('10D', 'JC'), fits('KS', 'AH'), fits('AH', 'KS'), fits('AH', '2C'), fits('2C', 'AS')]).toEqual(Array(7).fill(true));
    expect([fits('7S', '7H'), fits('7S', '9H'), fits('KS', '2H'), fits('QS', 'AH')]).toEqual(Array(4).fill(false));
  });

  it('deals 5 + 15 each and two stuck piles of 6, then turns up two cards after the count', () => {
    const r = room(def, 2);
    expect(g(r)).toMatchObject({ step: 'flip', piles: [null, null] });
    expect(['s1', 's2'].map((s) => [g(r).hands[s]!.length, g(r).draw[s]!.length])).toEqual([[5, 15], [5, 15]]);
    expect(g(r).stuck.map((p) => p.length)).toEqual([6, 6]);
    expect(deadline(r.rs, null)).toEqual({ key: 'speed:0', seconds: SPEED_FLIP_SECONDS });
    timeUp(r);
    expect(g(r).stuck.map((p) => p.length)).toEqual([5, 5]);
    expect(g(r).piles.every((p) => p && p.by === null)).toBe(true);
    expect(new Set(all(r)).size).toBe(52);
  });

  it('two plays on the same pile: the first lands, the second is refused, even when it would fit the new card', () => {
    const r = table({ h1: '6S KS', h2: '4H 7H', d1: '9S', piles: '5C JC' });
    expect(play(r, 's1', '6S', 0, '5C').ok).toBe(true);
    expect(g(r).hands.s1).toEqual(cs('9S KS')); // the new card takes the same slot
    expect(play(r, 's2', '4H', 0, '5C')).toEqual({ ok: false, reason: 'beaten to it' });
    expect(play(r, 's2', '7H', 0, '5C')).toEqual({ ok: false, reason: 'beaten to it' }); // fits the 6, but was not aimed at it
    expect(play(r, 's2', '7H', 0, '6S').ok).toBe(true);
    expect(g(r).piles[0]).toEqual({ card: c('7H'), by: 's2' });
  });

  it('refuses a card that does not fit, one not in your hand, and the same play twice', () => {
    const r = table({ h1: '6S 6D KS', h2: '4H', piles: '5C JC' });
    expect(play(r, 's1', 'KS', 0, '5C').ok).toBe(false);
    expect(play(r, 's1', '4H', 0, '5C').ok).toBe(false);
    expect(play(r, 's1', '6S', 0, '5C').ok).toBe(true);
    expect(play(r, 's1', '6S', 0, '5C').ok).toBe(false);
    expect(g(r).hands.s1).toEqual([null, ...cs('6D KS')]);
  });

  it('knows when nobody can play and turns up new cards after 3 seconds; one player with a play is enough to go on', () => {
    const r = table({ h1: '6S 9D', h2: '9C 9H', piles: '5C JC', stuck: ['3C 8C', '3D 8D'] });
    expect(play(r, 's1', '6S', 0, '5C').ok).toBe(true);
    expect(g(r).step).toBe('flip');
    const key = deadline(r.rs, null);
    expect(key.seconds).toBe(SPEED_FLIP_SECONDS);
    timeUp(r);
    expect(g(r)).toMatchObject({ step: 'play', piles: [{ card: c('8C'), by: null }, { card: c('8D'), by: null }], under: cs('5C 6S JC') });
    expect(deadline(r.rs, null)).toEqual({ key: `speed:${g(r).n}`, seconds: SPEED_IDLE_SECONDS });
    expect(deadline(r.rs, null).key).not.toBe(key.key);
    timeUp(r); // someone could play, nobody did
    expect(g(r).piles.map((p) => p!.card)).toEqual(cs('3C 3D'));
  });

  it('empty stuck piles: the cards under the two tops are shuffled into two new ones', () => {
    const r = table({ h1: '9D', h2: '9C', piles: '5C JC', stuck: ['', ''], under: '2C 2D 2H 2S 3C 3D 3H' });
    timeUp(r);
    // 7 cards: 3 a pile, one of each turned up; the odd one and the old tops lie under.
    expect(g(r).stuck.map((p) => p.length)).toEqual([2, 2]);
    expect(g(r).under).toHaveLength(3);
    expect(g(r).under).toEqual(expect.arrayContaining(cs('5C JC')));
    expect(new Set(all(r)).size).toBe(11);
  });

  it('the last cards: a hand under 5 keeps its slots, and the last card played wins', () => {
    const r = table({ h1: '6S 7S', h2: '4H', d1: '', piles: '5C JC' });
    expect(play(r, 's1', '6S', 0, '5C').ok).toBe(true);
    expect(g(r).hands.s1).toEqual([null, c('7S')]);
    expect(viewOf(r.rs).speed!.left).toEqual({ s1: 1, s2: 1 });
    expect(play(r, 's1', '7S', 0, '6S').ok).toBe(true);
    expect(r.rs).toMatchObject({ winners: ['s1'], phase: 'over' });
    expect(r.state.phase).toBe('ended');
    expect(viewOf(r.rs).speed!.left).toEqual({ s1: 0, s2: 1 });
    expect(play(r, 's2', '4H', 1, 'JC').ok).toBe(false);
  });

  it('hidden cards stay hidden: each phone gets its own hand and nothing of the piles', () => {
    const r = room(def, 2, 3);
    timeUp(r);
    const open = g(r).piles.map((p) => p!.card);
    for (const [me, foe] of [['s1', 's2'], ['s2', 's1']] as const) {
      const text = JSON.stringify(redactRulesView(viewOf(r.rs), me));
      const shown = all(r).filter((x) => text.includes(`"${x}"`));
      expect(shown.sort()).toEqual([...g(r).hands[me]!, ...open].sort());
      expect(g(r).hands[foe]!.some((x) => text.includes(`"${x}"`))).toBe(false);
    }
    expect(JSON.stringify(redactRulesView(viewOf(r.rs), 's9'))).not.toContain(g(r).hands.s1![0]);
  });

  it('a player leaving hands the other the win', () => {
    const r = room(def, 2);
    timeUp(r);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(r.rs).toMatchObject({ winners: ['s1'], phase: 'over' });
    expect(deadline(r.rs, null).seconds).toBeNull();
  });

  it('always goes on to a win without losing a card, and the same seed plays the same game', () => {
    const run = (seed: number, lazy: boolean) => {
      const r = room(def, 2, seed);
      let refills = 0;
      for (let i = 0; r.state.phase === 'playing'; i++) {
        expect(i).toBeLessThan(3000);
        const before = g(r).stuck[0].length;
        const move = g(r).order.flatMap((s) => g(r).hands[s]!.flatMap((card) => g(r).piles.flatMap((p, pile) => (card && p && speedFits(card, p.card) ? [{ s, card, pile, on: p.card }] : []))))[0];
        expect(g(r).step).toBe(move ? 'play' : 'flip');
        if (move && !(lazy && i % 3)) expect(r.rule(move.s, { type: 'speed', card: move.card, pile: move.pile, on: move.on }).ok).toBe(true);
        else timeUp(r);
        if (g(r).stuck[0].length > before) refills++;
        expect(new Set(all(r)).size).toBe(52);
        expect(all(r)).toHaveLength(52);
      }
      expect(viewOf(r.rs).speed!.left[r.rs.winners[0]!]).toBe(0);
      return { refills, end: JSON.stringify([r.rs, r.events]) };
    };
    expect(run(5, false).end).toBe(run(5, false).end);
    let refills = 0;
    for (let seed = 1; seed <= 12; seed++) refills += run(seed, seed % 2 === 0).refills;
    expect(refills).toBeGreaterThan(2);
  });
});
