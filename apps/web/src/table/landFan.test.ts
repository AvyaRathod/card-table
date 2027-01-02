import { expect, it } from 'vitest';
import { fanOf } from './landFan';

it('a hand fits the phone at every size, and every card keeps a strip to touch, raised or not', () => {
  for (const rail of [320, 390, 560])
    for (let n = 1; n <= 12; n++)
      for (const peek of [null, ...Array(n).keys()]) {
        const { cards, at, gap } = fanOf(n, rail, 88, peek);
        for (const [i, c] of cards.entries()) {
          expect(Math.abs(c.x) + 44).toBeLessThanOrEqual(rail / 2 + 1);
          if (i) expect(c.x - cards[i - 1]!.x).toBeGreaterThanOrEqual(10);
          expect(at((i - (n - 1) / 2) * gap)).toBe(i);
        }
      }
});
