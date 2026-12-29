import { describe, expect, it } from 'vitest';
import { redactRulesView } from '@cardtable/schema';
import { deadline, skipTurn, viewOf } from '../src';
import { guessed, imposterCounts } from '../src/patterns/imposter';
import { room } from './harness';

describe('imposter', () => {
  it('keeps civilians in the majority', () => {
    expect(imposterCounts(3, { imposters: 2, white: 1 })).toEqual({ imposters: 1, white: 0 });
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
  deck: { base: 'text', pack: 'test', prompts: [1, 1, 1], answers: 20, text: { prompts: ['Sky|Blue', 'Tea|Coffee', 'Dog|Wolf'], answers: Array(20).fill('r') } },
  zones: ['box', 'words', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
  setup: [{ move: { from: 'box', to: 'words', count: 3 } }, { shuffle: 'words' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'imposter', imposters: 1, white: 1, rounds: 2, seconds: 180 },
  counters: [],
};
const start = () => {
  const r = room(def, 6, 3);
  for (const s of r.rs.imposter!.alive) r.rule(s, { type: 'done' });
  const t = () => r.rs.imposter!;
  const who = (role: string) => Object.keys(t().roles).filter((s) => t().roles[s] === role);
  return { r, t, who };
};

describe('imposter round', () => {
  it('sends each phone its own word only, and no roles before the round is won', () => {
    const { r, t, who } = start();
    const v = viewOf(r.rs);
    expect(t().step).toBe('talk');
    expect(redactRulesView(v, who('white')[0]!).imposterMine).toEqual({ [who('white')[0]!]: { word: null } });
    expect(redactRulesView(v, who('imposter')[0]!).imposterMine).toEqual({ [who('imposter')[0]!]: { word: t().words!.other } });
    expect(JSON.stringify(v.imposter)).not.toContain(t().words!.word);
    expect(JSON.stringify(v.imposter)).not.toContain('civilian');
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
