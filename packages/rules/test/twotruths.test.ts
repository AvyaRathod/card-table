import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { NO_CLOCK, TT_VOTE_SECONDS, deadline, skipTurn, viewOf } from '../src';
import { room } from './harness';

const ttDef = (seconds = 180) => ({
  schema: 1,
  id: 'two-truths',
  name: 'Two Truths and a Lie',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'two-truths', prompts: [1], answers: 1 },
  zones: [{ id: 'box', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'twotruths', seconds },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.twotruths!;
const write = (r: Room, seat: string, lie = 2, done = true) => {
  r.rule(seat, { type: 'write', answers: [`${seat} a`, `${seat} b`, `${seat} c`], lie });
  if (done) r.rule(seat, { type: 'done' });
};
const vote = (r: Room, seat: string, group: number) => r.rule(seat, { type: 'pick', group });
const timeout = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('Two Truths and a Lie (twotruths pattern)', () => {
  it('statements and the lie stay on their own phone; Done needs all three and a lie', () => {
    const r = room(ttDef(), 3, 1);
    expect(t(r).step).toBe('write');
    r.rule('s1', { type: 'write', answers: ['one', '', 'three'], lie: 0 });
    expect(r.rule('s1', { type: 'done' })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'write', answers: ['one', 'two', 'three'], lie: 3 })).toMatchObject({ ok: false });
    write(r, 's1', 0);
    const v = viewOf(r.rs);
    expect(v.twotruths).toMatchObject({ done: ['s1'], statements: [] });
    expect(redactRulesView(v, 's2').drafts).toEqual({});
    expect(redactRulesView(v, 's2').lies).toEqual({});
    expect(redactRulesView(v, 's1').lies).toEqual({ s1: 0 });
  });

  it('player by player: the others vote in secret, the reveal scores right votes and fooled players', () => {
    const r = room(ttDef(), 3, 1);
    write(r, 's1', 2);
    write(r, 's2', 0);
    write(r, 's3', 1);
    expect(t(r)).toMatchObject({ step: 'vote', subject: 's1', statements: ['s1 a', 's1 b', 's1 c'], queue: ['s2', 's3'] });
    expect(vote(r, 's1', 0)).toMatchObject({ ok: false }); // not on your own
    vote(r, 's2', 2);
    expect(viewOf(r.rs).twotruths).toMatchObject({ voted: ['s2'], last: null });
    vote(r, 's3', 0);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { seat: 's1', lie: 2, votes: { s2: 2, s3: 0 } }, scores: { s2: 1, s1: 1 } });
    expect(r.rule('s2', { type: 'done' })).toMatchObject({ ok: false }); // only the subject or the host
    r.rule('s1', { type: 'done' });
    expect(t(r)).toMatchObject({ step: 'vote', subject: 's2' });
    vote(r, 's1', 0);
    vote(r, 's3', 0);
    r.rule('s2', { type: 'done' });
    vote(r, 's1', 0);
    vote(r, 's2', 0);
    r.rule('s3', { type: 'done' });
    expect(t(r).step).toBe('over');
    expect(t(r).scores).toEqual({ s1: 2, s2: 1, s3: 3 }); // s3: right on s2's lie, then fooled both s1 and s2
    expect(r.rs.winners).toEqual(['s3']);
  });

  it('the clocks: writing ends with only complete players up; a vote ends with whatever is in', () => {
    const r = room(ttDef(120), 3, 1);
    expect(deadline(r.rs, 30)).toEqual({ key: 'twotruths:write', seconds: 120 });
    write(r, 's1');
    write(r, 's2', 1, false); // written, not tapped Done: still counts
    r.rule('s3', { type: 'write', answers: ['only one'] });
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'vote', subject: 's1', queue: ['s2'] });
    expect(deadline(r.rs, 30)).toEqual({ key: 'twotruths:1:vote', seconds: TT_VOTE_SECONDS });
    vote(r, 's2', 2);
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { votes: { s2: 2 } }, scores: { s2: 1 } });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
  });

  it('the subject leaving mid-vote moves on; a voter leaving lets the rest finish; under 2 ends it', () => {
    const r = room(ttDef(), 4, 1);
    for (const s of ['s1', 's2', 's3', 's4']) write(r, s);
    vote(r, 's2', 2);
    r.act('s1', { type: 'remove', seat: 's2' });
    vote(r, 's3', 2);
    vote(r, 's4', 2);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { seat: 's1', votes: { s3: 2, s4: 2 } } });
    r.rule('s1', { type: 'done' });
    expect(t(r).subject).toBe('s3');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(t(r)).toMatchObject({ step: 'vote', subject: 's4' });
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(t(r).step).toBe('over');
  });
});
