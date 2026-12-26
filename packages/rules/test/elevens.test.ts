import { type CardId, redactRulesView } from '@cardtable/schema';
import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { deadline, elevensLocked, elevensTakes, skipTurn, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates elevens (rules can't import templates). */
const def = {
  schema: 1,
  id: 'elevens',
  name: 'Elevens',
  players: { min: 2, max: 4 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'elevens' },
  counters: [],
};
type Room = ReturnType<typeof room>;
const c = (code: string) => id(code) as CardId;
const ids = (codes: string) => codes.split(' ').filter(Boolean).map((x) => (x === '_' ? null : c(x)));
const cards = (codes: string) => ids(codes) as CardId[];
const g = (r: Room) => r.rs.elevens!;
const go = (r: Room, seat: string, card: string, take = '') => r.rule(seat, { type: 'elevens', card: c(card), take: cards(take) });
/** What each way takes, as sorted codes. */
const ways = (centre: string, card: string) => elevensTakes(ids(centre), c(card)).map((w) => w.map((x) => x.split('#')[0]).sort().join(' ')).sort();
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
const allCards = (r: Room) => [...Object.values(g(r).hands).flat(), ...Object.values(g(r).won).flat(), ...g(r).draw, ...g(r).centre.filter((x) => x !== null)];

/** A game with this centre, these hands and this deck (top last). */
function rigged(centre: string, hands: string[], draw = '') {
  const r = room(def, hands.length);
  r.rs = { ...r.rs, elevens: { ...g(r), centre: ids(centre), draw: cards(draw), hands: Object.fromEntries(hands.map((h, i) => [`s${i + 1}`, cards(h)])) } };
  return r;
}
/** Plays the first allowed card and way until the game ends. */
function playOut(r: Room, each: (r: Room) => void = () => {}) {
  for (let n = 0; g(r).turn; n++) {
    expect(n).toBeLessThan(60);
    const seat = g(r).turn!;
    const hand = g(r).hands[seat]!;
    const card = hand.find((x) => !elevensLocked(g(r).centre, hand, x))!;
    expect(r.rule(seat, { type: 'elevens', card, take: elevensTakes(g(r).centre, card).at(-1) ?? [] }).ok).toBe(true);
    each(r);
  }
}

describe('Elevens: what a card takes', () => {
  it('one card that makes 11, for every number (an ace is 1)', () => {
    for (const [a, b] of [['AS', '10H'], ['2S', '9H'], ['3S', '8H'], ['4S', '7H'], ['5S', '6H']] as const) {
      expect(ways(`${b} KD QD JD`, a)).toEqual([b]);
      expect(ways(`${a} KD QD JD`, b)).toEqual([a]);
    }
    expect(ways('9H 8H 7H', '10S')).toEqual([]);
  });

  it('several cards that make 11 together, and every way when there is more than one', () => {
    expect(ways('4H 5D KS', '2S')).toEqual(['4H 5D']);
    expect(ways('AH 2D 3S 4C', 'AS')).toEqual(['2D 3S 4C AH']);
    expect(ways('9H 4H 5D 9C', '2S')).toEqual(['4H 5D', '9C', '9H']);
    expect(ways('5H 5D _ 6C', '6S')).toEqual(['5D', '5H']);
    expect(elevensTakes(ids('4H 5D 9C'), c('2S'))[0]).toEqual([c('9C')]); // the fewest cards first
  });

  it('a queen takes one queen, a king one king, a jack everything', () => {
    expect(ways('QH KD JS 9C', 'QS')).toEqual(['QH']);
    expect(ways('KH KD 9C', 'KS')).toEqual(['KD', 'KH']);
    expect(ways('QH _ KD JS 9C', 'JH')).toEqual(['9C JS KD QH']);
    expect(ways('_ _', 'JH')).toEqual([]);
  });
});

describe('Elevens: turns', () => {
  it('deals four each and four in the centre', () => {
    const r = room(def, 3, 2);
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([4, 4, 4]);
    expect([g(r).centre.length, g(r).draw.length, g(r).turn, r.state.turn]).toEqual([4, 36, 's1', 's1']);
  });

  it('a capture goes to the player with the card played; the others keep their places; a card left behind fills the gap', () => {
    const r = rigged('4H 9D 5D KS', ['2S 10H', '3C 7C']);
    expect(go(r, 's1', '2S').ok).toBe(false); // must take when it can
    expect(go(r, 's1', '2S', '4H').ok).toBe(false);
    expect(go(r, 's1', '2S', '4H 5D 9D').ok).toBe(false);
    expect(go(r, 's2', '3C').ok).toBe(false); // not their turn
    expect(go(r, 's1', '3C').ok).toBe(false); // not their card
    expect(go(r, 's1', '2S', '5D 4H').ok).toBe(true);
    expect(g(r)).toMatchObject({ centre: ids('_ 9D _ KS'), won: { s1: cards('2S 4H 5D') }, turn: 's2', last: { seat: 's1', card: c('2S'), took: cards('4H 5D') } });
    expect(go(r, 's2', '3C', '9D').ok).toBe(false);
    expect(go(r, 's2', '3C').ok).toBe(true);
    expect(g(r).centre).toEqual(ids('3C 9D _ KS'));
    expect(g(r).last).toEqual({ seat: 's2', card: c('3C'), took: [] });
  });

  it('a queen or king with no match is refused while anything else can be played', () => {
    const r = rigged('4H KS', ['QS 9C KD', '3C 7C 8C']);
    expect(go(r, 's1', 'QS')).toMatchObject({ ok: false, reason: expect.stringContaining('queen can only take a queen') });
    expect(go(r, 's1', 'KD', 'KS').ok).toBe(true);
    // Holding a king that can take still locks the queen.
    const k = rigged('KS 4H', ['QS KD', '3C 7C']);
    expect(go(k, 's1', 'QS').ok).toBe(false);
  });

  it('only stuck queens and kings left: one goes down in the centre', () => {
    const r = rigged('4H 9S', ['QS KD', 'QH 7C']);
    expect(go(r, 's1', 'KD').ok).toBe(true);
    expect(g(r).centre).toEqual(ids('4H 9S KD'));
    expect(g(r).won.s1).toEqual([]);
  });

  it('a jack sweeps the centre, which is dealt again; with less than four left, what there is', () => {
    const r = rigged('QH KD JS 9C 8C', ['JH 2C', '3C 7C'], 'AS 2S 3S 4S 5S');
    expect(go(r, 's1', 'JH', 'QH KD JS 9C 8C').ok).toBe(true);
    expect(g(r).won.s1).toHaveLength(6);
    expect(g(r).centre).toEqual(ids('5S 4S 3S 2S'));
    const low = rigged('9C', ['2C 3H', '3C 7C'], 'AS 2S');
    go(low, 's1', '2C', '9C');
    expect([g(low).centre, g(low).draw]).toEqual([ids('2S AS'), []]);
    // No deck left: the centre stays empty, and a jack just lies down.
    const none = rigged('9C', ['2C 3H', 'JC 7C']);
    go(none, 's1', '2C', '9C');
    expect(g(none).centre).toEqual([]);
    expect(go(none, 's2', 'JC').ok).toBe(true);
    expect(g(none).centre).toEqual(ids('JC'));
  });

  it('empty hands: the same number each, a remainder is not dealt, and no equal deal ends the game', () => {
    const r = rigged('KH KS', ['8C', '7C', '9C'], 'AS 2S 3S 4S 5S 6S 7S 8S');
    for (const [s, x] of [['s1', '8C'], ['s2', '7C'], ['s3', '9C']] as const) go(r, s, x);
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([2, 2, 2]);
    expect([g(r).draw.length, g(r).turn]).toEqual([2, 's1']);
    playOut(r);
    expect(r.state.phase).toBe('ended');
  });

  it('most cards wins; ties share; cards in the centre count for nobody', () => {
    const r = rigged('9C 8C KS KH QD', ['2C', '3C']);
    go(r, 's1', '2C', '9C');
    expect(r.rs.phase).toBe('play');
    go(r, 's2', '3C', '8C');
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1', 's2']);
    const one = rigged('9C KS KH QD', ['2C', '3C']);
    go(one, 's1', '2C', '9C');
    go(one, 's2', '3C');
    expect(one.rs.winners).toEqual(['s1']);
  });

  it('2, 3 and 4 players, dealt to the very end: all 52 cards are accounted for after every move', () => {
    for (const n of [2, 3, 4])
      for (let seed = 1; seed <= 25; seed++) {
        const r = room(def, n, seed);
        playOut(r, () => {
          expect(allCards(r)).toHaveLength(52);
          expect(new Set(allCards(r)).size).toBe(52);
        });
        expect(r.state.phase).toBe('ended');
        expect(g(r).draw.length).toBeLessThan(n);
        const won = viewOf(r.rs).elevens!.won;
        expect(r.rs.winners).toEqual(g(r).order.filter((s) => won[s] === Math.max(...Object.values(won))));
      }
  });
});

describe('Elevens: secrets, leaving, the clock', () => {
  it('a phone gets its own hand; other hands and the deck are only counts', () => {
    const r = room(def, 3, 4);
    const view = viewOf(r.rs);
    expect(view.elevens).toMatchObject({ held: { s1: 4, s2: 4, s3: 4 }, stock: 36, won: { s1: 0, s2: 0, s3: 0 } });
    for (const seat of ['s1', 's2', 's3']) {
      const mine = redactRulesView(view, seat);
      expect(mine!.hands).toEqual({ [seat]: g(r).hands[seat] });
      const seen = JSON.stringify([mine, engine.redactState(r.state, seat), ...r.events.map((e) => engine.redactEvent(e, seat, r.state))]);
      const secret = [...Object.entries(g(r).hands).flatMap(([s, h]) => (s === seat ? [] : h)), ...g(r).draw];
      expect(secret.filter((x) => seen.includes(`"${x}"`))).toEqual([]);
    }
  });

  it('a player leaving takes their cards out of the game; the turn moves on; the last one wins', () => {
    const r = rigged('9C KS', ['2C 3H', '4C 7C', '5C 6C'], 'AS 2S 3S');
    go(r, 's1', '2C', '9C');
    r.act('s1', { type: 'remove', seat: 's2' }); // on their turn
    expect(g(r)).toMatchObject({ turn: 's3', order: ['s1', 's3'] });
    expect(r.state.turn).toBe('s3');
    expect(Object.keys(viewOf(r.rs).elevens!.won)).toEqual(['s1', 's3']);
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('the only player still holding a card leaves: the next hands are dealt', () => {
    const r = rigged('KS', ['2C', '4C', '5C'], 'AS 2S 3S 4S 5S 6S 7S 8S');
    go(r, 's1', '2C');
    go(r, 's2', '4C');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(g(r).turn).toBe('s1');
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([4, 4]);
  });

  it('time running out plays the first card that may be played, with its first capture', () => {
    const r = rigged('9C 4H 5H', ['QS 2C', '7C KD']);
    expect(deadline(r.rs, null).seconds).toBeNull();
    const key = deadline(r.rs, 20);
    expect(key.seconds).toBe(20);
    timeUp(r);
    expect(g(r)).toMatchObject({ turn: 's2', won: { s1: cards('2C 9C') } });
    expect(deadline(r.rs, 20).key).not.toBe(key.key);
    timeUp(r);
    expect(g(r).won.s2).toEqual(cards('7C 4H'));
  });

  it('replays deterministically: same seed and moves, same events and state', () => {
    const run = () => {
      const r = room(def, 4, 9);
      playOut(r);
      return { events: r.events, rs: r.rs, log: r.log };
    };
    expect(run()).toEqual(run());
  });
});
