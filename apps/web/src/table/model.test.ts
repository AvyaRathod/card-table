import { GameDef, type RedactedEvent } from '@cardtable/schema';
import { describe as group, expect, it } from 'vitest';
import { blindTeenPatti, fixtures } from './fixtures';
import { addSampleGame } from '../../../../packages/templates/test/sampleGame';
import { FAN_SHOW, unplayable, can, crowdSpots, describe, fanArc, fanRows, initials, lastTrick, seatSpots, sortedOrder, toPick, tossOf } from './model';

addSampleGame(); // its help names the piles

group('fanRows', () => {
  const W = 350; // hand width on a 390px phone
  const cw = 64;
  it('keeps small hands on one row', () => {
    expect(fanRows(3, W, cw)).toEqual([3]);
    expect(fanRows(9, W, cw)).toEqual([9]);
  });
  it('wraps big hands into balanced rows, every corner showing ≥ 28px', () => {
    expect(fanRows(14, W, cw)).toEqual([7, 7]);
    expect(fanRows(18, W, cw)).toEqual([9, 9]);
    expect(fanRows(26, W, cw)).toEqual([9, 9, 8]);
    expect(cw * FAN_SHOW).toBeGreaterThanOrEqual(28);
    for (let n = 1; n <= 52; n++) for (const w of [328, 350, 600]) {
      const rows = fanRows(n, w, cw);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(n);
      expect(rows.every((k) => k === 1 || (w - cw) / (k - 1) >= cw * FAN_SHOW)).toBe(true);
    }
  });
  it('one row until measured; nothing for an empty hand', () => {
    expect(fanRows(26, 0, cw)).toEqual([26]);
    expect(fanRows(0, W, cw)).toEqual([]);
  });
});

group('held hand and seats', () => {
  it('fanArc: corners keep FAN_SHOW of a card, the ends turn at most 10°, symmetric', () => {
    for (const k of [2, 5, 13, 18, 26]) {
      const { gap, angles } = fanArc(k, 800, 60);
      expect(gap).toBeGreaterThanOrEqual(60 * FAN_SHOW);
      expect(Math.max(...angles.map(Math.abs))).toBeLessThanOrEqual(10.0001);
      expect(angles[0]).toBeCloseTo(-angles.at(-1)!);
    }
    expect(fanArc(1, 800, 60).angles).toEqual([0]);
  });
  it('crowdSpots: 4 to 11 others never share a place, in turn order left → top → right', () => {
    for (let k = 4; k <= 11; k++) {
      const at = crowdSpots(k);
      expect(at).toHaveLength(k);
      expect(at[0]!.x).toBe(0);
      expect(at[k - 1]!.x).toBe(1);
      for (const [i, p] of at.entries()) {
        expect(p.x).toBeGreaterThanOrEqual(-0.001);
        expect(p.x).toBeLessThanOrEqual(1.001);
        for (const q of at.slice(i + 1)) expect(Math.abs(p.x - q.x) > 0.33 || Math.abs(p.row - q.row) >= 1).toBe(true);
      }
    }
  });

  it('seatSpots: one player opposite you; three at left, top, right', () => {
    expect(seatSpots(1)[0]!.x).toBeCloseTo(0.5);
    expect(seatSpots(1)[0]!.y).toBeCloseTo(0);
    const [l, t, r] = seatSpots(3);
    expect(l!.x).toBeCloseTo(0);
    expect(t!.y).toBeCloseTo(0);
    expect(r!.x).toBeCloseTo(1);
  });
  it('tossOf is stable per seed; initials read a name', () => {
    expect(tossOf('KS#0')).toEqual(tossOf('KS#0'));
    expect(tossOf('KS#0')).not.toEqual(tossOf('KS#1'));
    expect(initials('Player 2')).toBe('P2');
    expect(initials('asha rao')).toBe('AR');
  });
});

const rummy = fixtures[0]!;
const snap = rummy.snapshot;

group('fixtures', () => {
  it('the blind Teen Patti fixture is a valid GameDef', () => {
    expect(GameDef.safeParse(blindTeenPatti).success).toBe(true);
  });
});

group('can (permission mirror)', () => {
  it('take: top allows only the top card, for any seat', () => {
    expect(can(snap, 's1', { zone: 'draw' }, 'take', [51])).toBe(true);
    expect(can(snap, 's1', { zone: 'draw' }, 'take', [0])).toBe(false);
  });
  it('owner perms apply only to your own instance; omitted perm = gm', () => {
    expect(can(snap, 's1', { zone: 'hand', seat: 's1' }, 'reorder')).toBe(true);
    expect(can(snap, 's1', { zone: 'hand', seat: 's3' }, 'reorder')).toBe(false);
    expect(can(snap, 's1', { zone: 'draw' }, 'shuffle')).toBe(false);
  });
  it('the GM passes every check', () => {
    expect(can(snap, 's2', { zone: 'draw' }, 'shuffle')).toBe(true);
    expect(can(snap, 's2', { zone: 'hand', seat: 's3' }, 'take', [0])).toBe(true);
  });
});

group('toPick', () => {
  it('uses ids for visible cards, top for hidden top cards, positions otherwise', () => {
    expect(toPick([{ hidden: true }, { id: '7S#0', faceUp: true }], [1])).toEqual({ ids: ['7S#0'] });
    expect(toPick([{ hidden: true }, { hidden: true }, { hidden: true }], [2])).toEqual({ top: 1 });
    expect(toPick([{ hidden: true }, { hidden: true }, { hidden: true }], [0])).toEqual({ at: [0] });
  });
});

it('sortedOrder groups by suit or rank, jokers last', () => {
  const ids = ['KH#0', 'JK#0', '2S#0', 'AH#0', '2H#0'];
  expect(sortedOrder(ids, 'suit')).toEqual(['2S#0', 'AH#0', '2H#0', 'KH#0', 'JK#0']);
  expect(sortedOrder(ids, 'rank')).toEqual(['AH#0', '2S#0', '2H#0', 'KH#0', 'JK#0']);
});

group('describe (log sentences)', () => {
  const ev = (e: Partial<RedactedEvent> & Pick<RedactedEvent, 'kind'>) => ({ seq: 1, at: 0, actor: 's3', ...e }) as RedactedEvent;
  it.each<[RedactedEvent, string]>([
    [ev({ kind: 'moved', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, positions: [9], cards: [{ hidden: true }] }), 'Meera drew 1 card from Draw pile'],
    [ev({ kind: 'moved', actor: 's1', from: { zone: 'discard' }, to: { zone: 'hand', seat: 's1' }, positions: [3], cards: [{ id: '7S#0', faceUp: true }] }), 'You drew 7♠ from Discard pile'],
    [ev({ kind: 'moved', from: { zone: 'hand', seat: 's3' }, to: { zone: 'discard' }, positions: [2], cards: [{ id: 'QH#1', faceUp: true }] }), "Meera played Q♥ from Meera's hand to Discard pile"],
    [ev({ kind: 'moved', actor: null, from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, positions: [1, 2], cards: [{ hidden: true }, { hidden: true }] }), "Dealer dealt 2 cards to Asha's hand"],
    [ev({ kind: 'moved', from: { zone: 'hand', seat: 's3' }, to: { zone: 'melds', seat: 's3' }, positions: [0, 1], cards: [{ id: 'JK#0', faceUp: true }, { hidden: true }] }), "Meera moved Joker and 1 hidden card from Meera's hand to Meera's melds"],
    [ev({ kind: 'shuffled', zone: { zone: 'draw' }, cards: [] }), 'Meera shuffled Draw pile'],
    [ev({ kind: 'peeked', zone: { zone: 'hand', seat: 's3' }, positions: [0, 1], cards: [{ hidden: true }, { hidden: true }] }), "Meera peeked at 2 cards in Meera's hand"],
    [ev({ kind: 'turn', seat: 's1' }), 'Your turn'],
    [ev({ kind: 'counter', counter: { counter: 'points', seat: 's1' }, delta: 5, value: 12 }), 'Meera changed your points by +5 (now 12)'],
  ])('%#: %s', (e, text) => {
    expect(describe(e, snap, 's1')).toBe(text);
  });
});

it('lastTrick: the cards between the last two sweeps, not earlier tricks', () => {
  const card = (id: string) => ({ id, faceUp: true });
  const moved = (from: string, to: string, ...cards: string[]) => ({ seq: 1, at: 0, actor: null, kind: 'moved', from: { zone: from }, to: { zone: to }, positions: [], cards: cards.map(card) }) as RedactedEvent;
  const log = [moved('hand', 'trick', '2S#0'), moved('hand', 'trick', '3S#0'), moved('trick', 'won', '2S#0', '3S#0'), moved('hand', 'trick', 'KH#0'), moved('hand', 'trick', 'AH#0'), moved('trick', 'won', 'KH#0', 'AH#0')];
  expect(lastTrick(log, 'trick')).toEqual([card('KH#0'), card('AH#0')]);
  expect(lastTrick([], 'trick')).toEqual([]);
});

group('unplayable', () => {
  const snap = (hand: string[], led: string[], hearts = false) =>
    ({
      def: { turn: { pattern: 'trick' }, zones: [{ id: 'hand', owner: 'each' }] },
      seats: [{ id: 's1', plays: true }],
      turn: 's1',
      rules: { phase: 'play', ...(hearts && { hearts: {} }) },
      zones: { 'hand@s1': { cards: hand.map((id) => ({ id })) }, trick: { cards: led.map((id) => ({ id })) } },
    }) as unknown as Parameters<typeof unplayable>[0];
  it('dims the other suits while you hold the led one; the first Hearts lead is the 2♣', () => {
    expect([...unplayable(snap(['5H#0', '9S#0'], ['2H#0']), 's1')]).toEqual(['9S#0']);
    expect([...unplayable(snap(['5D#0', '9S#0'], ['2H#0']), 's1')]).toEqual([]);
    expect([...unplayable(snap(['2C#0', '9S#0'], [], true), 's1')]).toEqual(['9S#0']);
  });
});
