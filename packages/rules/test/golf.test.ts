import { type CardId, parseCardId } from '@cardtable/schema';
import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { deadline, golfPairs, golfPoints, golfScore, skipTurn, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates golf (rules can't import templates). */
const def = {
  schema: 1,
  id: 'golf',
  name: 'Golf',
  players: { min: 2, max: 4 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'golf' },
  counters: [],
};
type Room = ReturnType<typeof room>;
const go = (r: Room, seat: string, act: 'flip' | 'draw' | 'take' | 'place', slot?: number) => r.rule(seat, { type: 'golf', act, ...(slot === undefined ? {} : { slot }) });
const g = (r: Room) => r.rs.golf!;
/** Everyone turns up slots 0 and 1. */
const flipAll = (r: Room) => {
  for (const s of g(r).order) for (const slot of [0, 1]) expect(go(r, s, 'flip', slot).ok).toBe(true);
};
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
const allCards = (r: Room) => [...Object.values(g(r).hands).flat().map((c) => c.card), ...g(r).draw, ...g(r).pile, ...(g(r).drawn ? [g(r).drawn!.card] : [])];
const ids = (codes: string) => codes.split(' ').map((c) => (c === '_' ? null : (id(c) as CardId)));

describe('Golf', () => {
  it('scores: K 0, 2 −2, A 1, faces 10; two of a rank in a column cancel, in a row they do not', () => {
    expect(['KS', '2H', 'AD', '3C', '10S', 'JH', 'QD'].map((c) => golfPoints(id(c) as CardId))).toEqual([0, -2, 1, 3, 10, 10, 10]);
    expect(golfScore(ids('5S 9H 2C 5D 9C 2D'))).toBe(0); // three pairs, even the 2s
    expect(golfScore(ids('5S 5D 2C KS AH 7D'))).toBe(5 + 5 - 2 + 0 + 1 + 7);
    expect(golfScore(ids('JS 3D _ QH _ _'))).toBe(23); // jack over queen: same value, not the same card
    expect(golfPairs(ids('_ 9H 2C _ 9C 3D'))).toEqual([1]);
  });

  it('deals six each and a discard; everyone turns up exactly two; the first player starts', () => {
    const r = room(def, 3, 2);
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([6, 6, 6]);
    expect([g(r).draw.length, g(r).pile.length]).toEqual([52 - 18 - 1, 1]);
    expect(go(r, 's1', 'draw').ok).toBe(false);
    go(r, 's2', 'flip', 4); // in any order
    expect(go(r, 's2', 'flip', 4).ok).toBe(false);
    expect(go(r, 's2', 'flip').ok).toBe(false);
    go(r, 's2', 'flip', 0);
    expect(go(r, 's2', 'flip', 1).ok).toBe(false);
    for (const s of ['s1', 's3']) for (const slot of [0, 1]) go(r, s, 'flip', slot);
    expect(g(r)).toMatchObject({ step: 'play', turn: 's1' });
    expect(r.state.turn).toBe('s1');
  });

  it('no phone, not even the owner’s, is told a face-down card or the stock', () => {
    const r = room(def, 2, 4);
    flipAll(r);
    const secret = [...Object.values(g(r).hands).flat().filter((c) => !c.up).map((c) => c.card), ...g(r).draw];
    for (const seat of ['s1', 's2']) {
      const seen = JSON.stringify([viewOf(r.rs), engine.redactState(r.state, seat), ...r.events.map((e) => engine.redactEvent(e, seat, r.state))]);
      expect(secret.filter((c) => seen.includes(`"${c}"`))).toEqual([]);
    }
  });

  it('a turn: take one card, then it must replace one of yours, which goes on the discard', () => {
    const r = room(def, 2, 1);
    flipAll(r);
    expect(go(r, 's2', 'draw').ok).toBe(false);
    expect(go(r, 's1', 'place', 0).ok).toBe(false);
    const top = g(r).pile.at(-1)!;
    go(r, 's1', 'take');
    expect(g(r).drawn).toEqual({ card: top, from: 'discard' });
    expect(go(r, 's1', 'draw').ok).toBe(false);
    expect(go(r, 's1', 'place').ok).toBe(false);
    const old = g(r).hands.s1![5]!.card;
    go(r, 's1', 'place', 5);
    expect(g(r).hands.s1![5]).toEqual({ card: top, up: true });
    expect(g(r).pile.at(-1)).toBe(old);
    expect(g(r)).toMatchObject({ turn: 's2', drawn: null, last: { seat: 's1', slot: 5, card: top, out: old } });
    expect(r.state.turn).toBe('s2');
  });

  it('six cards up: everyone else gets exactly one more turn, then every card turns up and the lowest wins', () => {
    const r = room(def, 3, 5);
    flipAll(r);
    const turn = (s: string, slot: number) => (expect(go(r, s, 'draw').ok).toBe(true), expect(go(r, s, 'place', slot).ok).toBe(true));
    for (const slot of [2, 3, 4]) for (const s of ['s1', 's2', 's3']) turn(s, s === 's2' ? slot : 0);
    turn('s1', 0);
    turn('s2', 5);
    expect(g(r)).toMatchObject({ closer: 's2', turn: 's3', left: ['s1'] });
    turn('s3', 0);
    expect(g(r)).toMatchObject({ turn: 's1', left: [] });
    turn('s1', 0);
    expect(r.state.phase).toBe('ended');
    const grids = viewOf(r.rs).golf!.grids;
    expect(Object.values(grids).flat().every(Boolean)).toBe(true);
    const sums = Object.fromEntries(Object.entries(grids).map(([s, h]) => [s, golfScore(h)]));
    const low = Math.min(...Object.values(sums));
    expect(r.rs.winners).toEqual(['s1', 's2', 's3'].filter((s) => sums[s] === low));
  });

  it('the stock running out reshuffles the discard; no card is ever lost or doubled', () => {
    const r = room(def, 4, 6);
    flipAll(r);
    let refills = 0;
    for (let i = 0; i < 120; i++) {
      const s = g(r).turn!;
      const before = g(r).draw.length;
      expect(go(r, s, 'draw').ok).toBe(true);
      expect(go(r, s, 'place', 0).ok).toBe(true); // never closes
      if (g(r).draw.length > before) refills++;
      expect(new Set(allCards(r)).size).toBe(52);
      expect(allCards(r)).toHaveLength(52);
    }
    expect(refills).toBeGreaterThan(1);
  });

  it('a player leaving: mid-flip, on their turn, as the closer, and down to one', () => {
    const flip = room(def, 3, 1);
    for (const s of ['s1', 's2']) for (const slot of [0, 1]) go(flip, s, 'flip', slot);
    flip.act('s1', { type: 'remove', seat: 's3' });
    expect(g(flip)).toMatchObject({ step: 'play', turn: 's1', order: ['s1', 's2'] });

    const r = room(def, 4, 1);
    flipAll(r);
    go(r, 's1', 'draw');
    go(r, 's1', 'place', 0);
    go(r, 's2', 'draw');
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(g(r)).toMatchObject({ turn: 's3', drawn: null });
    expect(r.state.turn).toBe('s3');
    expect(new Set(allCards(r)).size).toBe(52);
    for (const c of g(r).hands.s3!) c.up = true;
    go(r, 's3', 'draw');
    go(r, 's3', 'place', 0);
    expect(g(r)).toMatchObject({ closer: 's3', turn: 's4', left: ['s1'] });
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(g(r)).toMatchObject({ turn: 's4', left: ['s1'] }); // last turns still happen
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('time running out turns up two cards for the slow, and passes a turn (a taken card goes on the discard)', () => {
    const r = room(def, 2, 3);
    go(r, 's1', 'flip', 5);
    const key = deadline(r.rs, 20);
    expect(key.seconds).toBe(20);
    expect(deadline(r.rs, null).seconds).toBeNull();
    timeUp(r);
    expect(g(r).step).toBe('play');
    expect(Object.values(g(r).hands).map((h) => h.filter((c) => c.up).length)).toEqual([2, 2]);
    expect(deadline(r.rs, 20).key).not.toBe(key.key);
    go(r, 's1', 'draw');
    const card = g(r).drawn!.card;
    timeUp(r);
    expect(g(r)).toMatchObject({ turn: 's2', drawn: null });
    expect(g(r).pile.at(-1)).toBe(card);
  });

  it('replays deterministically: same seed and moves, same events and state', () => {
    const play = () => {
      const r = room(def, 3, 9);
      flipAll(r);
      for (let i = 0; i < 40 && g(r).turn; i++) {
        const s = g(r).turn!;
        go(r, s, i % 3 ? 'draw' : 'take');
        go(r, s, 'place', Math.floor(i / 3) % 6);
      }
      return { events: r.events, rs: r.rs, log: r.log };
    };
    const a = play();
    expect(a.rs.phase).toBe('over');
    expect(a.rs.winners.length).toBeGreaterThan(0);
    expect(play()).toEqual(a);
    expect(parseCardId(a.rs.golf!.pile[0]!).rank).toBeTruthy();
  });
});
