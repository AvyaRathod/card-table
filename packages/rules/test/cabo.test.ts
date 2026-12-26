import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { caboAction, caboValue, viewOf } from '../src';
import { id, room } from './harness';

/** The template's definition (packages/templates caboDef), inline: rules does not depend on templates. */
const caboDef = ({ cards = 4, easy = false }: { cards?: 4 | 6; easy?: boolean } = {}) => ({
  schema: 1, id: 'cabo', name: 'Cabo', players: { min: 2, max: 5 }, deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'cabo', cards, easy }, counters: [],
});
const cabo = (n = 2, o: Parameters<typeof caboDef>[0] = {}) => room(caboDef(o), n);
type R = ReturnType<typeof cabo>;
const go = (r: R, seat: string, act: string, more: Record<string, unknown> = {}) => r.rule(seat, { type: 'cabo', act, ...more } as never);
const ok = (res: { ok: boolean; reason?: string }) => expect(res.ok, (res as { reason?: string }).reason).toBe(true);
/** Everyone looks at slots 0 and 1, then is ready. */
const peekAll = (r: R) => {
  for (const s of r.rs.cabo!.order) {
    ok(go(r, s, 'look', { slot: 0 }));
    ok(go(r, s, 'look', { slot: 1 }));
    ok(go(r, s, 'ready'));
  }
};

describe('cabo', () => {
  it('values and actions follow the Cabo deck: red kings 0, black kings 13', () => {
    expect(['AS', '7H', '9C', 'JD', 'QS', 'KH', 'KD', 'KS', 'KC'].map((c) => caboValue(id(c)))).toEqual([1, 7, 9, 11, 12, 0, 0, 13, 13]);
    expect(['6S', '7S', '8S', '9S', '10S', 'JS', 'QS', 'KS'].map((c) => caboAction(id(c)))).toEqual([null, 'peek', 'peek', 'spy', 'spy', 'swap', 'swap', null]);
  });

  it('deals 4 each and one face up, keeps every hand secret, and lets each player see 2 of their own', () => {
    const r = cabo(3);
    const c = () => r.rs.cabo!;
    expect(c().step).toBe('peek');
    expect(Object.values(c().hands).map((h) => h.length)).toEqual([4, 4, 4]);
    expect(c().pile).toHaveLength(1);
    expect(c().draw).toHaveLength(52 - 13);
    ok(go(r, 's1', 'look', { slot: 0 }));
    ok(go(r, 's1', 'look', { slot: 2 }));
    expect(go(r, 's1', 'look', { slot: 3 }).ok).toBe(false);
    expect(go(r, 's1', 'look', { seat: 's2', slot: 0 }).ok).toBe(false);
    const v1 = redactRulesView(viewOf(r.rs), 's1');
    expect(v1.caboMine?.s1?.glimpse.map((g) => g.slot)).toEqual([0, 2]);
    expect(Object.keys(v1.caboMine ?? {})).toEqual(['s1']);
    const v2 = redactRulesView(viewOf(r.rs), 's2');
    expect(JSON.stringify(v2)).not.toContain(c().hands.s1![0]!);
    expect(go(r, 's2', 'ready').ok).toBe(false); // look first
  });

  it('a turn: draw, keep in place of a card; the old card goes on the discard', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    expect(c().step).toBe('play');
    expect(c().turn).toBe('s1');
    expect(go(r, 's2', 'draw').ok).toBe(false);
    const top = c().draw.at(-1)!;
    const old = c().hands.s1![3]!;
    ok(go(r, 's1', 'draw'));
    expect(redactRulesView(viewOf(r.rs), 's1').caboMine?.s1?.drawn).toBe(top);
    expect(redactRulesView(viewOf(r.rs), 's2').caboMine?.s2?.drawn).toBeNull();
    ok(go(r, 's1', 'keep', { slots: [3] }));
    expect(r.rs.cabo!.hands.s1![3]).toBe(top);
    expect(r.rs.cabo!.pile.at(-1)).toBe(old);
    expect(r.rs.cabo!.turn).toBe('s2');
  });

  it('matching swaps two equal cards for one; a failed match shows them and loses the turn', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().hands.s1 = [id('5S'), id('5H'), id('9C'), id('2D')];
    ok(go(r, 's1', 'draw'));
    const drawn = c().drawn!;
    ok(go(r, 's1', 'keep', { slots: [0, 1] }));
    expect(r.rs.cabo!.hands.s1).toEqual([drawn, null, id('9C'), id('2D')]);
    expect(viewOf(r.rs).cabo!.slots.s1).toEqual([true, false, true, true]);
    // s2 tries a bad match.
    r.rs.cabo!.hands.s2 = [id('3S'), id('4H'), id('9D'), id('2C')];
    ok(go(r, 's2', 'draw'));
    ok(go(r, 's2', 'keep', { slots: [0, 1] }));
    const last = viewOf(r.rs).cabo!.last!;
    expect(last.kind).toBe('miss');
    expect(last.shown).toEqual([id('3S'), id('4H')]);
    expect(r.rs.cabo!.hands.s2!.slice(0, 2)).toEqual([id('3S'), id('4H')]);
    expect(r.rs.cabo!.turn).toBe('s1');
  });

  it('a drawn 9 spies on another player; a taken card must be kept', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().draw.push(id('9S'));
    ok(go(r, 's1', 'draw'));
    ok(go(r, 's1', 'use'));
    expect(go(r, 's1', 'look', { slot: 0 }).ok).toBe(false); // spy: another player's
    ok(go(r, 's1', 'look', { seat: 's2', slot: 2 }));
    expect(redactRulesView(viewOf(r.rs), 's1').caboMine?.s1?.glimpse).toEqual([{ seat: 's2', slot: 2, card: c().hands.s2![2] }]);
    ok(go(r, 's2', 'take'));
    expect(go(r, 's2', 'discard').ok).toBe(false);
    expect(go(r, 's2', 'use').ok).toBe(false);
    ok(go(r, 's2', 'keep', { slots: [0] }));
    expect(r.rs.cabo!.hands.s2![0]).toBe(id('9S'));
  });

  it('a swap trades blind, and anyone who knew a card follows it (easy mode shows it)', () => {
    const r = cabo(2, { easy: true });
    peekAll(r);
    const c = () => r.rs.cabo!;
    const mine = c().hands.s1![0]!;
    c().draw.push(id('JS'));
    ok(go(r, 's1', 'draw'));
    ok(go(r, 's1', 'use'));
    ok(go(r, 's1', 'swap', { slot: 0, seat: 's2', other: 3 }));
    expect(c().hands.s2![3]).toBe(mine);
    const known = redactRulesView(viewOf(r.rs), 's1').caboMine!.s1!.known;
    expect(known).toContainEqual({ seat: 's2', slot: 3, card: mine });
    expect(known.some((k) => k.seat === 's1' && k.slot === 0)).toBe(false);
  });

  it('Cabo: everyone else gets one turn, then the lowest scores 0 and a losing caller +5', () => {
    const r = cabo(3);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().hands = { s1: [id('KS'), id('KC'), id('9S'), id('8S')], s2: [id('AS'), id('2S'), id('KH'), id('3S')], s3: [id('10S'), id('10H'), id('10D'), id('10C')] };
    c().draw.push(id('2H'), id('2D'));
    ok(go(r, 's1', 'call'));
    expect(c().turn).toBe('s2');
    ok(go(r, 's2', 'draw'));
    ok(go(r, 's2', 'discard'));
    ok(go(r, 's3', 'draw'));
    ok(go(r, 's3', 'discard'));
    const v = viewOf(r.rs).cabo!;
    expect(v.step).toBe('reveal');
    expect(v.result!.sums).toEqual({ s1: 43, s2: 6, s3: 40 });
    expect(v.result!.points).toEqual({ s1: 48, s2: 0, s3: 40 });
    expect(v.result!.winner).toBe('s2');
    expect(go(r, 's2', 'next').ok).toBe(false); // the host deals
    ok(go(r, 's1', 'next'));
    expect(r.rs.cabo!.step).toBe('peek');
    expect(r.rs.cabo!.round).toBe(2);
    expect(viewOf(r.rs).cabo!.result).toBeNull(); // a kept result left every hand face up all next round
    expect(r.rs.cabo!.starter).toBe('s2');
  });

  it('a tie goes to the caller; kamikaze gives everyone else 50; past 100 the lowest total wins', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().hands = { s1: [id('3S'), id('KH')], s2: [id('AS'), id('2S')] };
    ok(go(r, 's1', 'call'));
    ok(go(r, 's2', 'draw'));
    ok(go(r, 's2', 'discard'));
    expect(c().result!.points).toEqual({ s1: 0, s2: 3 });
    ok(go(r, 's1', 'next'));
    peekAll(r);
    const d = () => r.rs.cabo!;
    d().scores = { s1: 60, s2: 3 };
    d().hands = { s1: [id('QS'), id('QH'), id('KS'), id('KC')], s2: [id('AS'), id('2S'), id('AH'), id('AD')] };
    const first = d().turn!;
    ok(go(r, first, 'call'));
    ok(go(r, d().turn!, 'draw'));
    ok(go(r, d().turn!, 'discard'));
    expect(d().result!.kamikaze).toBe('s1');
    expect(d().scores).toEqual({ s1: 60, s2: 53 });
    expect(d().step).toBe('reveal');
    ok(go(r, 's1', 'next'));
    peekAll(r);
    const e = () => r.rs.cabo!;
    e().scores = { s1: 95, s2: 50 };
    e().hands = { s1: [id('10S')], s2: [id('KD')] };
    ok(go(r, e().turn!, 'call'));
    ok(go(r, e().turn!, 'draw'));
    ok(go(r, e().turn!, 'discard'));
    expect(e().step).toBe('over');
    expect(r.rs.phase).toBe('over');
    expect(r.rs.gameWinners).toEqual(['s2']);
  });

  it('exactly 100 drops to 50', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().scores = { s1: 93, s2: 0 };
    c().hands = { s1: [id('2C')], s2: [id('KD')] };
    ok(go(r, 's1', 'call'));
    ok(go(r, 's2', 'draw'));
    ok(go(r, 's2', 'discard'));
    expect(c().scores.s1).toBe(50);
    expect(c().result!.halved).toEqual(['s1']);
  });

  it('when the draw pile runs out the discard (but its top) is shuffled into a new one', () => {
    const r = cabo(2);
    peekAll(r);
    const c = () => r.rs.cabo!;
    c().pile.push(...c().draw.splice(0, c().draw.length - 1));
    const total = c().pile.length + c().draw.length;
    ok(go(r, 's1', 'draw'));
    ok(go(r, 's1', 'discard'));
    expect(c().shuffling).toBeNull();
    expect(c().pile).toHaveLength(1);
    expect(c().draw.length + c().pile.length).toBe(total);
    expect(r.rs.cabo!.turn).toBe('s2');
    ok(go(r, 's2', 'draw'));
  });
});
