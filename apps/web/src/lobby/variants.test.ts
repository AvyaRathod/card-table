import { ALL_GAMES, LAST_CARD, LAST_CARD_VARIANTS, findGame, knownDef, resolveGame, templates } from '@cardtable/templates';
import { describe, expect, it } from 'vitest';
import { GAME_UI } from '../games/registry';
import { rememberedInput, setupLink, startingInput } from './config';

describe('Last Card family', () => {
  it('is one home card; old ids map to it', () => {
    expect(templates.filter((t) => t.id.startsWith('last-card')).map((t) => t.id)).toEqual([LAST_CARD]);
    for (const old of ['last-card', 'last-card-stack', 'last-card-draw']) expect(findGame(old)?.game.id).toBe(LAST_CARD);
    expect(findGame('bluff')?.game.id).toBe('bluff');
  });

  it('the variation picks the def', () => {
    const def = (o: object, id = LAST_CARD) => {
      const r = resolveGame(id, o, 'local');
      if (!r.ok) throw new Error(r.error);
      return r.def;
    };
    expect(def({}).deck.base).toBe('colour');
    expect(def({ variant: 'liar' }, 'last-card-stack').id).toBe('last-card-colour-liar');
    expect(def({ variant: 'cards' })).toMatchObject({ id: 'last-card', deck: { base: 'standard52' } });
    for (const v of LAST_CARD_VARIANTS) expect(knownDef(def({ variant: v.id }).id)).toBeDefined();
  });
});

describe('game setup on this device', () => {
  it('every registered game has an options UI entry', () => {
    expect(Object.keys(GAME_UI).sort()).toEqual(ALL_GAMES.map((g) => g.id).sort());
  });

  it('reads options saved before the registry, per game', () => {
    const old = { rounds: 3, decks: 2, jd: { rounds: 'down', maxCards: 5, scoring: 'taash' }, lc: 'liar', fb: { pack: 'spicy', answers: 'both' }, tod: 'singles', nhie: 'spicy', mafia: { mafia: 2, police: 0, doctor: 1 } };
    const expected: Record<string, object> = {
      'kaali-teeri': { decks: 2, rounds: 3, partners: 0 },
      judgement: { rounds: 'down', maxCards: 5, scoring: 'taash' },
      [LAST_CARD]: { variant: 'liar' },
      'fill-blank': { pack: 'spicy', target: 7, vote: false, rando: false, answers: 'both' },
      'truth-or-dare': { mode: 'singles' },
      'never-have-i-ever': { mode: 'spicy' },
      mafia: { mafia: 2, police: 0, doctor: 1 },
      bluff: {},
    };
    for (const [id, want] of Object.entries(expected)) {
      const r = findGame(id)!.game.parseOptions(rememberedInput(id, { opts: old }));
      expect(r.ok && r.options, id).toEqual(want);
    }
  });

  it('a link carries options; saved leftovers that no longer parse start from defaults; a bad link is an error', () => {
    const jd = findGame('judgement')!.game;
    const link = setupLink('/create', jd, { rounds: 'down', maxCards: 7, scoring: 'taash' });
    expect(link).toBe('/create?t=judgement&o=%7B%22rounds%22%3A%22down%22%7D');
    expect(startingInput('judgement', 'create', new URL(link, 'http://x').searchParams, {})).toEqual({ input: { rounds: 'down' }, error: null });
    expect(setupLink("/play", jd, { rounds: "taash", maxCards: 7, scoring: "taash" })).toBe('/play?t=judgement');
    const stale = { create: { judgement: { options: { maxCards: 99 }, timer: '', plays: true } } };
    expect(startingInput('judgement', 'create', new URLSearchParams(), stale)).toEqual({ input: {}, error: null });
    expect(startingInput('judgement', 'create', new URLSearchParams('o=%7Bx'), {}).error).toMatch(/unreadable/);
    expect(startingInput('chess', 'local', new URLSearchParams(), {}).error).toBe('Unknown game "chess".');
    // An old id in a link stands for its options.
    expect(startingInput(LAST_CARD, 'local', new URLSearchParams('t=last-card-stack'), {}).input).toEqual({ variant: 'stack' });
  });
});
