import { LAST_CARD, LAST_CARD_VARIANTS, templates } from '@cardtable/templates';
import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTS, defFor, gameId, lastCardById } from './GameOptions';

describe('Last Card family', () => {
  it('is one home card; old ids map to it', () => {
    expect(templates.filter((t) => t.id.startsWith('last-card')).map((t) => t.id)).toEqual([LAST_CARD]);
    for (const old of ['last-card', 'last-card-stack', 'last-card-draw']) expect(gameId(old)).toBe(LAST_CARD);
    expect(gameId('bluff')).toBe('bluff');
  });

  it('the variation picks the def', () => {
    expect(defFor(LAST_CARD, DEFAULT_OPTS).deck.base).toBe('colour');
    expect(defFor('last-card-stack', { ...DEFAULT_OPTS, lc: 'liar' }).id).toBe('last-card-colour-liar');
    expect(defFor(LAST_CARD, { ...DEFAULT_OPTS, lc: 'cards' })).toMatchObject({ id: 'last-card', deck: { base: 'standard52' } });
    for (const v of LAST_CARD_VARIANTS) expect(lastCardById(defFor(LAST_CARD, { ...DEFAULT_OPTS, lc: v.id }).id)).toBeDefined();
  });
});
