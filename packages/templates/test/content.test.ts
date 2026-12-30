import { GameDef } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { BUILTIN_CONTENT, BUILTIN_PACKS, CONTENT, type Content, type ContentGame, isContentGame, itemProblem, packsFor, resolveGame } from '../src';

const tod = (extra: Partial<Content[string]> = {}): Content => ({
  ...BUILTIN_CONTENT,
  friends: { id: 'friends', game: 'truth-or-dare', name: 'Friends', about: '', prompts: ['t1', 't2', 't3', 't4', 't5'], answers: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'], ...extra },
});

describe('content (database packs)', () => {
  it('every built-in item is valid for its game, so the database seed is too', () => {
    for (const p of BUILTIN_PACKS)
      for (const [kind, items] of [['prompt', p.prompts], ['answer', p.answers]] as const)
        for (const t of items) expect(itemProblem(p.game, kind, t), `${p.id}: ${t}`).toBeNull();
  });

  it('every content game names a built-in pack for its default options', () => {
    for (const id of Object.keys(CONTENT)) {
      expect(isContentGame(id)).toBe(true);
      expect(resolveGame(id, {}, 'online', BUILTIN_CONTENT).ok, id).toBe(true);
    }
    expect(packsFor('truth-or-dare').map((p) => p.id)).toEqual(['tod-couples', 'tod-singles']);
    expect(packsFor('fill-blank').map((p) => p.id)).not.toContain('fill-blank-shared');
  });

  it('a game built from the database carries its pack text; without it, the built-in pack and no text', () => {
    const r = resolveGame('truth-or-dare', { pack: 'friends' }, 'online', tod());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.def.deck).toMatchObject({ pack: 'friends', prompts: [1, 1, 1, 1, 1], answers: 6, text: { prompts: ['t1', 't2', 't3', 't4', 't5'] } });
    expect(GameDef.safeParse(r.def).success).toBe(true);
    const plain = resolveGame('truth-or-dare', {}, 'online');
    expect(plain.ok && plain.def.deck.base === 'text' && plain.def.deck.text).toBe(undefined);
  });

  it('nobody picked a pack and the usual one is off: the first that is on, never one that is too small', () => {
    const { 'tod-couples': _a, 'tod-singles': _b, ...rest } = tod();
    const small = { id: 'small', game: 'truth-or-dare', name: 'Small', about: '', prompts: ['t'], answers: ['d'] } as const;
    const r = resolveGame('truth-or-dare', {}, 'online', { small: { ...small, prompts: ['t'], answers: ['d'] }, ...rest });
    expect(r.ok && [r.options, r.def.deck.base === 'text' && r.def.deck.pack]).toEqual([{ mode: 'couples', pack: 'friends' }, 'friends']);
    const { family: _c, ...noFamily } = BUILTIN_CONTENT;
    expect(resolveGame('fill-blank', {}, 'online', noFamily)).toMatchObject({ ok: true, options: { pack: 'spicy' } });
    expect(resolveGame('fill-blank', { pack: 'family' }, 'online', noFamily)).toMatchObject({ ok: false, error: expect.stringMatching(/switched off/) });
  });

  it('refuses a pack that is switched off, too small, another game’s, or not loaded yet', () => {
    const { 'tod-couples': _gone, ...rest } = BUILTIN_CONTENT;
    expect(resolveGame('truth-or-dare', { pack: 'tod-couples' }, 'online', rest)).toMatchObject({ ok: false, error: expect.stringMatching(/switched off/) });
    expect(resolveGame('truth-or-dare', { pack: 'friends' }, 'online', tod({ answers: ['d1'] }))).toMatchObject({ ok: false, error: expect.stringMatching(/needs at least 5/) });
    expect(resolveGame('never-have-i-ever', { pack: 'friends' }, 'online', tod()).ok).toBe(false);
    expect(resolveGame('truth-or-dare', { pack: 'friends' }, 'online')).toMatchObject({ ok: false, error: expect.stringMatching(/Go online/) });
  });

  it('every content game builds a valid definition from a small custom pack', () => {
    const sample: Record<ContentGame, [string[], string[]]> = {
      'fill-blank': [['A ___.', 'B ___ and ___.', 'C?', 'D ___.', 'E ___.'], Array.from({ length: 28 }, (_, i) => `answer ${i}`)],
      'truth-or-dare': [['t1', 't2', 't3', 't4', 't5'], ['d1', 'd2', 'd3', 'd4', 'd5']],
      'never-have-i-ever': [['a', 'b', 'c', 'd', 'e'], []],
      'would-you-rather': [['a|b', 'c|d', 'e|f', 'g|h', 'i|j'], []],
      'hot-seat': [['a|b', 'c|d', 'e|f', 'g|h', 'i|j'], []],
      'most-likely-to': [['a', 'b', 'c', 'd', 'e'], []],
      forehead: [Array.from({ length: 10 }, (_, i) => `w${i}`), []],
      fishbowl: [Array.from({ length: 10 }, (_, i) => `w${i}`), []],
      'draw-guess': [Array.from({ length: 10 }, (_, i) => `w${i}`), []],
      charades: [Array.from({ length: 10 }, (_, i) => `w${i}`), []],
      'secret-word': [Array.from({ length: 10 }, (_, i) => `w${i}|x, y`), []],
      trivia: [Array.from({ length: 5 }, (_, i) => `q${i}|r|w|w|w`), []],
      imposter: [Array.from({ length: 10 }, (_, i) => `w${i}|c${i}`), []],
      'the-lobbyist': [Array.from({ length: 10 }, (_, i) => `q${i}?`), []],
      'name-place-animal-thing': [['A', 'B', 'C'], ['Name', 'Place', 'Animal', 'Thing']],
    };
    for (const [game, [prompts, answers]] of Object.entries(sample) as [ContentGame, [string[], string[]]][]) {
      const r = resolveGame(game, { pack: 'mine' }, 'online', { mine: { id: 'mine', game, name: 'Mine', about: '', prompts, answers } });
      expect(r.ok, game).toBe(true);
      if (r.ok) expect(GameDef.safeParse(r.def).error, game).toBeUndefined();
    }
  });
});
