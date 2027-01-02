import type { RulesView } from '@cardtable/schema';
import { expect, it } from 'vitest';
import { whatYouHear } from './landSound';

type Land = NonNullable<RulesView['land']>;
const at = (over: Partial<Land> = {}, full = false): Land => ({
  step: 'play', edition: 'classic', order: ['a', 'b'], turn: 'a', turns: 1, plays: 3, stock: 40, discard: null, asks: [], gift: null, owes: [], news: [],
  tables: { a: { hand: 5, bank: [], sets: [] }, b: { hand: 5, bank: [], sets: [{ colour: 'red', cards: ['Lred1#0'], builds: [], full }] } },
  ...over,
});

it('you hear what happens to you, once, and not what happens to others', () => {
  const took = at({ news: [{ n: 1, seat: 'a', what: 'took', to: 'b', amount: 1 }] });
  expect([whatYouHear(at(), took, 'b', false), whatYouHear(at(), took, 'a', false), whatYouHear(took, took, 'b', false)]).toEqual(['steal', null, null]);
  const owed = at({ step: 'respond', asks: [{ seat: 'b', by: 'a', wait: 'b', blocked: false, card: 'Lm1#0', kind: 'pay', due: 2 }] });
  expect([whatYouHear(at(), owed, 'b', false), whatYouHear(owed, owed, 'b', false)]).toEqual(['rent', null]);
  expect(whatYouHear(at(), at({}, true), 'b', false)).toBe('set');
  expect([whatYouHear(at(), at({ turn: 'b' }), 'b', false), whatYouHear(at(), at({ turn: 'b' }), 'a', false)]).toEqual(['turn', null]);
  const over = at({ step: 'over' });
  expect([whatYouHear(at(), over, 'b', true), whatYouHear(at(), over, 'a', false), whatYouHear(over, over, 'a', false)]).toEqual(['win', 'lose', null]);
});
