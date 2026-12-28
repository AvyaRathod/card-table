import type { RedactedEvent } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { bluffSpots, claimedSoFar, mostCommonRank, nextIn, roundPlays, say } from './bluffPlays';

const ev = (seq: number, actor: string, action: object, claim: object | null) => ({ kind: 'rules', seq, at: 0, actor, action, view: { claim } }) as unknown as RedactedEvent;
const c = (seat: string, count: number) => ({ seat, rank: '7', count });

describe('Bluff: what the table tells', () => {
  it('adds up the plays of this round, and starts over when the pile is taken', () => {
    const log = [
      ev(1, 's1', { type: 'claim', count: 2, rank: '7' }, c('s1', 2)),
      ev(2, 's2', { type: 'pass' }, c('s1', 2)),
      ev(3, 's2', { type: 'claim', count: 3, rank: '7' }, c('s2', 3)),
    ];
    expect(roundPlays(log).map((p) => [p.seat, p.count])).toEqual([['s1', 2], ['s2', 3]]);
    expect(claimedSoFar(roundPlays(log), c('s2', 3))).toBe(5);
    expect(claimedSoFar([], c('s2', 3))).toBe(3); // reconnected: the log is gone, the open claim is not
    expect(roundPlays([...log, ev(4, 's3', { type: 'challenge' }, null)])).toEqual([]);
  });

  it('says claims the way people do', () => {
    expect([say(3, '5'), say(1, '7'), say(2, '6'), say(2, 'K'), say(1, 'A')]).toEqual(['3 fives', '1 seven', '2 sixes', '2 Kings', '1 Ace']);
  });

  it('suggests the number most of the picked cards have', () => {
    expect(mostCommonRank(['2S#0', '9H#0', '9D#0'])).toBe('9');
    expect(mostCommonRank([])).toBeNull();
  });

  it('skips players who are out when naming the next', () => {
    expect(nextIn(['s1', 's2', 's3'], 's1', ['s2'])).toBe('s3');
    expect(nextIn(['s1', 's2', 's3'], 's3', [])).toBe('s1');
  });

  it('has a seat for every table size, none on top of another', () => {
    for (let k = 1; k <= 7; k++) {
      const at = bluffSpots(k);
      expect(at).toHaveLength(k);
      for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.abs(a.x - b.x) > 0.2 || Math.abs(a.y - b.y) > 0.3).toBe(true);
    }
  });
});
