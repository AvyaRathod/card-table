import { describe, expect, it } from 'vitest';
import { NO_CLOCK, deadline, skipTurn, triviaRight, viewOf } from '../src';
import { room } from './harness';

const Q = 6;
const triviaDef = (rounds = 3, seconds = 20) => ({
  schema: 1,
  id: 'trivia',
  name: 'Team Trivia',
  players: { min: 2, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(Q).fill(1), answers: 1 },
  zones: [
    ...['box', 'questions', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
  ],
  setup: [{ move: { from: 'box', to: 'questions', count: Q } }, { shuffle: 'questions' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'trivia', rounds, seconds },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.trivia!;
const pick = (r: Room, seat: string, group: number) => r.rule(seat, { type: 'pick', group });
const timeout = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('Team Trivia (trivia pattern)', () => {
  it('picks stay secret until all are in; the reveal scores the right pick', () => {
    const r = room(triviaDef(), 3, 1);
    const right = triviaRight(t(r).prompt!);
    pick(r, 's1', right);
    expect(viewOf(r.rs).trivia).toMatchObject({ answered: ['s1'], last: null });
    expect(JSON.stringify(viewOf(r.rs))).not.toContain(`"s1":${right}`);
    expect(pick(r, 's1', (right + 1) % 4)).toMatchObject({ ok: true }); // can be changed until all are in
    pick(r, 's1', right);
    expect(pick(r, 's2', 4)).toMatchObject({ ok: false });
    pick(r, 's2', (right + 1) % 4);
    pick(r, 's3', right);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { right, picks: { s1: right, s3: right } }, scores: { s1: 1, s3: 1 } });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
  });

  it('only the host moves on; after `rounds` questions the most right answers wins', () => {
    const r = room(triviaDef(2), 2, 1);
    pick(r, 's1', triviaRight(t(r).prompt!));
    pick(r, 's2', (triviaRight(t(r).prompt!) + 1) % 4);
    expect(r.rule('s2', { type: 'done' })).toMatchObject({ ok: false });
    r.rule('s1', { type: 'done' });
    expect(t(r)).toMatchObject({ step: 'answer', turn: 2 });
    timeout(r);
    r.rule('s1', { type: 'done' });
    expect(t(r).step).toBe('over');
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('the clock reveals whatever is in; a player leaving lets the rest finish; a new question each time', () => {
    const r = room(triviaDef(5, 15), 3, 1);
    expect(deadline(r.rs, 30)).toEqual({ key: 'trivia:1:answer', seconds: 15 });
    const seen = [t(r).prompt];
    pick(r, 's1', 0);
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { picks: { s1: 0 } } });
    r.rule('s1', { type: 'done' });
    seen.push(t(r).prompt);
    pick(r, 's1', 0);
    pick(r, 's2', 0);
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(t(r).step).toBe('reveal');
    expect(new Set(seen).size).toBe(2);
  });
});
