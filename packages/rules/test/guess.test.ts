import { parseTextCard, redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { NO_CLOCK, deadline, nextGuesser, skipTurn, viewOf } from '../src';
import { room } from './harness';

const WORDS = 8;
const guessDef = (rounds = 1, seconds = 60, teams?: true, bowl?: number) => ({
  schema: 1,
  id: 'forehead',
  name: 'Forehead',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(WORDS).fill(1), answers: 1 },
  zones: ['box', 'words', 'current', 'used', 'bowl', 'passed'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
  setup: [{ move: { from: 'box', to: 'words', count: WORDS } }, { shuffle: 'words' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'guess', rounds, seconds, ...(teams && { teams }), ...(bowl && { bowl }) },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.guess!;
const start = (r: Room, seat = t(r).guesser!) => r.rule(seat, { type: 'done' });
const answer = (r: Room, seat: string, yes: boolean) => r.rule(seat, { type: 'answer', yes });
const timeout = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('guess the word (guess pattern)', () => {
  it('everyone but the guesser sees the word; no other phone, and no public field, ever carries it', () => {
    const r = room(guessDef(), 3, 1);
    expect(t(r)).toMatchObject({ step: 'ready', guesser: 's1', turn: 0 });
    expect(viewOf(r.rs).words).toEqual({});
    expect(start(r, 's2')).toMatchObject({ ok: false }); // only the guesser (or host) starts
    expect(start(r).ok).toBe(true);
    const word = t(r).word!;
    expect(parseTextCard(word)?.kind).toBe('P');
    const v = viewOf(r.rs);
    expect(v.words).toEqual({ s2: word, s3: word });
    expect(redactRulesView(v, 's1').words).toEqual({});
    expect(redactRulesView(v, 's2').words).toEqual({ s2: word });
    expect(JSON.stringify(v.guess)).not.toContain(word);
    // The card itself stays face down in a hidden zone.
    expect(r.state.zones['current']!.cards.map((c) => c.faceUp)).toEqual([false]);
  });

  it('Got it (clue-givers only) scores the guesser and puts up a new word; anyone can pass', () => {
    const r = room(guessDef(), 3, 1);
    start(r);
    const first = t(r).word!;
    expect(answer(r, 's1', true)).toMatchObject({ ok: false, reason: 'the others tap Got it when you say the word' });
    expect(answer(r, 's2', true).ok).toBe(true);
    expect(t(r)).toMatchObject({ got: [first], scores: { s1: 1 } });
    const second = t(r).word!;
    expect(second).not.toBe(first);
    expect(answer(r, 's1', false).ok).toBe(true); // the guesser passes
    expect(t(r).passed).toEqual([second]);
    expect(answer(r, 's3', false).ok).toBe(true);
    expect(t(r).passed).toHaveLength(2);
  });

  it('two taps for the same word score once', () => {
    const r = room(guessDef(), 3, 1);
    start(r);
    expect(r.rule('s2', { type: 'answer', yes: true, n: 0 }).ok).toBe(true);
    expect(r.rule('s3', { type: 'answer', yes: true, n: 0 })).toMatchObject({ ok: false, reason: 'that word was already counted' });
    expect(t(r).scores).toEqual({ s1: 1 });
  });

  it('the clock ends the turn: recorded in last, next guesser round the circle; only play is timed', () => {
    const r = room(guessDef(1, 45), 3, 1);
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
    start(r);
    expect(deadline(r.rs, 30)).toEqual({ key: 'guess:1:play', seconds: 45 });
    answer(r, 's2', true);
    const got = t(r).got;
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'ready', guesser: 's2', last: { guesser: 's1', got, passed: [] }, got: [], passed: [] });
    expect(viewOf(r.rs).words).toEqual({});
    expect(r.state.zones['current']!.cards).toHaveLength(0);
    start(r);
    expect(deadline(r.rs, null).key).toBe('guess:2:play');
  });

  it('each player guesses `rounds` times, then the most words wins (ties share)', () => {
    const r = room(guessDef(2), 3, 1);
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      order.push(t(r).guesser!);
      start(r);
      if (t(r).guesser !== 's3') answer(r, t(r).guesser === 's1' ? 's2' : 's1', true);
      timeout(r);
    }
    expect(order).toEqual(['s1', 's2', 's3', 's1', 's2', 's3']);
    expect(t(r)).toMatchObject({ step: 'over', scores: { s1: 2, s2: 2 } });
    expect(r.rs.winners).toEqual(['s1', 's2']);
    expect(r.state.phase).toBe('ended');
  });

  it('the host can start for an absent guesser; a guesser leaving ends their turn; under 2 players ends the game', () => {
    const r = room(guessDef(), 4, 1);
    expect(start(r, 's1').ok).toBe(true); // s1 is both guesser and host here
    timeout(r);
    expect(t(r).guesser).toBe('s2');
    expect(start(r, 's1').ok).toBe(true); // the host starts s2's turn
    answer(r, 's3', true);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(t(r)).toMatchObject({ step: 'ready', guesser: 's3', last: { guesser: 's2' } });
    expect(t(r).scores).toMatchObject({ s2: 1 });
    r.act('s1', { type: 'remove', seat: 's4' });
    start(r);
    expect(viewOf(r.rs).words).toEqual({ s1: t(r).word });
    r.act('s1', { type: 'remove', seat: 's3' }); // the guesser leaves; only s1 is left
    expect(t(r).step).toBe('over');
  });

  it('a clue-giver leaving mid-turn stops receiving the word; words come in the same order every replay', () => {
    const r = room(guessDef(), 4, 1);
    start(r);
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(Object.keys(viewOf(r.rs).words!)).toEqual(['s2', 's4']);

    const words = (seed: number) => {
      const x = room(guessDef(5), 3, seed);
      start(x);
      const seen: string[] = [];
      for (let i = 0; i < WORDS + 2; i++) {
        seen.push(t(x).word!);
        answer(x, 's2', i % 2 === 0);
      }
      return seen;
    };
    const a = words(9);
    expect(new Set(a.slice(0, WORDS)).size).toBe(WORDS); // no repeats until the deck runs out
    expect(words(9)).toEqual(a);
  });

  it('nextGuesser: fewest turns first, round the circle; null once all are done', () => {
    expect(nextGuesser(['a', 'b', 'c'], {}, 1, null)).toBe('a');
    expect(nextGuesser(['a', 'b', 'c'], { a: 1 }, 1, 'a')).toBe('b');
    expect(nextGuesser(['a', 'c'], { a: 1 }, 1, 'b')).toBe('c'); // b left
    expect(nextGuesser(['a', 'b'], { a: 1, b: 1 }, 1, 'b')).toBeNull();
  });

  describe('with teams (Charades)', () => {
    it('teams alternate round the circle; only the actor and the other team see the word and may tap', () => {
      const r = room(guessDef(1, 60, true), 4, 1);
      expect(t(r).teams).toEqual({ s1: 0, s2: 1, s3: 0, s4: 1 });
      start(r);
      const word = t(r).word!;
      expect(viewOf(r.rs).words).toEqual({ s1: word, s2: word, s4: word }); // s3 is s1's teammate: guesses
      expect(answer(r, 's3', true)).toMatchObject({ ok: false });
      expect(answer(r, 's2', true).ok).toBe(true); // the other team confirms
      expect(answer(r, 's1', true).ok).toBe(true); // the actor too
      expect(t(r).scores).toEqual({ s1: 2 });
      answer(r, 's4', false); // the other team buzzes: the word is lost, a point to them
      expect(t(r).scores).toEqual({ s1: 2, s4: 1 });
      answer(r, 's1', false); // the actor passing is just a pass
      expect(t(r)).toMatchObject({ scores: { s1: 2, s4: 1 }, passed: [expect.any(String), expect.any(String)] });
      timeout(r);
      expect(t(r).guesser).toBe('s2'); // the other team acts next
    });

    it('the team with more words wins, every member; a team down to one player ends the game', () => {
      const r = room(guessDef(1, 60, true), 4, 1);
      start(r);
      answer(r, 's1', true);
      timeout(r);
      start(r);
      answer(r, 's2', true);
      timeout(r);
      start(r);
      answer(r, 's3', true);
      timeout(r);
      start(r);
      timeout(r);
      expect(t(r).step).toBe('over');
      expect(r.rs.winners).toEqual(['s1', 's3']);

      const q = room(guessDef(1, 60, true), 5, 1);
      q.act('s1', { type: 'remove', seat: 's5' }); // team 0 keeps s1, s3
      expect(t(q).step).toBe('ready');
      q.act('s1', { type: 'remove', seat: 's4' }); // team 1 down to s2
      expect(t(q).step).toBe('over');
    });
  });

  describe('with a bowl (Fishbowl)', () => {
    it('the same words go round three stages; passed words come back; each stage starts with the other team', () => {
      const r = room(guessDef(1, 60, true, 1), 4, 1); // 1 word a player: 4 in the bowl
      expect(t(r).bowl).toEqual({ stage: 1, left: 4 });
      start(r);
      const first = t(r).word!;
      answer(r, 's1', false); // the actor passes: it comes back later
      expect(t(r).bowl).toEqual({ stage: 1, left: 3 });
      const seen = new Set([first]);
      for (let i = 0; i < 4; i++) {
        seen.add(t(r).word!);
        answer(r, 's1', true);
      }
      expect(seen.size).toBe(4); // every word, the passed one included, before the stage ended
      expect(t(r)).toMatchObject({ step: 'ready', guesser: 's2', bowl: { stage: 2, left: 4 }, scores: { s1: 4 } });
      start(r);
      const words = new Set<string>();
      timeout(r); // the word up goes back in the bowl
      expect(t(r).bowl).toEqual({ stage: 2, left: 4 });
      start(r);
      for (let i = 0; i < 4; i++) {
        words.add(t(r).word!);
        answer(r, 's3', true);
      }
      expect(words).toEqual(seen);
      expect(t(r).bowl!.stage).toBe(3);
      start(r);
      for (let i = 0; i < 4; i++) answer(r, t(r).guesser!, true);
      expect(t(r).step).toBe('over');
      expect(r.rs.winners).toEqual(['s1', 's3']);
    });
  });
});
