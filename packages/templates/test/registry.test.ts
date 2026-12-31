import { GameDef } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ALL_GAMES, GAMES, LAST_CARD, type LinkParams, defineGame, findGame, gameOfDef, HELP, linkOptions, optionsParam, packFor, resolveGame, rulesFor } from '../src';

/** Query parameters (this package has no DOM or Node types). */
const q = (all: Record<string, string>): LinkParams => ({ has: (k) => k in all, get: (k) => all[k] ?? null });

function ok<T extends object>(r: ({ ok: true } & T) | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r;
}
/** Every definition a game can produce: defaults, each variation, each alias. */
const defsOf = (id: string) => {
  const g = findGame(id)!.game;
  const variants = g.variants.map((v) => ok(resolveGame(g.id, { variant: v.id }, g.online ? 'online' : 'local')).def);
  return [g.def, ...variants];
};

describe('game registry', () => {
  it('has one registration per game, unique ids, and its default definition parses and belongs to it', () => {
    const ids = ALL_GAMES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['scat', 'bluff', 'cabo', 'kaali-teeri', 'elevens', 'judgement', 'hearts', 'spades', 'go-boom', 'german-whist', 'speed', 'golf', 'ten-rush', 'land-grab', 'land-grab-cut-throat', 'four-in-a-row', 'goose', 'bagh-chal', 'reversi', 'latrunculi', 'sea-battle', 'kriegsspiel', 'who-is-it', 'mansion-of-happiness', 'same-same', LAST_CARD, 'fill-blank', 'truth-or-dare', 'never-have-i-ever', 'would-you-rather', 'forehead', 'charades', 'secret-word', 'fishbowl', 'draw-guess', 'name-place-animal-thing', 'hot-seat', 'two-truths', 'trivia', 'most-likely-to', 'imposter', 'the-lobbyist', 'mafia', 'housie', 'klondike']);
    for (const g of ALL_GAMES) {
      expect(GameDef.parse(g.def)).toEqual(g.def);
      expect(g.def.id, g.id).toBe(g.id);
      expect(gameOfDef(g.def.id)).toBe(g);
      expect(g.pitch && g.name, g.id).toBeTruthy();
      expect(g.online || g.local, `${g.id} is playable somewhere`).toBe(true);
    }
  });

  it('every definition a game can produce is declared, parses, and has help naming every zone', () => {
    for (const g of ALL_GAMES)
      for (const def of defsOf(g.id)) {
        expect(GameDef.safeParse(def).success, def.id).toBe(true);
        expect(g.defIds, `${g.id} declares ${def.id}`).toContain(def.id);
        expect(gameOfDef(def.id)).toBe(g);
        const h = rulesFor(def)!;
        expect(h.summary && h.goal && h.onYourTurn.length && h.winning.length, def.id).toBeTruthy();
        for (const z of def.zones) expect(h.zones[z.id]?.name, `${def.id}.${z.id}`).toBeTruthy();
      }
  });

  it('every zone an instruction sheet names exists in a definition that uses the sheet', () => {
    const zonesBySheet = new Map<NonNullable<ReturnType<typeof rulesFor>>, Set<string>>();
    for (const g of ALL_GAMES)
      for (const def of defsOf(g.id)) {
        const h = rulesFor(def)!;
        const known = zonesBySheet.get(h) ?? new Set<string>();
        for (const z of def.zones) known.add(z.id);
        zonesBySheet.set(h, known);
      }
    for (const [h, known] of zonesBySheet) for (const z of Object.keys(h.zones)) expect(known.has(z), z).toBe(true);
  });

  it('defaults are valid options; unknown keys and bad values are errors, never ignored', () => {
    for (const g of ALL_GAMES) expect(ok(g.parseOptions({})).options).toEqual(g.defaults);
    expect(resolveGame('judgement', { maxCards: 99 }, 'online')).toMatchObject({ ok: false, error: expect.stringContaining('Judgement') });
    expect(resolveGame('bluff', { decks: 2 }, 'online')).toMatchObject({ ok: false });
    expect(resolveGame('truth-or-dare', 'spicy', 'local')).toMatchObject({ ok: false });
  });

  it('unknown ids are errors, not Solitaire', () => {
    expect(resolveGame('chess', {}, 'local')).toEqual({ ok: false, error: 'Unknown game "chess".' });
    expect(gameOfDef('chess')).toBeNull();
    expect(rulesFor({ id: 'chess' })).toBeNull();
    expect(rulesFor({ id: 'chess', notes: ['Play fair'] })?.onYourTurn).toEqual(['Play fair']);
  });

  it('respects where a game can be played', () => {
    for (const id of ['speed', 'ten-rush', 'scat', 'same-same', 'fill-blank', 'forehead', 'charades', 'secret-word', 'fishbowl', 'draw-guess', 'name-place-animal-thing', 'hot-seat', 'two-truths', 'trivia', 'most-likely-to', 'the-lobbyist', 'mafia', 'housie']) expect(resolveGame(id, {}, 'local')).toMatchObject({ ok: false, error: expect.stringContaining('own phone') });
    expect(resolveGame('klondike', {}, 'online')).toMatchObject({ ok: false, error: "Solitaire can't be played online." });
    expect(ok(resolveGame('klondike', {}, 'local')).def.id).toBe('klondike');
  });

  it('Last Card: variations and old ids resolve through the registry', () => {
    expect(ok(resolveGame(LAST_CARD, { variant: 'liar' }, 'local')).def.id).toBe('last-card-colour-liar');
    expect(ok(resolveGame('last-card-stack', {}, 'local')).def.id).toBe('last-card-colour-stack');
    expect(ok(resolveGame('last-card', {}, 'local')).def.id).toBe('last-card');
    expect(gameOfDef('last-card-colour-seven-zero')?.id).toBe(LAST_CARD);
    expect(rulesFor({ id: 'last-card-colour-liar' })).toBe(HELP.colourLiar);
  });

  it('shared links: o= round-trips every game; old Judgement, Kaali Teeri and Last Card parameters still work', () => {
    for (const g of ALL_GAMES) {
      const link = ok(linkOptions(g, q({ o: optionsParam(g.defaults) })));
      expect(ok(g.parseOptions(link.input)).options).toEqual(g.defaults);
    }
    const jd = findGame('judgement')!.game;
    const old = ok(linkOptions(jd, q({ rounds: 'down', max: '5', scoring: 'tenPlusBid' }))).input;
    expect(ok(resolveGame('judgement', old, 'local')).options).toEqual({ rounds: 'down', maxCards: 5, scoring: 'tenPlusBid' });
    const kt = ok(linkOptions(findGame('kaali-teeri')!.game, q({ d: '2', r: '3' }))).input;
    expect(ok(resolveGame('kaali-teeri', kt, 'local')).def.deck).toMatchObject({ copies: 2 });
    const lc = ok(linkOptions(findGame(LAST_CARD)!.game, q({ v: 'liar' }))).input;
    expect(ok(resolveGame(LAST_CARD, lc, 'local')).def.id).toBe('last-card-colour-liar');
    expect(linkOptions(jd, q({ o: '{not' }))).toMatchObject({ ok: false });
  });

  it('text games resolve their own packs only; decks that are never shown as text declare none', () => {
    const shown = { 'fill-blank': ['family', 'spicy', 'nsfw'].map((pack) => ({ pack })), 'truth-or-dare': [{ mode: 'couples' }, { mode: 'singles' }], 'never-have-i-ever': [{ mode: 'mild' }, { mode: 'spicy' }], 'would-you-rather': [{}], forehead: [{}], 'name-place-animal-thing': [{ mode: 'classic' }, { mode: 'categories' }], 'hot-seat': [{}], charades: [{}], 'secret-word': [{}], fishbowl: [{}], trivia: [{}], 'draw-guess': [{}], 'the-lobbyist': [{}] };
    for (const [id, all] of Object.entries(shown))
      for (const o of all) {
        const def = ok(resolveGame(id, o, 'online')).def;
        expect(packFor(def), `${id} ${JSON.stringify(o)}`).not.toBeNull();
        // Another game's pack never resolves for this one.
        for (const other of ALL_GAMES.filter((g) => g.id !== id)) expect(other.packs[def.deck.base === 'text' ? def.deck.pack : '']).toBeUndefined();
      }
    // Mafia (roles) and Housie (numbers) use text decks as tokens; their screens never show card text.
    expect(ALL_GAMES.filter((g) => g.def.deck.base === 'text' && !Object.keys(g.packs).length).map((g) => g.id)).toEqual(['two-truths', 'mafia', 'housie']);
  });

  it('Would You Rather questions each hold exactly two non-empty choices', () => {
    for (const id of ['would-you-rather', 'hot-seat'])
      for (const q of packFor(findGame(id)!.game.def)!.prompts) expect(q.split('|').filter((c) => c.trim()), q).toHaveLength(2);
  });

  it('The Lobbyist asks at least 120 different yes/no questions, and has a card to draw for every seat', () => {
    const { def } = findGame('the-lobbyist')!.game;
    const p = packFor(def)!;
    expect(new Set(p.prompts).size).toBe(p.prompts.length);
    expect(p.prompts.length).toBeGreaterThanOrEqual(120);
    expect(p.prompts.filter((q) => !/^[A-Z].*\?$/.test(q) || q.length > 80)).toEqual([]);
    expect(p.answers.length).toBeGreaterThanOrEqual(def.players.max);
  });

  it('Secret Word cards each hold a word and 3+ forbidden words', () => {
    for (const c of packFor(findGame('secret-word')!.game.def)!.prompts) {
      const [word, banned = ''] = c.split('|');
      expect(word!.trim(), c).not.toBe('');
      expect(banned.split(',').filter((w) => w.trim()).length, c).toBeGreaterThanOrEqual(3);
    }
  });

  it('Trivia questions each hold a question and four different answers', () => {
    for (const q of packFor(findGame('trivia')!.game.def)!.prompts) {
      const parts = q.split('|').map((p) => p.trim());
      expect(parts, q).toHaveLength(5);
      expect(new Set(parts).size, q).toBe(5);
    }
  });

  it('Fill the Blank declares which answer cards the server snapshots', () => {
    expect(ok(resolveGame('fill-blank', { answers: 'shared' }, 'online')).sharedAnswers).toBe('shared');
    expect(ok(resolveGame('bluff', {}, 'online')).sharedAnswers).toBeNull();
    expect(GAMES.length).toBe(ALL_GAMES.length);
  });

  it('instructions: every sheet belongs to exactly one game; variations resolve their declared sheet; missing ones are errors', () => {
    const owners = new Map<unknown, string[]>();
    for (const g of ALL_GAMES) for (const h of g.helps) owners.set(h, [...(owners.get(h) ?? []), g.id]);
    for (const [name, h] of Object.entries(HELP)) expect(owners.get(h), `${name} is registered once`).toHaveLength(1);
    expect(rulesFor({ id: LAST_CARD })).toBe(HELP.colourClassic); // classic inherits the game's
    expect(rulesFor({ id: 'last-card' })).toBe(HELP.lastCard); // its own
    expect(rulesFor({ id: 'last-card-stack' })).toBe(HELP.lastCardStack); // an old room's definition
    expect(() => findGame('bluff')!.game.help('bluff-turbo')).toThrow('Bluff has no instructions for "bluff-turbo"');
    expect(() =>
      defineGame({ id: 'x', name: 'X', pitch: 'x', category: 'cards', online: true, local: true, help: HELP.bluff, options: z.strictObject({ variant: z.enum(['a', 'b']).default('a') }), build: () => findGame('bluff')!.game.def, variants: [{ id: 'a', name: 'A', adds: '' }, { id: 'b', name: 'B', adds: '' }], variantHelp: { a: 'inherit' }, version: 1 }),
    ).toThrow('X variation "b" has no instructions');
  });
});
