import { type CardId, redactRulesView } from '@cardtable/schema';
import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { SCAT_REVEAL_SECONDS, deadline, scatBest, scatPoints, skipTurn, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates scatDef (rules can't import templates). */
const def = (lives = 3) => ({
  schema: 1,
  id: 'scat',
  name: 'Scat',
  players: { min: 2, max: 9 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'scat', lives },
  counters: [],
});
type Room = ReturnType<typeof room>;
const g = (r: Room) => r.rs.scat!;
const go = (r: Room, seat: string, act: 'draw' | 'take' | 'discard' | 'knock', card?: string) => r.rule(seat, { type: 'scat', act, ...(card ? { card } : {}) });
const ok = (r: Room, seat: string, act: 'draw' | 'take' | 'discard' | 'knock', card?: string) => expect(go(r, seat, act, card), `${seat} ${act}`).toMatchObject({ ok: true });
const cards = (codes: string) => codes.split(' ').map((c) => id(c) as CardId);
/** Deals these hands (and discard top, and next card of the stock) instead; every other card is in the stock. */
const deal = (r: Room, hands: Record<string, string>, top = '2C', next = '3C') => {
  const s = g(r);
  const all = allCards(r);
  s.hands = Object.fromEntries(Object.entries(hands).map(([seat, h]) => [seat, cards(h)]));
  s.pile = cards(top);
  const used = new Set([...Object.values(s.hands).flat(), ...s.pile, ...cards(next)]);
  s.draw = [...all.filter((c) => !used.has(c)).sort((a, b) => scatPoints(b) - scatPoints(a)), ...cards(next)]; // low cards come first: no stray 31
};
const allCards = (r: Room) => [...Object.values(g(r).hands).flat(), ...g(r).draw, ...g(r).pile];
const whole = (r: Room) => expect([allCards(r).length, new Set(allCards(r)).size]).toEqual([52, 52]);
/** A turn that changes nothing: draw, and throw the drawn card. */
const idle = (r: Room, seat: string) => (ok(r, seat, 'draw'), ok(r, seat, 'discard', g(r).hands[seat]!.at(-1)));
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
const score = (codes: string) => scatBest(cards(codes)).score;
/** A room whose deal did not end the round. */
const playing = (n: number, seed = 1, lives = 3): Room => {
  const r = room(def(lives), n, seed);
  return g(r).step === 'play' ? r : playing(n, seed + 100, lives);
};

describe('Scat', () => {
  it('scores the best single suit; three of a kind is 30½, between 30 and 31', () => {
    expect(['AH KH 10H', 'KH QH 10H', '7S 7H 7D', 'KH 7H 9S', '2S 9H 4D', 'AS AH KS'].map(score)).toEqual([31, 30, 30.5, 17, 9, 21]);
    expect(scatBest(cards('KH 7H 9S'))).toMatchObject({ suit: 'H', counts: cards('KH 7H') });
    expect(scatBest(cards('7S 7H 7D'))).toMatchObject({ suit: null, counts: cards('7S 7H 7D') });
    // Four cards in hand: the best three of them.
    expect(scatBest(cards('2H 3H 4H 5H'))).toMatchObject({ score: 12, keep: cards('3H 4H 5H') });
    expect(score('9S 9H 9D 2C')).toBe(30.5);
  });

  it('deals three each and one discard; a turn takes one card and discards one', () => {
    const r = playing(4);
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([3, 3, 3, 3]);
    expect(viewOf(r.rs).scat).toMatchObject({ turn: 's1', stock: 39, lives: { s1: 3, s4: 3 } });
    deal(r, { s1: '2S 5H 9D', s2: '3S 6H 8D', s3: '4S 7H 10D', s4: '2H 6S JD' }, '4C', '5C');
    expect(go(r, 's2', 'draw').ok).toBe(false);
    expect(go(r, 's1', 'discard', id('2S')).ok).toBe(false);
    ok(r, 's1', 'take');
    expect(viewOf(r.rs).scat).toMatchObject({ taken: 'discard', last: { seat: 's1', took: id('4C'), out: null } });
    for (const act of ['draw', 'take', 'knock'] as const) expect(go(r, 's1', act).ok).toBe(false);
    for (const card of [undefined, id('3S')]) expect(go(r, 's1', 'discard', card).ok).toBe(false);
    ok(r, 's1', 'discard', id('2S'));
    expect(g(r).hands.s1).toEqual(cards('5H 9D 4C'));
    expect(viewOf(r.rs).scat).toMatchObject({ turn: 's2', taken: null, discard: id('2S'), last: { out: id('2S') } });
    expect(r.state.turn).toBe('s2');
    whole(r);
  });

  it('30, 30, 29, 28: only the 28 loses a life; everyone but the knocker gets exactly one last turn', () => {
    const r = playing(4);
    deal(r, { s1: 'KS QS 10S', s2: 'KH QH 10H', s3: 'KD QD 9D', s4: 'KC QC 8C' });
    idle(r, 's1');
    ok(r, 's2', 'knock');
    expect(g(r)).toMatchObject({ turn: 's3', knocker: 's2', left: ['s4', 's1'] });
    expect(go(r, 's3', 'knock').ok).toBe(false);
    for (const s of ['s3', 's4']) idle(r, s);
    expect(g(r)).toMatchObject({ step: 'play', turn: 's1', left: [] });
    idle(r, 's1');
    expect(g(r)).toMatchObject({ step: 'reveal', turn: null, lives: { s1: 3, s2: 3, s3: 3, s4: 2 }, shown: { won: [], lost: ['s4'] } });
    expect(viewOf(r.rs).scat!.shown!.hands.s4).toEqual(cards('KC QC 8C'));
  });

  it('ties for lowest all lose a life; all tied: nobody does; a lowest knocker loses just one', () => {
    const tie = playing(3);
    deal(tie, { s1: 'KS 2H 3D', s2: 'KH 2D 3S', s3: 'KD QD 9D' });
    ok(tie, 's1', 'knock');
    for (const s of ['s2', 's3']) idle(tie, s);
    expect(g(tie)).toMatchObject({ lives: { s1: 2, s2: 2, s3: 3 }, shown: { lost: ['s1', 's2'] } });

    const all = playing(3, 1, 1);
    deal(all, { s1: 'KS 2H 3D', s2: 'KH 2D 3S', s3: 'KD 2S 3H' });
    ok(all, 's1', 'knock');
    for (const s of ['s2', 's3']) idle(all, s);
    expect(g(all)).toMatchObject({ step: 'reveal', lives: { s1: 1, s2: 1, s3: 1 }, shown: { lost: [] } });

    const knocker = playing(3);
    deal(knocker, { s1: '2S 3H 4D', s2: 'KH 2D 3S', s3: 'KD QD 9D' });
    ok(knocker, 's1', 'knock');
    for (const s of ['s2', 's3']) idle(knocker, s);
    expect(g(knocker).lives).toEqual({ s1: 2, s2: 3, s3: 3 });
  });

  it('31 ends the round at once: with the card that makes it, and during the last turns', () => {
    const r = playing(3);
    deal(r, { s1: 'AH KH 4S', s2: '2S 3H 4D', s3: 'KD QD 9D' }, '10H');
    ok(r, 's1', 'take');
    expect(g(r)).toMatchObject({ step: 'reveal', shown: { won: ['s1'], lost: ['s2'] } });
    expect(g(r).pile.at(-1)).toBe(id('4S')); // the spare card went by itself
    whole(r);

    const last = playing(3);
    deal(last, { s1: '2S 3H 4D', s2: 'AH KH 4S', s3: '5S 6H 7D' }, '2C', 'QH');
    ok(last, 's1', 'knock');
    ok(last, 's2', 'draw');
    expect(g(last)).toMatchObject({ step: 'reveal', shown: { won: ['s2'], lost: ['s1'] } }); // s3 had no last turn
  });

  it('31 straight from the deal ends the round before anyone plays', () => {
    let r = room(def(), 9, 1);
    for (let seed = 2; g(r).step === 'play'; seed++) r = room(def(), 9, seed);
    const { hands, won, lost } = g(r).shown!;
    expect(won.length).toBeGreaterThan(0);
    for (const s of won) expect(scatBest(hands[s]!).score).toBe(31);
    expect(lost.length).toBeGreaterThan(0);
    expect(g(r).turns).toBe(0);
    expect(r.state.turn).toBeTruthy(); // the room only runs a clock while someone is on turn
    timeUp(r);
    expect(r.rs.round).toBe(2);
  });

  it('nine players: the discard pile, but its top card, becomes the new stock and no card is lost', () => {
    const r = playing(9);
    let refills = 0;
    for (let i = 0; i < 90 && g(r).step === 'play'; i++) {
      const [before, s] = [g(r).draw.length, g(r).turn!];
      ok(r, s, 'draw');
      if (g(r).step !== 'play') break;
      const [thrown] = g(r).hands[s]!.slice(-1);
      ok(r, s, 'discard', thrown);
      if (g(r).draw.length > before) {
        refills++;
        expect(g(r).pile).toEqual([thrown]);
      }
      whole(r);
    }
    expect(refills).toBeGreaterThan(1);
  });

  it('players out of lives are skipped and not dealt in; the start moves round; the last one left wins', () => {
    const r = playing(3, 1, 1);
    deal(r, { s1: 'KS QS 9S', s2: '2S 3H 4D', s3: 'KD QD 9D' });
    ok(r, 's1', 'knock');
    for (const s of ['s2', 's3']) idle(r, s);
    expect(g(r)).toMatchObject({ step: 'reveal', lives: { s2: 0 }, out: { s2: 1 } });
    expect(r.rule('s3', { type: 'nextRound' }).ok).toBe(false); // the host's
    expect(r.rule('s1', { type: 'nextRound' }).ok).toBe(true);
    expect(Object.keys(g(r).hands).sort()).toEqual(['s1', 's3']);
    expect(g(r)).toMatchObject({ starter: 's3', knocker: null, shown: null });
    whole(r);
    if (g(r).step !== 'play') throw new Error('pick another seed');
    expect(g(r).turn).toBe('s3');
    deal(r, { s1: 'KS QS 9S', s3: '2S 3H 4D' });
    idle(r, 's3');
    expect(g(r).turn).toBe('s1');
    ok(r, 's1', 'knock');
    expect(g(r)).toMatchObject({ turn: 's3', left: [] });
    idle(r, 's3');
    expect(g(r)).toMatchObject({ step: 'over', out: { s2: 1, s3: 2 } });
    expect(g(r).shown!.lost).toEqual(['s3']);
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('no phone is told another hand or the stock, only its own; the reveal shows the hands', () => {
    const r = playing(3);
    const [s] = [g(r).turn!];
    ok(r, s, 'draw');
    expect(viewOf(r.rs).scat!.last).toMatchObject({ took: null }); // what came from the stock is not public
    for (const seat of ['s1', 's2', 's3']) {
      const seen = JSON.stringify([redactRulesView(viewOf(r.rs), seat), engine.redactState(r.state, seat), ...r.events.map((e) => engine.redactEvent(e, seat, r.state))]);
      const secret = [...Object.entries(g(r).hands).flatMap(([o, h]) => (o === seat ? [] : h)), ...g(r).draw];
      expect(secret.filter((c) => seen.includes(`"${c}"`))).toEqual([]);
      expect(g(r).hands[seat]!.every((c) => seen.includes(`"${c}"`))).toBe(true);
    }
  });

  it('time running out: draws and throws that card, throws the one taken, or starts the next round', () => {
    const r = playing(2);
    deal(r, { s1: 'KS 2H 3D', s2: 'KH 2D 3S' }, '2C', '9C');
    const key = deadline(r.rs, 20);
    expect([key.seconds, deadline(r.rs, null).seconds]).toEqual([20, null]);
    timeUp(r);
    expect(g(r)).toMatchObject({ turn: 's2', hands: { s1: cards('KS 2H 3D') } });
    expect(g(r).pile.at(-1)).toBe(id('9C'));
    expect(deadline(r.rs, 20).key).not.toBe(key.key);
    ok(r, 's2', 'take');
    timeUp(r);
    expect(g(r)).toMatchObject({ turn: 's1', hands: { s2: cards('KH 2D 3S') } });
    expect(g(r).pile.at(-1)).toBe(id('9C'));
    ok(r, 's1', 'knock');
    timeUp(r);
    expect(deadline(r.rs, null)).toEqual({ key: 'scat:show:1', seconds: SCAT_REVEAL_SECONDS }); // whatever the turn timer says
    timeUp(r); // no host needed
    expect(r.rs.round).toBe(2);
  });

  it('a player leaving: on their turn, as the knocker, in the last turns, during the reveal, and down to one', () => {
    const r = playing(5);
    deal(r, { s1: 'KS 2H 3D', s2: 'KH 2D 3S', s3: 'KD QD 9D', s4: '5S 6H 7D', s5: '8S 9H 10D' });
    ok(r, 's1', 'draw');
    r.act('s1', { type: 'remove', seat: 's5' });
    expect(g(r)).toMatchObject({ turn: 's1', order: ['s1', 's2', 's3', 's4'] });
    ok(r, 's1', 'discard', id('3C'));
    ok(r, 's2', 'draw');
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(g(r)).toMatchObject({ turn: 's3', taken: null });
    expect(r.state.turn).toBe('s3');
    expect(g(r).pile.at(-1)).toBe(id('3C')); // their cards went under it
    whole(r);
    ok(r, 's3', 'knock');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(g(r)).toMatchObject({ turn: 's4', left: ['s1'] }); // last turns still happen
    idle(r, 's4');
    idle(r, 's1');
    expect(g(r).step).toBe('reveal');
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1']);
    expect(Object.keys(viewOf(r.rs).scat!.shown!.hands)).toEqual(['s1']);
  });

  it('replays deterministically: same seed and moves, same events and state', () => {
    const play = () => {
      const r = room(def(1), 4, 9);
      for (let i = 0; i < 200 && g(r).step !== 'over'; i++) {
        const s = g(r).turn;
        if (!s) timeUp(r);
        else if (i % 7 === 6 && !g(r).knocker && !g(r).taken) ok(r, s, 'knock');
        else if (g(r).taken) ok(r, s, 'discard', g(r).hands[s]![0]);
        else ok(r, s, i % 3 ? 'draw' : 'take');
      }
      return { events: r.events, rs: r.rs, log: r.log };
    };
    const a = play();
    expect(a.rs.phase).toBe('over');
    expect(a.rs.winners).toHaveLength(1);
    expect(play()).toEqual(a);
  });
});
