import type { CardId, SeatId } from '@cardtable/schema';
import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { BEATEN, deadline, skipTurn, tenPair, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates tenRush (rules can't import templates). */
const def = {
  schema: 1,
  id: 'ten-rush',
  name: 'Ten Rush',
  players: { min: 2, max: 2 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'ten' },
  counters: [],
};
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.ten!;
const c = (code: string) => id(code) as CardId;
const cover = (r: Room, seat: SeatId, a: string, b: string) => r.rule(seat, { type: 'cover', cards: [c(a), c(b)] });
const lay = (r: Room, seat: SeatId, spot: number) => r.rule(seat, { type: 'lay', spot });
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
const tops = (r: Room) => t(r).spots.map((s) => s.card);
/** A game in play with these eight open cards and piles (next card first). */
function table(open: string, s1: string, s2: string, step: 'play' | 'drop' = 'play') {
  const r = room(def, 2);
  const pile = (codes: string) => codes.split(' ').map(c).reverse();
  Object.assign(t(r), { step, spots: open.split(' ').map((card, i) => ({ card: c(card), by: i < 4 ? 's1' : 's2', under: null })), piles: { s1: pile(s1), s2: pile(s2) } });
  return r;
}
const NO_PAIR = 'AS 2S 3S 4S 5S JS QS KS';

describe('Ten Rush', () => {
  it('a pair: the same value, or adding up to 10 with an ace as 1; 10, J, Q and K only match their own', () => {
    const yes = ['7S 3H', '6D 4C', '5S 5H', 'AS 9D', '8H 2C', 'KS KD', '8S 8D', '10S 10D', 'JS JC', 'AS AH'];
    const no = ['7S 2H', 'KS QS', '10S JS', '10S KH', 'AS 10D', 'JS 9S', 'QS AH', '5S 6S'];
    const pair = (two: string) => tenPair(...(two.split(' ').map(c) as [CardId, CardId]));
    expect(yes.filter((p) => !pair(p))).toEqual([]);
    expect(no.filter(pair)).toEqual([]);
  });

  it('deals half the deck each, four open; nothing can be played before the count of three is over', () => {
    const r = room(def, 2, 3);
    expect(viewOf(r.rs).ten).toMatchObject({ step: 'ready', left: { s1: 22, s2: 22 }, chosen: [] });
    expect(new Set([...tops(r), ...Object.values(t(r).piles).flat()]).size).toBe(52);
    expect(t(r).spots.map((s) => s.by)).toEqual(['s1', 's1', 's1', 's1', 's2', 's2', 's2', 's2']);
    expect(deadline(r.rs, null).seconds).toBe(3);
    expect(r.rule('s1', { type: 'cover', cards: [tops(r)[0]!, tops(r)[1]!] })).toMatchObject({ ok: false, reason: 'the count has started' });
    timeUp(r);
    expect(['play', 'count']).toContain(t(r).step);
  });

  it('covers any two of the eight piles: the first card tapped gets the first card; no turns', () => {
    const r = table('7S 2S KH JS 3H KD 8S QS', '9C 10C 6C', '4D 5D 6D 7D');
    expect(cover(r, 's2', 'KD', 'KH').ok).toBe(true); // one of each player's
    expect(t(r).spots[5]).toEqual({ card: c('4D'), by: 's2', under: c('KD') });
    expect(t(r).spots[2]).toEqual({ card: c('5D'), by: 's2', under: c('KH') });
    expect(cover(r, 's2', '2S', '8S').ok).toBe(true); // again, at once
    expect(viewOf(r.rs).ten!.left).toEqual({ s1: 3, s2: 0 });
    const wrong = table('7S 2S KH JS 3H KD 8S QS', '9C 10C 6C', '4D 5D');
    for (const [a, b] of [['7S', '2S'], ['JS', 'QS'], ['7S', '7S']] as const) expect(cover(wrong, 's1', a, b)).toMatchObject({ ok: false, reason: 'those two are not a pair' });
    expect(t(wrong).piles.s1).toHaveLength(3); // no penalty
  });

  it('a race for the same card: the first to arrive gets it, the other is told and keeps their cards', () => {
    const r = table('7S 3H 7D 2S 4S KS QS JS', '9C 10C 6C', '4D 5D 6D');
    expect(cover(r, 's1', '7S', '3H').ok).toBe(true);
    expect(cover(r, 's2', '7D', '3H')).toEqual({ ok: false, reason: BEATEN });
    expect(viewOf(r.rs).ten!.left).toEqual({ s1: 1, s2: 3 });
    expect(tops(r)[2]).toBe(c('7D'));
  });

  it('one card left: it covers the first card tapped, and that wins', () => {
    const r = table('7S 3H 7D 2S 4S KS QS JS', '9C', '4D 5D');
    expect(cover(r, 's1', '3H', '7S').ok).toBe(true);
    expect(tops(r).slice(0, 2)).toEqual([c('7S'), c('9C')]);
    expect([r.rs.winners, r.state.phase, t(r).step]).toEqual([['s1'], 'ended', 'over']);
    expect(deadline(r.rs, null).seconds).toBeNull();
    expect(cover(r, 's2', '7S', '7D').ok).toBe(false);
  });

  it('no pair left: count, then both pick a pile in secret, and both cards land together', () => {
    const r = table('AS 2S 3S 4S 5S 5H QS KS', 'JS 10C 6C 6D', '10D 8D 6H');
    cover(r, 's1', '5S', '5H');
    expect(t(r)).toMatchObject({ step: 'count', idle: false });
    expect(lay(r, 's1', 0).ok).toBe(false);
    timeUp(r);
    const clock = deadline(r.rs, null);
    expect(clock.seconds).toBe(5);
    expect(lay(r, 's2', 3).ok).toBe(true);
    expect(viewOf(r.rs).ten).toMatchObject({ step: 'drop', chosen: ['s2'] });
    expect(viewOf(r.rs).ten).not.toHaveProperty('picks');
    expect(deadline(r.rs, null)).toEqual(clock); // the other player gets no extra time
    expect(lay(r, 's2', 4).ok).toBe(false);
    expect(tops(r)[3]).toBe(c('4S'));
    expect(lay(r, 's1', 0).ok).toBe(true);
    expect([tops(r)[0], tops(r)[3]]).toEqual([c('6C'), c('10D')]);
    expect(t(r)).toMatchObject({ step: 'play', picks: {} }); // 6C and 4S are gone, 10D meets 10C
  });

  it('both on the same pile: both cards land there, the later pick on top; no pair again means another count', () => {
    const r = table(NO_PAIR, 'JD 9C', '4D 10H', 'drop');
    lay(r, 's2', 7);
    lay(r, 's1', 7);
    expect(t(r).spots[7]).toEqual({ card: c('JD'), by: 's1', under: c('4D') });
    expect(t(r).step).toBe('play');
    const again = table(NO_PAIR, '10D 9C', 'KD 10H', 'drop');
    lay(again, 's1', 7);
    lay(again, 's2', 7);
    expect(t(again).step).toBe('count');
  });

  it('whoever does not pick in time gets one of their own piles', () => {
    const r = table(NO_PAIR, 'JD 9C', '4D 10H', 'drop');
    lay(r, 's1', 6);
    timeUp(r);
    expect(t(r).spots[6]).toEqual({ card: c('4D'), by: 's2', under: c('JD') }); // two cards left: their third pile, here the one just used
    expect(viewOf(r.rs).ten!.left).toEqual({ s1: 1, s2: 1 });
  });

  it('both run out on the same drop: they share the win', () => {
    const r = table(NO_PAIR, 'JD', '4D', 'drop');
    lay(r, 's1', 0);
    lay(r, 's2', 1);
    expect([r.rs.winners, r.state.phase]).toEqual([['s1', 's2'], 'ended']);
  });

  it('a pair is there but nobody plays for 20 seconds: the count comes anyway', () => {
    const r = table('7S 3H 7D 2S 4S KS QS JS', '9C 10C 6C', '4D 5D 6D');
    expect(deadline(r.rs, null).seconds).toBe(20);
    timeUp(r);
    expect(t(r)).toMatchObject({ step: 'count', idle: true });
    expect(cover(r, 's1', '7S', '3H')).toMatchObject({ ok: false, reason: 'the count has started' });
    timeUp(r);
    timeUp(r);
    expect(viewOf(r.rs).ten).toMatchObject({ idle: false, left: { s1: 2, s2: 2 } });
  });

  it('a player leaving: the other wins', () => {
    const r = room(def, 2);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect([r.rs.winners, r.state.phase]).toEqual([['s1'], 'ended']);
  });

  it('no phone is ever told a face-down card, not even its owner’s; idle players alone finish; same seed, same game', () => {
    const play = () => {
      const r = room(def, 2, 7);
      for (let i = 0; i < 400 && r.state.phase !== 'ended'; i++) {
        const secret = Object.values(t(r).piles).flat();
        for (const seat of ['s1', 's2']) {
          const seen = JSON.stringify([viewOf(r.rs), engine.redactState(r.state, seat), ...r.events.map((e) => engine.redactEvent(e, seat, r.state))]);
          expect(secret.filter((x) => seen.includes(`"${x}"`))).toEqual([]);
        }
        const up = tops(r);
        const pair = up.flatMap((a, k) => up.slice(k + 1).filter((b) => tenPair(a, b)).map((b): [CardId, CardId] => [a, b]))[0];
        if (t(r).step === 'play' && i % 5) expect(r.rule(i % 2 ? 's1' : 's2', { type: 'cover', cards: pair! }).ok).toBe(true);
        else timeUp(r);
      }
      expect(r.state.phase).toBe('ended');
      return { events: r.events, rs: r.rs, log: r.log };
    };
    expect(play()).toEqual(play());
  });
});
