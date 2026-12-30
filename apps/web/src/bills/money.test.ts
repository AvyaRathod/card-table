import { describe, expect, it } from 'vitest';
import { money, parseMoney } from './money';

const read = (currency: string, texts: Record<string, number | null>) => {
  for (const [text, want] of Object.entries(texts)) {
    const got = parseMoney(text, currency);
    expect([text, typeof got === 'number' ? got : null]).toEqual([text, want]);
  }
};

describe('an amount as staff type it', () => {
  it('INR: rupees and paise, thousands and lakhs', () =>
    read('INR', { '1240': 124000, '1240.5': 124050, '1240.50': 124050, ' 1,240.50 ': 124050, '1,23,456.05': 12345605, '123,456.05': 12345605, '0.07': 7, '0': 0, '007': 700, '10000000': 1_000_000_000, '19.99': 1999, '1.15': 115, '8.29': 829, '1,234': 123400, '1000000000.01': null, '99999999999999999999': null }));
  it('EUR: the comma as decimals', () => read('EUR', { '12,50': 1250, '12,5': 1250, '1.240,50': 124050, '1 240,50': 124050, '1\u00a0240,50': 124050, '1\u202f240,50': 124050, "1'240.50": 124050, '1.240': 124000, '0,5': 50 }));
  it('JPY: no decimals', () => read('JPY', { '1240': 1240, '1,240': 1240, '12,345,678': 12345678, '12.5': null, '12.50': null, '1,240.0': null }));
  it('KWD: three decimals', () => read('KWD', { '1.234': 1234, '12.5': 12500, '1,234.567': 1234567, '1.234,567': 1234567, '1,234': null, '0,500': 500, '1,5': 1500, '1.2345': null }));
  it('what can’t be read exactly is refused', () => {
    read('INR', { '': null, ' ': null, abc: null, '-5': null, '+5': null, '₹50': null, '1e3': null, '1.2.3': null, '1,2,3': null, '12,34': 1234, '12,34,5': null, '1.234.5': null, '1,234,56': null, '0,123': null, '1.2345': null, '5.': null, '.5': null, '1..5': null, '1,234.567': null, '1 2': null, '٣': null, '1,234 567': null });
  });
  it('says what to do', () => {
    expect(parseMoney('1,234', 'KWD')).toEqual({ error: 'Is that 1234 or 1.234? Type it that way, without the comma.' });
    expect(parseMoney('12.50', 'JPY')).toEqual({ error: 'JPY has no decimals. Type it like 1240.' });
    expect(parseMoney('x', 'KWD')).toEqual({ error: 'Type only the number, like 1240.500.' });
  });
});

it('is shown with its own number of decimals', () => {
  expect([money(124050, 'INR'), money(7, 'EUR'), money(0, 'INR'), money(1240, 'JPY'), money(1_000_000_000, 'INR')]).toEqual(['₹1,240.50', '€0.07', '₹0.00', '¥1,240', '₹10,000,000.00']);
  expect(money(1234, 'KWD').replace(/\s/g, ' ')).toBe('KWD 1.234');
  // What is shown reads back as the same amount.
  for (const c of ['INR', 'EUR', 'JPY', 'KWD']) for (const n of [1, 99, 1005, 124050, 123456789]) expect(parseMoney(money(n, c).replace(/^[^\d]+/, ''), c)).toBe(n);
});
