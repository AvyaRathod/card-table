import type { CardSlot, GameState } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { Klondike } from '../src';
import { id, room } from './harness';

const COLUMNS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7'];
/** packages/templates klondikeDef (rules can't import templates). */
const def = (draw: 1 | 3 = 1) => ({
  schema: 1,
  id: 'klondike',
  name: 'Solitaire',
  players: { min: 1, max: 1 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'stock', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'waste', owner: 'table', layout: 'stack', visibility: 'top', perms: {} },
    ...['f1', 'f2', 'f3', 'f4'].map((z) => ({ id: z, owner: 'table', layout: 'stack', visibility: 'top', perms: {} })),
    ...COLUMNS.map((z) => ({ id: z, owner: 'table', layout: 'spread', visibility: 'none', perms: {} })),
  ],
  setup: [
    { shuffle: 'stock' },
    ...COLUMNS.flatMap((to, i) => [...(i ? [{ move: { from: 'stock', to, count: i } }] : []), { move: { from: 'stock', to, count: 1, faceUp: true } }]),
  ],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'klondike', draw },
  counters: [],
});
type Room = ReturnType<typeof room>;
/** Set zones: codes, "^" prefix = face down. Every other zone empties. */
function lay(r: Room, zones: Record<string, string[]>) {
  const all: GameState['zones'] = Object.fromEntries(Object.keys(r.state.zones).map((k) => [k, { cards: [] as CardSlot[] }]));
  for (const [k, codes] of Object.entries(zones)) all[k] = { cards: codes.map((c) => ({ id: id(c.replace('^', '')), faceUp: !c.startsWith('^') })) };
  r.state = { ...r.state, zones: all };
}
const codes = (r: Room, z: string) => r.state.zones[z]!.cards.map((c) => (c.faceUp ? '' : '^') + c.id.split('#')[0]);
const k = (r: Room) => r.rs.klondike!;

describe('Solitaire (klondike pattern)', () => {
  it('deals 7 columns (top card up) and 24 to the stock; a hint is ready', () => {
    const r = room(def(), 1, 4);
    expect(COLUMNS.map((z) => r.state.zones[z]!.cards.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(COLUMNS.every((z) => r.state.zones[z]!.cards.map((c) => c.faceUp).join() === [...Array(COLUMNS.indexOf(z)).fill(false), true].join())).toBe(true);
    expect(r.state.zones.stock!.cards).toHaveLength(24);
    expect(k(r)).toMatchObject({ draw: 1, moves: 0, won: false });
    expect(k(r).hint.kind).not.toBe('none');
  });

  it('columns build down in alternating colours, the card underneath turns up; foundations by suit from the ace', () => {
    const r = room(def(), 1, 1);
    lay(r, { t1: ['^KS', '5H'], t2: ['6S'], t3: ['6H'], t4: ['AD'], t5: ['KC'], waste: ['2D'] });
    expect(r.rule('s1', { type: 'place', from: 't1', at: 1, to: 't3' })).toMatchObject({ ok: false }); // red on red
    expect(r.rule('s1', { type: 'place', from: 't1', at: 0, to: 't2' })).toMatchObject({ ok: false }); // face down
    expect(r.rule('s1', { type: 'place', from: 't1', at: 1, to: 't2' }).ok).toBe(true);
    expect(codes(r, 't1')).toEqual(['KS']);
    expect(codes(r, 't2')).toEqual(['6S', '5H']);
    expect(r.rule('s1', { type: 'place', from: 'waste', at: 0, to: 'f1' })).toMatchObject({ ok: false }); // 2 before the ace
    expect(r.rule('s1', { type: 'place', from: 't4', at: 0 }).ok).toBe(true); // a tap: the ace goes up
    expect(r.rule('s1', { type: 'place', from: 'waste', at: 0 }).ok).toBe(true);
    expect(codes(r, 'f1')).toEqual(['AD', '2D']);
    expect(r.rule('s1', { type: 'place', from: 't5', at: 0 })).toMatchObject({ ok: false, reason: 'that card has nowhere to go' }); // king to an empty column: pointless
    expect(k(r).moves).toBe(3);
  });

  it('draw 3 turns three up; an empty stock takes the waste back face down', () => {
    const r = room(def(3), 1, 1);
    lay(r, { stock: ['^2C', '^3C', '^4C', '^5C'], t1: ['KH'] });
    r.rule('s1', { type: 'stock' });
    expect(codes(r, 'waste')).toEqual(['5C', '4C', '3C']);
    r.rule('s1', { type: 'stock' });
    expect(codes(r, 'waste')).toEqual(['5C', '4C', '3C', '2C']);
    r.rule('s1', { type: 'stock' });
    expect(codes(r, 'stock')).toEqual(['^2C', '^3C', '^4C', '^5C']);
    expect(codes(r, 'waste')).toEqual([]);
  });

  it('Auto-finish: the hinted steps win; then the game is over and no more moves', () => {
    const r = room(def(), 1, 1);
    const suit = (s: string) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q'].map((x) => x + s);
    lay(r, { f1: suit('S').slice(0, 11), f2: suit('H').slice(0, 11), f3: suit('D'), f4: suit('C'), t1: ['KS', 'QH'], t2: ['KH', 'QS'], t3: ['KD'], t4: ['KC'] });
    for (let n = 0; n < 10 && !k(r).won; n++) expect(r.rule('s1', { type: 'autoStep' }).ok).toBe(true);
    expect(k(r).won).toBe(true);
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.rule('s1', { type: 'stock' })).toMatchObject({ ok: false });
  });

  it('the solver wins some real deals by following hints (Easy picks one of these)', () => {
    const wins = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((seed) => Klondike.playOut(Klondike.fromZones(room(def(), 1, seed).state.zones), 1, 4000));
    expect(wins.length).toBeGreaterThan(0);
  });
});
