import { engine, seededRng } from '@cardtable/engine';
import { type CardId, parseCardId, redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { boomFits, deadline, skipTurn, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates goBoom (rules can't import templates). */
const def = {
  schema: 1,
  id: 'go-boom',
  name: 'Go Boom',
  players: { min: 2, max: 6 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'boom' },
  counters: [],
};
type Room = ReturnType<typeof room>;
const b = (r: Room) => r.rs.boom!;
const ids = (codes: string) => (codes ? codes.split(' ').map((c) => id(c) as CardId) : []);
const play = (r: Room, seat: string, code: string) => r.rule(seat, { type: 'boom', act: 'play', card: id(code) as CardId });
const draw = (r: Room, seat: string) => r.rule(seat, { type: 'boom', act: 'draw' });
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
/** A game with these hands and draw pile (its top card last). */
const rigged = (hands: string[], pile = '') => {
  const r = room(def, hands.length);
  b(r).hands = Object.fromEntries(hands.map((h, i) => [`s${i + 1}`, ids(h)]));
  b(r).draw = ids(pile);
  return r;
};
const ok = (x: { ok: boolean }) => expect(x.ok).toBe(true);
const no = (x: { ok: boolean }) => expect(x.ok).toBe(false);

describe('Go Boom', () => {
  it('deals 10 each to two players and 7 each to three to six; the first player starts', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const r = room(def, n, n);
      const size = n === 2 ? 10 : 7;
      expect(Object.values(b(r).hands).map((h) => h.length)).toEqual(Array(n).fill(size));
      expect(b(r).draw).toHaveLength(52 - n * size);
      expect(new Set([...Object.values(b(r).hands).flat(), ...b(r).draw]).size).toBe(52);
      expect([b(r).turn, r.state.turn]).toEqual(['s1', 's1']);
    }
  });

  it('matches the suit or number of the starting card only, never the card played last', () => {
    const r = rigged(['7H 2C', '7S KH 3D', '8S 9H 3S']);
    no(play(r, 's2', '7S')); // not their turn
    no(play(r, 's1', '9H')); // not their card
    ok(play(r, 's1', '7H'));
    no(play(r, 's2', '3D'));
    ok(play(r, 's2', '7S')); // by number
    no(play(r, 's3', '8S')); // fits the 7 of spades, not the 7 of hearts
    ok(play(r, 's3', '9H'));
    expect([boomFits(id('10D') as CardId, id('10S') as CardId), boomFits(id('10D') as CardId, null)]).toEqual([true, true]);
  });

  it('the highest card of the starting suit wins and starts the next hand; ace is high; a number match never wins', () => {
    const r = rigged(['7H 2C 5D', 'AH KS 4D', '7S QS 6D']);
    play(r, 's1', '7H');
    expect(b(r).best).toBe('s1');
    play(r, 's2', 'AH');
    play(r, 's3', '7S');
    expect(b(r)).toMatchObject({ step: 'won', best: 's2', turn: 's2' });
    expect(b(r).played).toHaveLength(3); // still on the table
    no(play(r, 's2', 'KS')); // the finished hand is shown first
    expect(deadline(r.rs, null).seconds).toBeGreaterThan(0);
    timeUp(r);
    expect(b(r)).toMatchObject({ step: 'play', start: null, played: [], turn: 's2' });
    expect(deadline(r.rs, null).seconds).toBeNull();
    ok(play(r, 's2', 'KS'));

    const numbers = rigged(['2H 9C', '2S 9D', '2D 9S']);
    for (const [s, c] of [['s1', '2H'], ['s2', '2S'], ['s3', '2D']] as const) play(numbers, s, c);
    expect(b(numbers).best).toBe('s1');
  });

  it('draws until a card fits, and only when nothing in the hand does', () => {
    const r = rigged(['7H 2C', '7S KD', '4C 5C'], '2S 3S 9H 8S JC');
    no(draw(r, 's1')); // starting: any card can be played
    play(r, 's1', '7H');
    no(draw(r, 's2'));
    play(r, 's2', '7S');
    ok(draw(r, 's3'));
    expect(b(r).hands.s3).toEqual(ids('4C 5C JC 8S 9H'));
    expect(b(r)).toMatchObject({ turn: 's3', drew: { s3: 3 }, skipped: [] });
    no(draw(r, 's3'));
    ok(play(r, 's3', '9H')); // they play it themselves
    expect(b(r)).toMatchObject({ step: 'won', best: 's3' });
  });

  it('an empty pile skips whoever cannot play, whether it was empty or ran out while they drew', () => {
    const r = rigged(['7H 2C', '4S KD', '4C 5C', '8H 9C'], '2S 3S');
    play(r, 's1', '7H');
    ok(draw(r, 's2')); // both cards, neither fits; then s3 has no pile at all
    expect(b(r)).toMatchObject({ turn: 's4', skipped: ['s2', 's3'], drew: { s2: 2 }, draw: [] });
    expect(b(r).hands.s2).toHaveLength(4);
    expect(r.log.filter((l) => l.includes('is skipped'))).toHaveLength(2);
    play(r, 's4', '8H');
    expect(b(r)).toMatchObject({ step: 'won', best: 's4' });

    const all = rigged(['7H 2C', '4S KD', '4C 5C']);
    play(all, 's1', '7H');
    expect(b(all)).toMatchObject({ step: 'won', best: 's1', turn: 's1', skipped: ['s2', 's3'] });
  });

  it('ends the moment a hand is empty, also in the middle of a hand and without winning it', () => {
    const r = rigged(['KH 2C', '3H', '4H 5C']);
    play(r, 's1', 'KH');
    play(r, 's2', '3H');
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s2']);
    expect(b(r)).toMatchObject({ step: 'over', turn: null });
    expect(b(r).played).toHaveLength(2);
  });

  it('a phone is sent its own hand only; other hands, what they drew and the pile are counts', () => {
    const r = room(def, 3, 4);
    const seen: Record<string, string> = { s1: '', s2: '', s3: '' };
    const look = () => {
      for (const s of Object.keys(seen)) seen[s] += JSON.stringify(redactRulesView(viewOf(r.rs), s));
    };
    const everHeld: Record<string, Set<CardId>> = { s1: new Set(), s2: new Set(), s3: new Set() };
    const shown = new Set<CardId>();
    look();
    for (let i = 0; i < 25 && b(r).step !== 'over'; i++) {
      timeUp(r); // plays, or draws and plays
      look();
      for (const s of Object.keys(seen)) for (const c of b(r).hands[s]!) everHeld[s]!.add(c);
      for (const p of b(r).played) shown.add(p.card);
    }
    for (const s of Object.keys(seen)) {
      const secret = [...Object.entries(everHeld).flatMap(([o, cards]) => (o === s ? [] : [...cards])), ...b(r).draw].filter((c) => !shown.has(c));
      expect(secret.length).toBeGreaterThan(0);
      const all = seen[s] + JSON.stringify([engine.redactState(r.state, s), ...r.events.map((e) => engine.redactEvent(e, s, r.state))]);
      expect(secret.filter((c) => all.includes(`"${c}"`))).toEqual([]);
    }
    const v = redactRulesView(viewOf(r.rs), 's2')!;
    expect(Object.keys(v.hands!)).toEqual(['s2']);
    expect(v.boom).toMatchObject({ stock: b(r).draw.length, counts: { s1: b(r).hands.s1!.length } });
  });

  it('a player leaving: on their turn, after playing, as the starter, as the winner, and down to one', () => {
    const r = rigged(['7H 2C 3C', 'KH KS 4D', '8H QS 6D', '9H QD 5D']);
    play(r, 's1', '7H');
    play(r, 's2', 'KH');
    r.act('s1', { type: 'remove', seat: 's2' }); // had the best card
    expect(b(r)).toMatchObject({ turn: 's3', best: 's1' });
    r.act('s1', { type: 'remove', seat: 's3' }); // on turn
    expect(b(r)).toMatchObject({ turn: 's4', start: id('7H') });
    play(r, 's4', '9H');
    expect(b(r)).toMatchObject({ step: 'won', best: 's4' });
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1']);

    const starter = rigged(['2C 3C', '7H KS 4D', '7S QS 6D']);
    play(starter, 's1', '2C');
    b(starter).step = 'won';
    timeUp(starter);
    b(starter).turn = 's2';
    play(starter, 's2', '7H');
    starter.act('s1', { type: 'remove', seat: 's2' });
    expect(b(starter)).toMatchObject({ start: id('7H'), best: null, turn: 's3' }); // still the card to match
    play(starter, 's3', '7S'); // nobody left has a heart
    expect(b(starter)).toMatchObject({ step: 'won', best: null, turn: 's3', skipped: ['s1'] });

    const winner = rigged(['7H 2C', 'KH KS', '8H QS']);
    for (const [s, c] of [['s1', '7H'], ['s2', 'KH'], ['s3', '8H']] as const) play(winner, s, c);
    winner.act('s1', { type: 'remove', seat: 's2' });
    expect(b(winner)).toMatchObject({ step: 'won', turn: 's3', best: null });
    expect(winner.state.turn).toBe('s3');
  });

  it('time running out plays the first card that fits, drawing first if need be', () => {
    const r = rigged(['7H 2C', '4S 7D KH', '4C 5C', '6C QC'], '2S 9H 3S');
    expect(deadline(r.rs, 20)).toMatchObject({ seconds: 20 });
    const key = deadline(r.rs, 20).key;
    timeUp(r);
    expect(b(r).start).toBe(id('7H'));
    expect(deadline(r.rs, 20).key).not.toBe(key);
    timeUp(r);
    expect(b(r).played.at(-1)).toEqual({ seat: 's2', card: id('7D') });
    timeUp(r);
    expect(b(r).played.at(-1)).toEqual({ seat: 's3', card: id('9H') });
    timeUp(r); // draws the last card, still nothing: skipped
    expect(b(r)).toMatchObject({ step: 'won', best: 's3', skipped: ['s4'] });
  });

  it('random play always ends with one empty hand, loses no card, and the same seed gives the same game', () => {
    const run = (seed: number) => {
      const n = 2 + (seed % 5);
      const r = room(def, n, seed);
      const rng = seededRng(seed + 1000);
      const out = new Set<CardId>();
      let moves = 0;
      while (b(r).step !== 'over') {
        if (++moves > 500) throw new Error(`seed ${seed} does not end`);
        if (b(r).step === 'won') {
          timeUp(r);
          continue;
        }
        const seat = b(r).turn!;
        expect(r.state.turn).toBe(seat);
        const fits = b(r).hands[seat]!.filter((c) => boomFits(c, b(r).start));
        ok(fits.length ? r.rule(seat, { type: 'boom', act: 'play', card: fits[rng.nextUint32() % fits.length]! }) : draw(r, seat));
        for (const p of b(r).played) out.add(p.card);
        expect(Object.values(b(r).hands).flat().length + b(r).draw.length + out.size).toBe(52);
        const { best, start, played } = b(r);
        if (start && best) expect(parseCardId(played.find((p) => p.seat === best)!.card).suit).toBe(parseCardId(start).suit);
      }
      expect(b(r).hands[r.rs.winners[0]!]).toEqual([]);
      expect(r.state.phase).toBe('ended');
      return { events: r.events, rs: r.rs, log: r.log };
    };
    for (let seed = 1; seed <= 200; seed++) run(seed);
    expect(run(7)).toEqual(run(7));
  });
});
