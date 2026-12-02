import { describe, expect, it } from 'vitest';
import { GameDef } from '../src';
import rummy from './fixtures/rummy-13.json';

const broken = (patch: (d: any) => void) => {
  const d = JSON.parse(JSON.stringify(rummy));
  patch(d);
  return GameDef.safeParse(d);
};

describe('GameDef', () => {
  it('parses the PRD Rummy definition', () => {
    const def = GameDef.parse(rummy);
    expect(def.zones.map((z) => z.id)).toEqual(['draw', 'discard', 'hand', 'melds']);
  });

  it('accepts optional turn, rules, notes, removeRanks', () => {
    expect(broken((d) => Object.assign(d, { turn: 'play-or-draw', rules: [{ when: 'played' }], notes: ['x'] })).success).toBe(true);
    expect(broken((d) => (d.deck.removeRanks = ['2', '3'])).success).toBe(true);
  });

  it.each([
    ['wrong schema version', (d: any) => (d.schema = 2)],
    ['unknown key (typo)', (d: any) => (d.zones[0].visiblity = 'all')],
    ['bad visibility', (d: any) => (d.zones[0].visibility = 'some')],
    ['take: top on put', (d: any) => (d.zones[0].perms.put = 'top')],
    ['max < min players', (d: any) => (d.players.max = 1)],
    ['duplicate zone id', (d: any) => (d.zones[1].id = 'draw')],
    ['setup refs unknown zone', (d: any) => (d.setup[1].deal.to = 'hnd')],
    ['deal into a table zone', (d: any) => (d.setup[1].deal.to = 'discard')],
    ['move into an each zone', (d: any) => (d.setup[2].move.to = 'melds')],
    ['shuffle unknown zone', (d: any) => (d.setup[0].shuffle = 'nope')],
    ['no table zone', (d: any) => (d.zones = d.zones.filter((z: any) => z.owner === 'each'))],
    ['zero count', (d: any) => (d.setup[1].deal.count = 0)],
    ['bad removeRanks', (d: any) => (d.deck.removeRanks = ['1'])],
    ['duplicate counter', (d: any) => d.counters.push(d.counters[0])],
  ])('rejects %s', (_name, patch) => {
    expect(broken(patch).success).toBe(false);
  });
});
