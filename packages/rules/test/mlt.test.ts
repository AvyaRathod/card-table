import { redactRulesView, parseTextCard } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { NO_CLOCK, VOTE_SECONDS, allowedIntents, deadline, skipTurn, tally, viewOf } from '../src';
import { room } from './harness';

const PROMPTS = 6;
const mltDef = (rounds = 3) => ({
  schema: 1,
  id: 'most-likely-to',
  name: 'Most Likely To',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(PROMPTS).fill(1), answers: 1 },
  zones: [
    ...['box', 'questions', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
  ],
  setup: [{ move: { from: 'box', to: 'questions', count: PROMPTS } }, { shuffle: 'questions' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'mlt', rounds },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.mlt!;
const vote = (r: Room, seat: string, pick: string) => r.rule(seat, { type: 'target', seat: pick });

describe('Most Likely To (mlt pattern)', () => {
  it('puts a prompt up; votes stay secret until everyone has voted; the reveal shows every vote and scores the most-voted', () => {
    const r = room(mltDef(), 3, 1);
    expect(t(r)).toMatchObject({ step: 'vote', votes: {}, scores: {} });
    const prompt = t(r).prompt!;
    expect(parseTextCard(prompt)?.kind).toBe('P');

    expect(vote(r, 's1', 's2').ok).toBe(true);
    expect(vote(r, 's2', 's3').ok).toBe(true);
    // Before the reveal: who voted, never for whom; each phone sees only its own ballot.
    const v = viewOf(r.rs);
    expect(v.mlt).toMatchObject({ step: 'vote', voted: ['s1', 's2'], last: null });
    expect(redactRulesView(v, 's1').ballots).toEqual({ s1: 's2' });
    expect(redactRulesView(v, 's3').ballots).toEqual({});
    expect(JSON.stringify(v.mlt)).not.toContain('"s1":"s2"');

    expect(vote(r, 's3', 's2').ok).toBe(true);
    expect(viewOf(r.rs).mlt).toMatchObject({ step: 'reveal', voted: [], last: { prompt, votes: { s1: 's2', s2: 's3', s3: 's2' }, winners: ['s2'] }, scores: { s2: 1 } });
    expect(viewOf(r.rs).ballots).toEqual({});
  });

  it('refuses a self-vote, a vote for someone not playing, a second vote, and Next from anyone but the host', () => {
    const r = room(mltDef(), 3, 1);
    expect(vote(r, 's2', 's2')).toMatchObject({ ok: false, reason: 'vote for someone else' });
    expect(vote(r, 's2', 's9')).toMatchObject({ ok: false, reason: 'vote for a player in the game' });
    expect(vote(r, 's2', 's1').ok).toBe(true);
    expect(vote(r, 's2', 's3')).toMatchObject({ ok: false, reason: "you can't target now" });
    expect(t(r).votes).toEqual({ s2: 's1' });
    expect(r.rule('s1', { type: 'done' })).toMatchObject({ ok: false }); // not before the reveal
    vote(r, 's1', 's2');
    vote(r, 's3', 's1');
    expect(r.rule('s2', { type: 'done' })).toMatchObject({ ok: false });
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([{ type: 'done' }]);
  });

  it('ties are joint winners, each scoring a point', () => {
    const r = room(mltDef(), 3, 2);
    vote(r, 's1', 's2');
    vote(r, 's2', 's3');
    vote(r, 's3', 's1');
    expect(t(r).last!.winners.sort()).toEqual(['s1', 's2', 's3']);
    expect(t(r).scores).toEqual({ s1: 1, s2: 1, s3: 1 });
    expect(tally({})).toEqual([]);
  });

  it('the vote clock reveals whoever voted; nobody voting means nobody scores; the reveal waits for the host', () => {
    const r = room(mltDef(), 3, 1);
    expect(deadline(r.rs, null)).toEqual({ key: 'mlt:1:vote', seconds: VOTE_SECONDS });
    expect(deadline(r.rs, 45)).toEqual({ key: 'mlt:1:vote', seconds: 45 });
    vote(r, 's1', 's3');
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(t(r)).toMatchObject({ step: 'reveal', last: { votes: { s1: 's3' }, winners: ['s3'] } });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);

    r.rule('s1', { type: 'done' });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(t(r)).toMatchObject({ step: 'reveal', last: { votes: {}, winners: [] }, scores: { s3: 1 } });
  });

  it('plays the configured rounds, then the most rounds won takes the game', () => {
    const r = room(mltDef(2), 3, 1);
    for (const pick of ['s2', 's3']) {
      for (const s of ['s1', 's2', 's3']) vote(r, s, s === pick ? 's1' : pick);
      r.rule('s1', { type: 'done' });
    }
    expect(t(r).step).toBe('over');
    expect(r.rs.phase).toBe('over');
    expect(r.state.phase).toBe('ended');
    expect(t(r).scores).toEqual({ s2: 1, s3: 1 });
    expect(r.rs.winners).toEqual(['s2', 's3']);
  });

  it('deals prompts from the seeded shuffle with no repeats until the pack runs out, the same way every replay', () => {
    const prompts = (seed: number) => {
      const r = room(mltDef(PROMPTS * 2), 3, seed);
      const seen: string[] = [];
      for (let i = 0; i < PROMPTS * 2; i++) {
        seen.push(t(r).prompt!);
        r.take(skipTurn(r.def, r.state, r.rs));
        r.drain();
        r.rule('s1', { type: 'done' });
      }
      return seen;
    };
    const a = prompts(7);
    expect(new Set(a.slice(0, PROMPTS)).size).toBe(PROMPTS);
    expect(new Set(a.slice(PROMPTS)).size).toBe(PROMPTS);
    expect(prompts(7)).toEqual(a);
  });

  it('a player leaving takes their vote, and votes for them are cast again; the rest can still finish the round', () => {
    const r = room(mltDef(), 4, 1);
    vote(r, 's2', 's4');
    vote(r, 's3', 's1');
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(t(r).votes).toEqual({ s3: 's1' });
    vote(r, 's2', 's3');
    vote(r, 's1', 's3');
    expect(t(r)).toMatchObject({ step: 'reveal', last: { winners: ['s3'] } });
  });
});
