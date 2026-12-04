import { describe, expect, it } from 'vitest';
import { DEAL_ALL, GameDef } from '../src';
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
    expect(broken((d) => Object.assign(d, { turn: 'play-or-draw', rules: [{ when: 'played', then: { skip: 1 } }], notes: ['x'] })).success).toBe(true);
    expect(broken((d) => (d.deck.removeRanks = ['2', '3'])).success).toBe(true);
  });

  it('parses the PRD Crazy Eights rules as written', () => {
    const rules = [
      { legal: { any: [{ matchesTop: ['suit', 'rank'] }, { rank: '8' }] } },
      { when: 'played', if: { rank: '8' }, then: { chooseSuit: true } },
      { when: 'noLegalPlay', then: { draw: 1 } },
      { when: 'zoneEmpty', zone: 'hand', then: { win: 'owner' } },
    ];
    const def = GameDef.parse({ ...rummy, turn: 'play-or-draw', rules });
    expect(def.rules).toEqual(rules);
  });

  it('F2 additions: teams, team counters, cardOrder, copies, deal all/byRound, chooseTrump', () => {
    const d = JSON.parse(JSON.stringify(rummy));
    d.deck = { base: 'standard52' };
    d.teams = 'opposite';
    d.counters.push({ id: 'tricks', owner: 'team', initial: 0 });
    d.zones.push({ id: 'pile', owner: 'table', layout: 'stack', visibility: 'top', perms: {}, copies: 3 });
    d.cardOrder = { ace: 'both', ranks: ['J', '9', 'A'], trump: { choose: { most: 'bid' } }, values: { default: 'face', cards: [{ rank: 'Q', suit: 'S', value: 13 }] }, wild: { jokers: true, rankOf: 'discard' } };
    d.turn = { pattern: 'trick', trickZone: 'discard', wonZone: 'melds', firstLead: { holds: '2C' } };
    d.setup = [
      { shuffle: 'draw' },
      { deal: { from: 'draw', to: 'hand', count: 'all' } },
      { chooseTrump: 'afterDealer' },
      { deal: { from: 'draw', to: 'hand', count: { byRound: [7, 6] } } },
      { move: { from: 'draw', to: 'pile2', count: 1 } },
    ];
    const def = GameDef.parse(d);
    expect(def.deck).toMatchObject({ copies: 1, jokers: 0 });
    expect(def.zones.map((z) => z.id).slice(-3)).toEqual(['pile1', 'pile2', 'pile3']);
    expect(def.setup).toEqual([
      { shuffle: 'draw' },
      { deal: { from: 'draw', to: 'hand', count: DEAL_ALL }, chooseTrump: 'afterDealer' },
      { deal: { from: 'draw', to: 'hand', count: 7, byRound: [7, 6] } },
      { move: { from: 'draw', to: 'pile2', count: 1 } },
    ]);
    // Parsed output parses again unchanged (the room re-validates defs).
    expect(GameDef.parse(def)).toEqual(def);
  });

  it('rejects bad F2 shapes', () => {
    expect(broken((d) => d.counters.push({ id: 'x', owner: 'team', initial: 0 })).success).toBe(false);
    expect(broken((d) => (d.setup = [{ chooseTrump: 'dealer' }, ...d.setup])).success).toBe(false);
    expect(broken((d) => (d.rules = [{ when: 'turnEnd', then: { skip: 1 } }])).success).toBe(false);
    expect(broken((d) => (d.rules = [{ legal: { rank: '11' } }])).success).toBe(false);
    expect(broken((d) => (d.turn = 'poker-night')).success).toBe(false);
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
