import { ALL_GAMES } from '@cardtable/templates';
import { expect, it } from 'vitest';
import { GAME_UI, uiOfDef } from './registry';

it('every registered game has a web entry; party and solo games bring their own screen, card games use the table', () => {
  expect(Object.keys(GAME_UI).sort()).toEqual(ALL_GAMES.map((g) => g.id).sort());
  for (const g of ALL_GAMES) expect(!!GAME_UI[g.id].Screen, g.id).toBe(g.category !== 'cards');
  expect(uiOfDef({ id: 'last-card-colour-liar' })).toBe(GAME_UI['last-card-colour']); // a variation's definition
  expect(uiOfDef({ id: 'custom-table' })).toBeNull(); // a custom definition plays on the card table
});
