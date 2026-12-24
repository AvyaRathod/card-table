import type { RulesView } from '@cardtable/schema';
import { expect, it } from 'vitest';
import { lookAt, movesSince } from './useFlights';

type Land = NonNullable<RulesView['land']>;
const table = (bank: string[], street: string[], hand: number) => ({ hand, bank, sets: street.length ? [{ colour: 'red' as const, cards: street, builds: [], full: false }] : [] });
const land = (a: Land['tables'][string], b: Land['tables'][string], news: Land['news'] = [], discard: string | null = null): Land => ({
  step: 'play', edition: 'classic', order: ['a', 'b'], turn: 'a', turns: 1, plays: 3, tables: { a, b }, stock: 40, discard, asks: [], gift: null, owes: [], news,
});

it('a stolen street flies from its old owner and is shown to everyone; a payment just moves', () => {
  const was = lookAt(land(table([], [], 5), table(['Lm1#0'], ['Lred1#0'], 5)), []);
  const took = movesSince(was, land(table([], ['Lred1#0'], 5), table(['Lm1#0'], [], 5), [{ n: 1, seat: 'a', what: 'took', to: 'b', card: 'Lred1#0', amount: 1 }]), [], 'b');
  expect(took.moves).toEqual([{ id: 'Lred1#0', from: { card: 'Lred1#0' }, to: 'place', show: true }]);
  expect(took.say?.what).toBe('took');
  const paid = movesSince(was, land(table(['Lm1#0'], [], 5), table([], ['Lred1#0'], 5), [{ n: 1, seat: 'b', what: 'paid', to: 'a', amount: 1 }]), [], 'b');
  expect(paid).toEqual({ moves: [{ id: 'Lm1#0', from: { card: 'Lm1#0' }, to: 'place', show: false }], say: null });
});

it('what others play is shown; your own cards come from your hand or the draw pile; nobody else’s hand is named', () => {
  const was = lookAt(land(table([], [], 5), table([], [], 5)), ['Lm2#0']);
  const now = land(table([], [], 7), table([], [], 6), [{ n: 1, seat: 'a', what: 'play', card: 'Lfresh#0' }], 'Lfresh#0');
  expect(movesSince(was, now, ['Lm2#0', 'Lm3#0'], 'b').moves).toEqual([
    { id: 'Lfresh#0', from: { seat: 'a' }, to: 'discard', show: true },
    { id: 'Lm3#0', from: 'stock', to: 'place', show: false },
    { id: null, from: 'stock', to: { seat: 'a' }, show: false },
    { id: null, from: 'stock', to: { seat: 'a' }, show: false },
  ]);
  // Shakedown: cards from a hand to a hand, face down for a third player.
  const grab = movesSince(was, land(table([], [], 6), table([], [], 4), [{ n: 1, seat: 'a', what: 'took', to: 'b', amount: 1 }]), [], 'c');
  expect(grab.moves).toEqual([{ id: null, from: { seat: 'b' }, to: { seat: 'a' }, show: true }]);
});
