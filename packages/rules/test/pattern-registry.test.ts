import { TurnPatternName } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { CHALLENGE_SECONDS, type CardName, NO_CLOCK, PICK_SECONDS, type PartyName, cardFor, deadline, initRules, isParty, partyFor, patternOf, skipTurn } from '../src';
import { room } from './harness';
import rummy from './fixtures/03-rummy-13.json';
import teenPatti from './fixtures/01-teen-patti.json';
import kaaliTeeri from './fixtures/16-kaali-teeri.json';

/** A card game's rules state at the start. */
const cardRules = () => initRules(room(rummy, 2).state);

const PARTY: PartyName[] = ['scat', 'judge', 'spin', 'nhie', 'mafia', 'housie', 'mlt', 'guess', 'npat', 'hotseat', 'twotruths', 'trivia', 'draw', 'klondike', 'speed', 'elevens', 'golf', 'ten', 'boom', 'four', 'battle', 'who', 'same', 'land', 'cabo', 'imposter', 'lobbyist', 'goose', 'bagh', 'reversi', 'mansion', 'latrunculi', 'krieg'];

describe('party pattern registry', () => {
  it('every party pattern in the schema has one registered module, under its own name', () => {
    const party = TurnPatternName.options.filter((n) => isParty(patternOf({ turn: n })));
    expect(party).toEqual(PARTY);
    for (const n of PARTY) expect(partyFor(n).name).toBe(n);
  });

  it('modules own disjoint slices and declare their zones', () => {
    const rs = cardRules();
    for (const n of PARTY) {
      expect(partyFor(n).owns(rs), `${n} owns a card game's state`).toBe(false);
      expect(partyFor(n).zones.length, n).toBeGreaterThan(0);
    }
  });

  it('only the judge pattern is timed (the others run at their own pace, or on the room clock)', () => {
    const rs = { ...cardRules(), phase: 'play' as const };
    for (const n of PARTY.filter((p) => !['speed', 'elevens', 'scat', 'golf', 'ten', 'boom', 'four', 'latrunculi', 'battle', 'who', 'same', 'land', 'goose', 'bagh', 'reversi', 'mansion', 'krieg'].includes(p))) expect(partyFor(n).deadline(rs, 30), n).toEqual(n === 'judge' ? { key: 'judge:1:play', seconds: 30 } : NO_CLOCK);
  });
});

it('bet-round (not built) plays as free play and says so in the log', () => {
  const r = room(teenPatti, 3);
  expect(patternOf({ turn: { pattern: 'bet-round', pot: 'pot', chips: 'chips' } })).toEqual({ pattern: 'free' });
  expect(r.log).toContain('betting turns are not built yet: the app does not enforce turns in this game');
});

describe('card pattern registry', () => {
  const CARDS: CardName[] = ['free', 'draw-discard', 'play-or-draw', 'play-and-claim', 'trick'];

  it('every other pattern in the schema maps to one registered card module, under its own name (bet-round plays as free)', () => {
    const card = TurnPatternName.options.map((n) => patternOf({ turn: n })).flatMap((p) => (isParty(p) ? [] : [p.pattern]));
    expect([...new Set(card)].sort()).toEqual([...CARDS].sort());
    for (const n of CARDS) expect(cardFor(n).name).toBe(n);
  });

  it('capabilities are declared by the modules: only free is unrestricted, only trick fails open, Liar\'s never auto-draws', () => {
    expect(CARDS.filter((n) => cardFor(n).unrestricted)).toEqual(['free']);
    expect(CARDS.filter((n) => cardFor(n).failOpen)).toEqual(['trick']);
    const pod = (liar: boolean) => cardFor('play-or-draw').stuck?.({ pattern: 'play-or-draw', playTo: 'discard', drawFrom: 'draw', liar });
    expect(pod(false)).toEqual({ drawEndsTurn: true });
    expect(pod(true)).toBeNull();
  });

  it('clocks come from the modules: a claim window and an auction pick are timed whatever the turn timer says', () => {
    expect(deadline({ ...cardRules(), phase: 'window' }, null)).toEqual({ key: 'window', seconds: CHALLENGE_SECONDS });
    const kt = room(kaaliTeeri, 4).rs;
    expect(deadline({ ...kt, prompt: { kind: 'chooseTrump', seat: 's1' } }, 30)).toEqual({ key: 'pick', seconds: PICK_SECONDS });
    expect(deadline(cardRules(), 30)).toEqual({ key: 'turn', seconds: 30 });
  });

  it('replays deterministically through the contract timeouts: same seed, same events and state', () => {
    const play = () => {
      const r = room(kaaliTeeri, 4, 7);
      r.rule(r.state.turn!, { type: 'bid', amount: r.rs.auction!.opening });
      for (let i = 0; i < 12; i++) {
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
      }
      return { events: r.events, rs: r.rs, log: r.log };
    };
    const a = play();
    expect(a.rs.auction?.partnerCards.length).toBeGreaterThan(0); // got through the auction, trump and partner timeouts
    expect(play()).toEqual(a);
  });
});
