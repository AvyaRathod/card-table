import { describe, expect, it } from 'vitest';
import { CardId, formatCardId, parseCardId } from '../src';

describe('CardId', () => {
  it('round-trips standard cards and jokers', () => {
    expect(formatCardId('10', 'H', 1)).toBe('10H#1');
    expect(parseCardId('10H#1')).toEqual({ id: '10H#1', rank: '10', suit: 'H' });
    expect(parseCardId('AS#0')).toEqual({ id: 'AS#0', rank: 'A', suit: 'S' });
    expect(parseCardId(formatCardId('JK', null, 3))).toEqual({ id: 'JK#3', rank: 'JK', suit: null });
  });

  it.each(['1S#0', 'AS', 'AX#0', 'JK', 'AS#01', '11H#0'])('rejects %s', (id) => {
    expect(CardId.safeParse(id).success).toBe(false);
    expect(() => parseCardId(id)).toThrow();
  });
});
