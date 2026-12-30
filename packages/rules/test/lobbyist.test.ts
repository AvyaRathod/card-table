import { engine } from '@cardtable/engine';
import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { DEAD_SECONDS, NO_CLOCK, VOTE_SECONDS, allowedIntents, deadline, skipTurn, viewOf } from '../src';
import { room } from './harness';

const def = (rounds = 2, prompts = 6) => ({
  schema: 1,
  id: 'the-lobbyist',
  name: 'The Lobbyist',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(prompts).fill(1), answers: 20 },
  zones: [
    ...['box', 'questions', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
  ],
  setup: [{ move: { from: 'box', to: 'questions', count: prompts } }, { shuffle: 'questions' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'lobbyist', rounds, seconds: 120 },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.lobbyist!;
const seats = (r: Room) => r.state.seats.map((s) => s.id);
const say = (r: Room, seat: string, yes: boolean) => r.rule(seat, { type: 'answer', yes });
const vote = (r: Room, seat: string, pick: string) => r.rule(seat, { type: 'target', seat: pick });
const done = (r: Room) => r.rule('s1', { type: 'done' });
const leave = (r: Room, seat: string) => r.act('s1', { type: 'remove', seat });
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
/** Everyone answers: s1 Yes, the others No. */
const split = (r: Room) => seats(r).forEach((s) => say(r, s, s === 's1'));
/** To the vote; returns the Lobbyist and the others. */
const toVote = (r: Room) => {
  split(r);
  done(r);
  const lob = t(r).lobbyist!;
  return { lob, rest: seats(r).filter((s) => s !== lob) };
};

describe('The Lobbyist (lobbyist pattern)', () => {
  it('plays a whole game: answers, one Lobbyist arguing the other side, a vote, the reveal, points, the winner', () => {
    const r = room(def(2), 4, 1);
    for (const round of [1, 2]) {
      expect(r.rs.round).toBe(round);
      expect(t(r)).toMatchObject({ step: 'answer', answers: {} });
      split(r);
      expect(t(r).step).toBe('talk');
      const lob = t(r).lobbyist!;
      const sides = viewOf(r.rs).sides!;
      for (const s of seats(r)) expect(sides[s], s).toBe(s === lob ? s !== 's1' : s === 's1');
      expect(r.rule('s2', { type: 'done' }).ok).toBe(false); // only the host ends the debate
      done(r);
      const [a, b, c] = seats(r).filter((s) => s !== lob) as [string, string, string];
      vote(r, a, lob);
      vote(r, b, lob);
      vote(r, c, a);
      vote(r, lob, a);
      // Two votes each: a tie, so the Lobbyist got away, and those who were right still score.
      expect(t(r)).toMatchObject({ step: 'reveal', last: { seat: lob, caught: false, points: { [a]: 1, [b]: 1, [lob]: 2 } } });
      expect(t(r).last!.answers).toEqual({ s1: true, s2: false, s3: false, s4: false });
      expect(r.rule('s2', { type: 'done' }).ok).toBe(false);
      done(r);
    }
    expect(t(r).step).toBe('over');
    expect(r.state.phase).toBe('ended');
    const best = Math.max(...Object.values(t(r).scores));
    expect(r.rs.winners).toEqual(seats(r).filter((s) => t(r).scores[s] === best));
    expect(Object.values(t(r).scores).reduce((n, x) => n + x, 0)).toBe(8);
  });

  it('caught with strictly the most votes: a point to each who was right, none to the Lobbyist', () => {
    const r = room(def(), 4, 2);
    const { lob, rest } = toVote(r);
    rest.forEach((s) => vote(r, s, lob));
    vote(r, lob, rest[0]!);
    expect(t(r).last).toMatchObject({ caught: true, points: Object.fromEntries(rest.map((s) => [s, 1])) });
    expect(t(r).scores[lob]).toBeUndefined();
  });

  it('joint winners share the game', () => {
    const r = room(def(1), 3, 1);
    const { lob, rest } = toVote(r);
    rest.forEach((s) => vote(r, s, lob));
    vote(r, lob, rest[0]!);
    done(r);
    expect(r.rs.winners).toEqual(rest);
  });

  it('no self-votes, second answers, second votes or votes for someone not playing', () => {
    const r = room(def(), 3, 1);
    expect(say(r, 's2', true).ok).toBe(true);
    expect(say(r, 's2', false).ok).toBe(false);
    expect(t(r).answers).toEqual({ s2: true });
    say(r, 's1', true);
    say(r, 's3', false);
    expect(vote(r, 's1', 's2').ok).toBe(false); // still talking
    done(r);
    expect(vote(r, 's1', 's1')).toMatchObject({ ok: false, reason: 'vote for someone else' });
    expect(vote(r, 's1', 's9')).toMatchObject({ ok: false, reason: 'vote for a player in the game' });
    expect(vote(r, 's1', 's2').ok).toBe(true);
    expect(vote(r, 's1', 's3').ok).toBe(false);
  });

  it('all the same answer: no Lobbyist, a new question, no round used, however often and past the end of the deck', () => {
    const r = room(def(1, 3), 3, 1);
    const asked: string[] = [];
    for (let i = 0; i < 10; i++) {
      asked.push(t(r).prompt!);
      seats(r).forEach((s) => say(r, s, i % 2 === 0));
      expect(t(r)).toMatchObject({ step: 'dead', dead: i % 2 ? 'no' : 'yes', lobbyist: null, turn: i + 1 });
      expect(deadline(r.rs, null).seconds).toBe(DEAD_SECONDS);
      expect(viewOf(r.rs).sides).toEqual({});
      if (i % 3) timeUp(r);
      else done(r);
      expect(r.rs.round).toBe(1);
    }
    expect(new Set(asked.slice(0, 3)).size).toBe(3);
    toVote(r);
    timeUp(r);
    done(r);
    expect(t(r).step).toBe('over');
  });

  it('draws the Lobbyist evenly, from the seeded shuffle', () => {
    const pick = (seed: number) => {
      const r = room(def(), 3, seed);
      split(r);
      return t(r).lobbyist!;
    };
    const n: Record<string, number> = {};
    for (let seed = 1; seed <= 600; seed++) n[pick(seed)] = (n[pick(seed)] ?? 0) + 1;
    for (const s of ['s1', 's2', 's3']) expect(n[s], JSON.stringify(n)).toBeGreaterThan(150);
    expect(pick(7)).toBe(pick(7));
  });

  it('clocks: a missing phone never holds the game up', () => {
    const r = room(def(), 4, 1);
    expect(deadline(r.rs, 30)).toEqual({ key: 'lobbyist:1:answer', seconds: VOTE_SECONDS });
    say(r, 's1', true);
    say(r, 's2', false);
    timeUp(r);
    // Only those who answered have a side, and only they can be the Lobbyist.
    expect(t(r).step).toBe('talk');
    expect(['s1', 's2']).toContain(t(r).lobbyist);
    expect(Object.keys(viewOf(r.rs).sides!)).toEqual(['s1', 's2']);
    expect(deadline(r.rs, null)).toEqual({ key: 'lobbyist:1:talk', seconds: 120 });
    timeUp(r);
    expect(deadline(r.rs, null)).toEqual({ key: 'lobbyist:1:vote', seconds: VOTE_SECONDS });
    const lob = t(r).lobbyist!;
    timeUp(r); // nobody voted: the Lobbyist got away
    expect(t(r)).toMatchObject({ step: 'reveal', last: { caught: false, points: { [lob]: 2 } } });
    expect(deadline(r.rs, null)).toEqual(NO_CLOCK);
    done(r);
    // Nobody answers: it waits for the host instead of running through the deck in an empty room.
    timeUp(r);
    expect(t(r)).toMatchObject({ step: 'dead', dead: 'none' });
    expect(deadline(r.rs, null)).toEqual(NO_CLOCK);
    timeUp(r);
    expect(t(r).step).toBe('dead');
    done(r);
    expect(t(r)).toMatchObject({ step: 'answer', turn: 3 });
    expect(r.rs.round).toBe(2);
  });

  it('a player leaving while answering, debating or voting: the rest carry on', () => {
    const r = room(def(), 5, 1);
    for (const s of ['s1', 's2', 's3', 's4']) say(r, s, s === 's1');
    leave(r, 's5'); // the last one out: everyone left has answered
    expect(t(r).step).toBe('talk');

    const q = room(def(), 5, 3);
    split(q);
    const lob = t(q).lobbyist!;
    const [a, b] = seats(q).filter((s) => s !== lob && s !== 's1') as [string, string];
    leave(q, a);
    expect(t(q)).toMatchObject({ step: 'talk', lobbyist: lob });
    expect(t(q).answers[a]).toBeUndefined();
    done(q);
    const left = seats(q);
    for (const s of left) if (s !== b) vote(q, s, b);
    leave(q, b); // every vote was for them: all cast again
    expect(t(q)).toMatchObject({ step: 'vote', votes: {}, lobbyist: lob });
    for (const s of seats(q)) vote(q, s, s === lob ? seats(q).find((x) => x !== lob)! : lob);
    expect(t(q)).toMatchObject({ step: 'reveal', last: { caught: true } });
  });

  it('the Lobbyist leaving drops the question without using the round or scoring', () => {
    for (const step of ['talk', 'vote'] as const) {
      const seed = Array.from({ length: 30 }, (_, i) => i + 1).find((n) => { const x = room(def(), 4, n); split(x); return t(x).lobbyist !== 's1'; })!;
      const r = room(def(), 4, seed);
      split(r);
      if (step === 'vote') (done(r), vote(r, 's1', t(r).lobbyist!));
      leave(r, t(r).lobbyist!);
      expect(t(r)).toMatchObject({ step: 'dead', dead: 'left', scores: {}, lobbyist: null, last: null });
      timeUp(r);
      expect(t(r)).toMatchObject({ step: 'answer', turn: 2 });
      expect(r.rs.round).toBe(1);
    }
  });

  it('fewer than 3 left: the game ends on the points so far; at a reveal, once the host moves on', () => {
    for (const at of ['answer', 'talk', 'vote'] as const) {
      const r = room(def(), 3, 1);
      if (at !== 'answer') split(r);
      if (at === 'vote') done(r);
      leave(r, 's3');
      expect(t(r), at).toMatchObject({ step: 'over', lobbyist: null, answers: {}, votes: {} });
      expect(r.state.phase).toBe('ended');
    }
    const r = room(def(), 3, 1);
    toVote(r);
    timeUp(r);
    leave(r, 's3');
    expect(t(r).step).toBe('reveal');
    done(r);
    expect(t(r).step).toBe('over');
  });

  it('secrecy: before the reveal no phone gets another player’s answer, side or vote, or who the Lobbyist is, in its state or its events', () => {
    const r = room(def(), 4, 5);
    const all = seats(r);
    let seen = r.events.length;
    /** What `seat` is sent now: its state, and the rules view as the room's `rules` event carries it. */
    const check = () => {
      const view = viewOf(r.rs);
      for (const s of all) {
        const mine = redactRulesView(view, s)!;
        const state = engine.redactState({ ...r.state, rules: view }, s);
        const event = engine.redactEvent({ kind: 'rules', view, seq: 1, at: 0, actor: null }, s, r.state);
        expect(state.rules).toEqual(mine);
        expect(event.kind === 'rules' && event.view).toEqual(mine);
        for (const rec of [mine.choices, mine.sides, mine.ballots]) expect(Object.keys(rec ?? {}).filter((x) => x !== s)).toEqual([]);
        // The public part has no field for any of it, and is the same on every phone.
        expect(mine.lobbyist).toEqual(view.lobbyist);
        expect(Object.keys(mine.lobbyist!).sort()).toEqual(['answered', 'dead', 'last', 'prompt', 'rounds', 'scores', 'seconds', 'step', 'turn', 'voted']);
        expect(mine.lobbyist!.last).toBeNull();
        // The shuffle that draws the Lobbyist reaches phones face down.
        for (const e of r.events.slice(seen)) {
          const got = engine.redactEvent(e, s, r.state);
          if (got.kind === 'shuffled') expect(got.cards.every((c) => 'hidden' in c)).toBe(true);
        }
      }
      expect(r.log).toEqual([]);
      seen = r.events.length;
    };
    for (const s of all) (check(), say(r, s, s === 's1'));
    expect(r.events.some((e) => e.kind === 'shuffled' && e.zone.zone === 'box')).toBe(true);
    seen = 0;
    check();
    // A refusal is worded the same for the Lobbyist as for anyone.
    expect(new Set(all.filter((s) => s !== 's1').map((s) => JSON.stringify([r.rule(s, { type: 'done' }), allowedIntents(r.def, r.state, r.rs, s)]))).size).toBe(1);
    done(r);
    const lob = t(r).lobbyist!;
    for (const s of all) (check(), vote(r, s, s === lob ? all.find((x) => x !== lob)! : lob));
    expect(viewOf(r.rs)).toMatchObject({ lobbyist: { step: 'reveal', last: { seat: lob } }, choices: {}, sides: {}, ballots: {} });
  });
});
