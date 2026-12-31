import { describe, expect, it } from 'vitest';
import { redactRulesView } from '@cardtable/schema';
import { deadline, skipTurn, viewOf } from '../src';
import { guessed, imposterCounts } from '../src/patterns/imposter';
import { room } from './harness';

describe('imposter', () => {
  it('keeps civilians in the majority', () => {
    expect(imposterCounts(3, { imposters: 2, white: 0 })).toEqual({ imposters: 1, white: 0 });
    // Mr. White is the mode: a small group keeps him and drops the Imposter.
    expect(imposterCounts(4, { imposters: 1, white: 1 })).toEqual({ imposters: 0, white: 1 });
    expect(imposterCounts(6, { imposters: 1, white: 1 })).toEqual({ imposters: 1, white: 1 });
    expect(imposterCounts(5, { imposters: 0, white: 0 })).toEqual({ imposters: 1, white: 0 });
  });
  it('forgives a plural or one slip in Mr. White’s guess', () => {
    expect(guessed(' Mangoes', 'Mango')).toBe(true);
    expect(guessed('gitar', 'Guitar')).toBe(true);
    expect(guessed('sun', 'Sky')).toBe(false);
    expect(guessed('cat', 'Cap')).toBe(false);
    expect(guessed('', 'Sky')).toBe(false);
  });
});

const def = {
  schema: 1,
  id: 'imposter',
  name: 'Imposter',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: [1, 1, 1], answers: 20, text: { prompts: ['Sky|Looking up', 'Tea|Hot drink', 'Dog|Pet'], answers: Array(20).fill('r') } },
  zones: ['box', 'words', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
  setup: [{ move: { from: 'box', to: 'words', count: 3 } }, { shuffle: 'words' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'imposter', imposters: 1, white: 1, rounds: 2, seconds: 180 },
  counters: [],
};
const start = (turn = {}, players = 6) => {
  const r = room({ ...def, turn: { ...def.turn, ...turn } }, players, 3);
  for (const s of r.rs.imposter!.alive) r.rule(s, { type: 'done' });
  const t = () => r.rs.imposter!;
  const who = (role: string) => Object.keys(t().roles).filter((s) => t().roles[s] === role);
  return { r, t, who };
};

describe('imposter round', () => {
  it('sends each phone its own card only, and no roles before the round is won', () => {
    const { r, t, who } = start();
    const v = viewOf(r.rs);
    expect(t().step).toBe('talk');
    expect(redactRulesView(v, who('white')[0]!).imposterMine).toEqual({ [who('white')[0]!]: { role: 'white', word: null, hint: null } });
    expect(redactRulesView(v, who('imposter')[0]!).imposterMine).toEqual({ [who('imposter')[0]!]: { role: 'imposter', word: null, hint: t().words!.hint } });
    expect(redactRulesView(v, who('civilian')[0]!).imposterMine).toEqual({ [who('civilian')[0]!]: { role: 'civilian', word: t().words!.word, hint: null } });
    expect(JSON.stringify(v.imposter)).not.toContain(t().words!.word);
    expect(JSON.stringify(v.imposter)).not.toContain(t().words!.hint);
    expect(JSON.stringify(v.imposter)).not.toContain('civilian');
  });

  it('classic: hints can be off, and catching the only Imposter ends the round', () => {
    const { r, t, who } = start({ white: 0, hints: false }, 4);
    const fake = who('imposter')[0]!;
    expect(viewOf(r.rs).imposterMine![fake]).toEqual({ role: 'imposter', word: null, hint: null });
    r.rule('s1', { type: 'target', seat: fake });
    expect(t()).toMatchObject({ step: 'result', result: { winner: 'civilians' } });
  });

  it('classic: the Imposter wins once one civilian is left', () => {
    const { r, t, who } = start({ white: 0 }, 4);
    const [a, b] = who('civilian');
    r.rule('s1', { type: 'target', seat: a! });
    expect(t().step).toBe('out');
    r.rule('s1', { type: 'done' });
    r.rule('s1', { type: 'target', seat: b! });
    expect(t()).toMatchObject({ result: { winner: 'hidden' }, scores: { [who('imposter')[0]!]: 10 } });
  });

  it('plays on past the Imposter until Mr. White has had a guess, then scores the civilians', () => {
    const { r, t, who } = start();
    const [white, fake] = [who('white')[0]!, who('imposter')[0]!];
    expect(r.rule('s1', { type: 'target', seat: fake }).ok).toBe(true);
    expect(t().step).toBe('out');
    r.rule('s1', { type: 'done' });
    r.rule('s1', { type: 'target', seat: white });
    expect(t().step).toBe('guess');
    r.rule(white, { type: 'write', answers: ['nonsense'] });
    expect(t().result).toMatchObject({ winner: 'civilians' });
    for (const s of who('civilian')) expect(t().scores[s]).toBe(5);
    expect(t().scores[fake]).toBeUndefined();
    r.rule('s1', { type: 'done' });
    expect(t()).toMatchObject({ round: 2, step: 'look', result: null, out: [] });
  });

  it('gives Mr. White the round for the right word', () => {
    const { r, t, who } = start();
    const white = who('white')[0]!;
    r.rule('s1', { type: 'target', seat: white });
    r.rule(white, { type: 'write', answers: [t().words!.word.toUpperCase()] });
    expect(t().result).toMatchObject({ winner: 'white' });
    expect(t().scores).toEqual({ [white]: 10 });
  });

  it('opens the vote when the clock runs out, and survives a removal', () => {
    const { r, t, who } = start();
    expect(deadline(r.rs, null).seconds).toBe(180);
    r.take(skipTurn(r.def, r.state, r.rs));
    expect(t().step).toBe('vote');
    const gone = who('civilian').find((s) => s !== 's1')!;
    r.act('s1', { type: 'remove', seat: gone });
    expect(t().alive).not.toContain(gone);
    expect(t().out).toEqual([{ seat: gone, role: 'civilian' }]);
  });
});
