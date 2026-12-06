import { parseCardId, redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { skipTurn, viewOf } from '../src';
import { id, room } from './harness';

const leading = { cmp: [{ count: 'target' }, 'eq', 0] };
const firstTrick = { cmp: [{ count: { zone: 'won', of: 'all' } }, 'eq', 0] };
/** packages/templates heartsDef (rules can't import templates). */
const heartsDef = (target = 100) => ({
  schema: 1,
  id: 'hearts',
  name: 'Hearts',
  players: { min: 4, max: 4 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'draw', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'top', put: 'gm', shuffle: 'gm' } },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: { take: 'owner', put: 'owner', reorder: 'owner' } },
    { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
    { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
  ],
  setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', firstLead: { holds: '2C' }, hearts: { target } },
  counters: [{ id: 'score', owner: 'each', initial: 0 }],
  cardOrder: { ace: 'high' },
  rules: [
    { id: 'follow suit', mode: 'block', legal: { followsSuit: true } },
    { id: 'lead the 2♣ first', mode: 'block', legal: { any: [{ not: leading }, { not: firstTrick }, { all: [{ rank: '2' }, { suit: 'C' }] }] } },
    { id: 'no leading hearts', mode: 'block', legal: { any: [{ not: leading }, { not: { suit: 'H' } }, { cmp: [{ count: { zone: 'won', of: 'all' }, where: { suit: 'H' } }, 'gt', 0] }] } },
  ],
});
type Room = ReturnType<typeof room>;
const SEATS = ['s1', 's2', 's3', 's4'];
const code = (cardId: string) => {
  const c = parseCardId(cardId);
  return `${c.rank}${c.suit}`;
};
const pass = (r: Room, seat: string, codes: string[]) => r.rule(seat, { type: 'passCards', cards: codes.map((c) => id(c)) });
const total = (r: Room, s: string) => r.state.counters[`score@${s}`] ?? 0;

describe('Hearts (trick + hearts contract)', () => {
  it('pass 3 left; the 2♣ leads; follow suit; no leading hearts until one is taken', () => {
    const r = room(heartsDef(), 4, 1);
    r.rig({
      'hand@s1': ['8H', '9H', '10H', 'AC', '2H', '3H', '4H', '5H', '6H', '7H', '2S', '3S', '4S'],
      'hand@s2': ['5S', '6S', '7S', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', '10C', 'JC'],
      'hand@s3': ['2D', '3D', '4D', 'QC', 'KC', '5D', '6D', '7D', '8D', '9D', '10D', 'JD', 'QD'],
      'hand@s4': ['8S', '9S', '10S', 'KD', 'AD', 'JS', 'QS', 'KS', 'AS', 'JH', 'QH', 'KH', 'AH'],
    });
    expect(r.rs.phase).toBe('bid');
    expect(r.rs.hearts).toMatchObject({ pass: 'left', passed: [] });
    expect(r.play('s1', 'AC', 'trick').verdict).toBe('block'); // passing comes first
    expect(r.rule('s1', { type: 'passCards', cards: [id('8H'), id('8H'), id('9H')] })).toMatchObject({ ok: false });
    expect(pass(r, 's1', ['8H', '9H', 'AS'])).toMatchObject({ ok: false }); // not in your hand
    pass(r, 's1', ['8H', '9H', '10H']);
    expect(pass(r, 's1', ['2H', '3H', '4H'])).toMatchObject({ ok: false }); // once
    // Who chose what stays secret until the cards move.
    expect(JSON.stringify(viewOf(r.rs))).not.toContain(id('8H'));
    pass(r, 's2', ['5S', '6S', '7S']);
    pass(r, 's3', ['2D', '3D', '4D']);
    pass(r, 's4', ['8S', '9S', '10S']);
    expect(r.hand('s2')).toEqual(expect.arrayContaining(['8H', '9H', '10H'].map((c) => id(c))));
    expect(r.hand('s1')).not.toContain(id('8H'));
    expect(redactRulesView(viewOf(r.rs), 's2').received).toEqual({ s2: ['8H', '9H', '10H'].map((c) => id(c)) });
    expect(redactRulesView(viewOf(r.rs), 's3').received).toEqual({ s3: ['5S', '6S', '7S'].map((c) => id(c)) });
    // The 2♣ holder leads, and must lead it.
    expect(r.state.turn).toBe('s2');
    expect(r.play('s2', '3C', 'trick').verdict).toBe('block');
    expect(r.play('s2', '2C', 'trick').verdict).toBe('ok');
    expect(r.play('s3', '5D', 'trick').verdict).toBe('block'); // follow suit
    r.play('s3', 'QC', 'trick');
    r.play('s4', '2D', 'trick');
    r.play('s1', 'AC', 'trick');
    expect(r.state.turn).toBe('s1');
    expect(r.play('s1', '2H', 'trick').verdict).toBe('block'); // no heart taken yet
    expect(r.play('s1', '2S', 'trick').verdict).toBe('ok');
  });

  it('the clock passes for whoever has not chosen (their 3 highest)', () => {
    const r = room(heartsDef(), 4, 2);
    pass(r, 's1', r.hand('s1').slice(0, 3).map(code));
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.phase).not.toBe('bid');
    expect(SEATS.map((s) => r.hand(s).length)).toEqual([13, 13, 13, 13]);
  });

  it('plays to the target: each round costs 26 in all, round 4 has no passing, the least negative total wins', () => {
    const r = room(heartsDef(30), 4, 7);
    const dirs: string[] = [];
    for (let guard = 0; r.rs.phase !== 'over'; guard++) {
      if (guard > 2000) throw new Error('game did not end');
      if (r.rs.phase === 'bid') {
        for (const s of SEATS) if (!r.rs.hearts!.passed.includes(s)) pass(r, s, r.hand(s).slice(0, 3).map(code));
        continue;
      }
      if (r.rs.hearts && dirs.length < r.rs.round) dirs.push(r.rs.hearts.pass);
      const seat = r.state.turn!;
      const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
      expect(r.play(seat, code(card), 'trick').verdict).toBe('ok');
    }
    const h = r.rs.history!;
    expect(h.length).toBeGreaterThanOrEqual(2);
    for (const round of h) {
      const pts = round.results.map((x) => x.points).sort((a, b) => a - b);
      expect(pts.reduce((a, b) => a + b, 0) === -26 || pts.join() === '-26,-26,-26,0').toBe(true);
    }
    expect(dirs.slice(0, 4)).toEqual(['left', 'right', 'across', 'none'].slice(0, Math.min(4, dirs.length)));
    const totals = SEATS.map((s) => total(r, s));
    expect(Math.min(...totals)).toBeLessThanOrEqual(-30);
    expect(r.rs.winners).toEqual(SEATS.filter((s) => total(r, s) === Math.max(...totals)));
  });
});
