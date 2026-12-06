import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { HOTSEAT_SECONDS, NO_CLOCK, deadline, skipTurn, viewOf } from '../src';
import { room } from './harness';

const QUESTIONS = 6;
const hotDef = (rounds = 1) => ({
  schema: 1,
  id: 'hot-seat',
  name: 'Hot Seat',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(QUESTIONS).fill(1), answers: 1 },
  zones: [
    ...['box', 'questions', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
  ],
  setup: [{ move: { from: 'box', to: 'questions', count: QUESTIONS } }, { shuffle: 'questions' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'hotseat', rounds },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.hotseat!;
const pick = (r: Room, seat: string, first: boolean) => r.rule(seat, { type: 'answer', yes: first });
const timeout = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('Hot Seat (hotseat pattern)', () => {
  it('the hot seat picks and the others predict, all secret; the reveal scores each right prediction', () => {
    const r = room(hotDef(), 3, 1);
    expect(t(r)).toMatchObject({ step: 'answer', seat: 's1', turn: 1 });
    const prompt = t(r).prompt!;
    expect(prompt).toBeTruthy();
    pick(r, 's1', true);
    pick(r, 's2', true);
    const v = viewOf(r.rs);
    expect(v.hotseat).toMatchObject({ answered: ['s1', 's2'], last: null });
    expect(redactRulesView(v, 's1').choices).toEqual({ s1: true });
    expect(redactRulesView(v, 's3').choices).toEqual({});
    expect(pick(r, 's2', false)).toMatchObject({ ok: false }); // one pick each
    pick(r, 's3', false);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { seat: 's1', prompt, pick: true, guesses: { s2: true, s3: false }, right: ['s2'] }, scores: { s2: 1 } });
    expect(viewOf(r.rs).choices).toEqual({});
  });

  it('only the hot seat or the host moves on; turns go round the circle; the most right predictions wins', () => {
    const r = room(hotDef(1), 3, 1);
    const seats: string[] = [];
    for (let i = 0; i < 3; i++) {
      const hot = t(r).seat!;
      seats.push(hot);
      for (const s of ['s1', 's2', 's3']) pick(r, s, s === hot || s === 's3');
      const bystander = ['s2', 's3'].find((s) => s !== hot)!; // neither the hot seat nor the host (s1)
      expect(r.rule(bystander, { type: 'done' }).ok).toBe(false);
      expect(r.rule(hot, { type: 'done' }).ok).toBe(true);
    }
    expect(seats).toEqual(['s1', 's2', 's3']);
    expect(t(r).step).toBe('over');
    expect(t(r).scores).toEqual({ s3: 2 }); // s3 predicted the first choice and was right twice; nobody guessed s3's own pick
    expect(r.rs.winners).toEqual(['s3']);
  });

  it('the clock reveals whatever is in: no pick from the hot seat means nobody scores', () => {
    const r = room(hotDef(2), 3, 1);
    expect(deadline(r.rs, 30)).toEqual({ key: 'hotseat:1:answer', seconds: HOTSEAT_SECONDS });
    pick(r, 's2', true);
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'reveal', last: { pick: null, guesses: { s2: true }, right: [] }, scores: {} });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
    r.rule('s1', { type: 'done' });
    pick(r, 's2', false);
    pick(r, 's1', false);
    timeout(r);
    expect(t(r).last).toMatchObject({ seat: 's2', pick: false, right: ['s1'] });
  });

  it('the hot seat leaving mid-question passes the seat on; a predictor leaving lets the rest finish; under 2 ends it', () => {
    const r = room(hotDef(), 4, 1);
    pick(r, 's2', true);
    r.act('s1', { type: 'remove', seat: 's2' });
    pick(r, 's1', true);
    pick(r, 's3', true);
    pick(r, 's4', false);
    expect(t(r).last).toMatchObject({ seat: 's1', right: ['s3'] });
    r.rule('s1', { type: 'done' });
    expect(t(r).seat).toBe('s3');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(t(r)).toMatchObject({ step: 'answer', seat: 's4', last: { seat: 's1' } });
    r.act('s1', { type: 'remove', seat: 's4' });
    expect(t(r).step).toBe('over');
  });

  it('questions come from the seeded shuffle, the same every replay', () => {
    const run = (seed: number) => {
      const r = room(hotDef(2), 3, seed);
      const seen: string[] = [];
      for (let i = 0; i < 6; i++) {
        seen.push(t(r).prompt!);
        timeout(r);
        r.rule('s1', { type: 'done' });
      }
      return seen;
    };
    const a = run(5);
    expect(new Set(a).size).toBe(QUESTIONS);
    expect(run(5)).toEqual(a);
  });
});
