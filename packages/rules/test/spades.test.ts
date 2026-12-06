import { parseCardId } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { hookBan } from '../src';
import { room } from './harness';

const leading = { cmp: [{ count: 'target' }, 'eq', 0] };
/** packages/templates spadesDef (rules can't import templates). */
const spadesDef = (target = 500) => ({
  schema: 1,
  id: 'spades',
  name: 'Spades',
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
  turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', bids: { spades: { target } } },
  counters: [{ id: 'score', owner: 'each', initial: 0 }],
  cardOrder: { ace: 'high', trump: 'S' },
  rules: [
    { id: 'follow suit', mode: 'block', legal: { followsSuit: true } },
    { id: 'no leading spades', mode: 'block', legal: { any: [{ not: leading }, { not: { suit: 'S' } }, { cmp: [{ count: { zone: 'won', of: 'all' }, where: { suit: 'S' } }, 'gt', 0] }] } },
  ],
});
type Room = ReturnType<typeof room>;
const SEATS = ['s1', 's2', 's3', 's4'];
const code = (cardId: string) => {
  const c = parseCardId(cardId);
  return `${c.rank}${c.suit}`;
};
const total = (r: Room, s: string) => r.state.counters[`score@${s}`] ?? 0;
const bidAll = (r: Room, amounts: Record<string, number>) => {
  while (r.rs.phase === 'bid') expect(r.rule(r.state.turn!, { type: 'bid', amount: amounts[r.state.turn!]! }).ok).toBe(true);
};
function playRound(r: Room) {
  const round = r.rs.round;
  for (let guard = 0; r.rs.round === round && r.rs.phase !== 'over'; guard++) {
    if (guard > 60) throw new Error('round did not end');
    const seat = r.state.turn!;
    const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
    expect(r.play(seat, code(card), 'trick').verdict).toBe('ok');
  }
}

describe('Spades (bids contract, `spades`)', () => {
  it('partners sit opposite; no hook rule; spades are trump and can’t be led until broken', () => {
    const r = room(spadesDef(), 4, 5);
    expect(r.rs.bids).toMatchObject({ cards: 13, spades: { target: 500, teams: [['s1', 's3'], ['s2', 's4']] } });
    expect(r.rs.trump).toBe('S');
    bidAll(r, { s1: 4, s2: 3, s3: 3, s4: 3 }); // the dealer (s4) may make it add up to 13
    expect(hookBan(r.rs.bids!, r.rs.dealer, 's4')).toBeNull();
    const leader = r.state.turn!;
    r.rig({ [`hand@${leader}`]: ['AS', '2H'] });
    expect(r.play(leader, 'AS', 'trick').verdict).toBe('block');
    expect(r.play(leader, '2H', 'trick').verdict).toBe('ok');
  });

  it('team scoring: made = 10 × bid + bags, set = -10 × bid, nil ±100; partners share it; first team to the target wins', () => {
    const r = room(spadesDef(100), 4, 9);
    let rounds = 0;
    while (r.rs.phase !== 'over') {
      if (++rounds > 30) throw new Error('game did not end');
      bidAll(r, { s1: 3, s2: 0, s3: 3, s4: 3 });
      playRound(r);
      const h = r.rs.history!.at(-1)!.results;
      const of = (s: string) => h.find((x) => x.seat === s)!;
      expect(of('s1').points).toBe(of('s3').points);
      expect(of('s2').points).toBe(of('s4').points);
      const won13 = (h[0]!.won ?? 0) + (h[1]!.won ?? 0) + (h[2]!.won ?? 0) + (h[3]!.won ?? 0);
      expect(won13).toBe(13);
      // Team s1+s3 bid 6 (no nil): made → 60 + bags, set → -60 (minus any bag penalty).
      const won = (of('s1').won ?? 0) + (of('s3').won ?? 0);
      if (won >= 6) expect([60 + won - 6, 60 + won - 6 - 100]).toContain(of('s1').points);
      else expect(of('s1').points).toBe(-60);
      // Team s2+s4: s2 nil (+100 / -100), s4 bid 3.
      const nil = (of('s2').won ?? 0) === 0 ? 100 : -100;
      const w2 = (of('s2').won ?? 0) + (of('s4').won ?? 0);
      const base = w2 >= 3 ? 30 + w2 - 3 : -30;
      expect([base + nil, base + nil - 100]).toContain(of('s2').points);
    }
    const totals = SEATS.map((s) => total(r, s));
    expect(Math.max(...totals)).toBeGreaterThanOrEqual(100);
    expect(r.rs.winners).toEqual(SEATS.filter((s) => total(r, s) === Math.max(...totals)));
    expect(r.rs.winners).toHaveLength(2);
  });
});
