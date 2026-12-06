import { parseTextCard, redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { NO_CLOCK, deadline, normalAnswer, npatPoints, skipTurn, viewOf } from '../src';
import { room } from './harness';

const LETTERS = 'ABC';
const CATS = 4;
const npatDef = (rounds = 2, pick = CATS) => ({
  schema: 1,
  id: 'name-place-animal-thing',
  name: 'Name Place Animal Thing',
  players: { min: 2, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(LETTERS.length).fill(1), answers: CATS },
  zones: ['box', 'letters', 'usedLetters', 'letter', 'cats', 'usedCats', 'round'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'all', perms: {} })),
  setup: [
    { move: { from: 'box', to: 'letters', count: LETTERS.length } },
    { move: { from: 'box', to: 'cats', count: CATS } },
    { shuffle: 'letters' },
  ],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'npat', rounds, seconds: 90, pick, letters: LETTERS },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.npat!;
const letter = (r: Room) => LETTERS[parseTextCard(t(r).letter!)!.n]!;
const write = (r: Room, seat: string, answers: string[]) => r.rule(seat, { type: 'write', answers });
const done = (r: Room, seat: string) => r.rule(seat, { type: 'done' });
/** Answers that all start with the round's letter. */
const good = (r: Room, words: string[]) => words.map((w) => `${letter(r)}${w}`);

describe('Name Place Animal Thing (npat pattern)', () => {
  it('a letter and the categories go up in deck order; answers stay on their own phone until the round ends', () => {
    const r = room(npatDef(), 3, 1);
    expect(t(r)).toMatchObject({ step: 'write', done: [] });
    expect(LETTERS).toContain(letter(r));
    expect(t(r).cats.map((c) => parseTextCard(c)!.n)).toEqual([0, 1, 2, 3]);
    expect(write(r, 's1', good(r, ['nu', 'ra'])).ok).toBe(true);
    expect(done(r, 's1').ok).toBe(true);
    const v = viewOf(r.rs);
    expect(v.npat).toMatchObject({ done: ['s1'], last: null });
    expect(redactRulesView(v, 's1').drafts).toEqual({ s1: good(r, ['nu', 'ra']) });
    expect(redactRulesView(v, 's2').drafts).toEqual({});
    expect(JSON.stringify(v.npat)).not.toContain(good(r, ['nu'])[0]!);
    expect(write(r, 's1', good(r, ['nu', 'ra', 'x'])).ok).toBe(true); // can still edit after Done
  });

  it('scoring: unique 10, shared 5 (case, spaces and "the" ignored), wrong letter or empty 0', () => {
    const r = room(npatDef(), 3, 1);
    const L = letter(r);
    write(r, 's1', [`${L}ina`, `${L}ome`, '', `${L}ox`]);
    write(r, 's2', [`  ${L.toLowerCase()}INA `, 'Zzz', `${L}at`, `the ${L}ox`]);
    write(r, 's3', [`${L}eena`]);
    ['s1', 's2', 's3'].forEach((s) => done(r, s));
    expect(t(r).step).toBe('review');
    expect(t(r).last!.points).toEqual({ s1: [5, 10, 0, 5], s2: [5, 0, 10, 5], s3: [10, 0, 0, 0] });
    expect(t(r).last!.answers.s3).toEqual([`${L}eena`, '', '', '']);
    expect(viewOf(r.rs).drafts).toEqual({});
    expect(normalAnswer('  The  Big Apple ')).toBe('big apple');
  });

  it('flags: more than half of the others makes an answer 0 (and no longer shared); flag again to undo; not your own', () => {
    const r = room(npatDef(), 3, 1);
    const L = letter(r);
    write(r, 's1', [`${L}aaa`]);
    write(r, 's2', [`${L}aaa`]);
    ['s1', 's2', 's3'].forEach((s) => done(r, s));
    const flag = (by: string) => r.rule(by, { type: 'flag', seat: 's2', item: 0 });
    expect(r.rule('s2', { type: 'flag', seat: 's2', item: 0 })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'flag', seat: 's3', item: 0 })).toMatchObject({ ok: false, reason: 'there is no answer there to flag' });
    flag('s3'); // 1 of 2 others: not more than half
    expect(t(r).last!.points.s2![0]).toBe(5);
    flag('s1');
    expect(t(r).last!.points).toMatchObject({ s1: [10, 0, 0, 0], s2: [0, 0, 0, 0] });
    flag('s1');
    expect(t(r).last!.points.s2![0]).toBe(5);
    expect(t(r).last!.flags.s2![0]).toEqual(['s3']);
  });

  it('the clock ends writing with whatever was saved; host-only Next banks the points; the most points wins', () => {
    const r = room(npatDef(2), 2, 1);
    expect(deadline(r.rs, null)).toEqual({ key: 'npat:1:write', seconds: 90 });
    write(r, 's2', good(r, ['x']));
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(t(r)).toMatchObject({ step: 'review', last: { points: { s1: [0, 0, 0, 0], s2: [10, 0, 0, 0] } } });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
    expect(done(r, 's2')).toMatchObject({ ok: false });
    const first = t(r).letter;
    done(r, 's1');
    expect(t(r)).toMatchObject({ step: 'write', scores: { s2: 10 } });
    expect(t(r).letter).not.toBe(first);
    write(r, 's1', good(r, ['a', 'b']));
    done(r, 's1');
    done(r, 's2');
    done(r, 's1');
    expect(t(r)).toMatchObject({ step: 'over', scores: { s1: 20, s2: 10 } });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });

  it('a player leaving: their answers go, the rest can finish; under 2 players ends the game with the round banked', () => {
    const r = room(npatDef(3), 3, 1);
    write(r, 's1', good(r, ['a']));
    done(r, 's1');
    done(r, 's2');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(t(r).step).toBe('review');
    expect(Object.keys(t(r).last!.answers)).toEqual(['s1', 's2']);
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(t(r)).toMatchObject({ step: 'over', scores: { s1: 10 } });
  });

  it('Categories: pick 2 of the categories per round; letters and categories come the same way every replay', () => {
    const run = (seed: number) => {
      const r = room(npatDef(3, 2), 2, seed);
      const seen: string[] = [];
      for (let i = 0; i < 3; i++) {
        expect(t(r).cats).toHaveLength(2);
        seen.push(`${letter(r)}:${t(r).cats.join(',')}`);
        done(r, 's1');
        done(r, 's2');
        if (i < 2) done(r, 's1');
      }
      return seen;
    };
    const a = run(4);
    expect(new Set(a.map((x) => x[0])).size).toBe(3); // no letter twice until the deck runs out
    expect(run(4)).toEqual(a);
  });

  it('npatPoints is pure: answers from players not counted still score against each other', () => {
    expect(npatPoints({ cats: ['A0#0'], answers: { a: ['Bob'], b: ['bob'] }, flags: {} }, 'B', 2)).toEqual({ a: [5], b: [5] });
  });
});
