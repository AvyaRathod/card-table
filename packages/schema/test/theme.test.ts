import { describe, expect, it } from 'vitest';
import { CafeEdit, OfferPatch, Theme, contrast, minorUnits, themeProblems } from '../src';

const base: Theme = {
  v: 1, page: '#ffffff', card: '#f4f4f4', text: '#111111', button: '#0b5d3b', accent: '#c8f26a', table: '#0b5d3b', tableText: '#ffffff',
  cardBack: '#c23b22', cardBackDetail: '#ffffff', cardBackPattern: 'lattice', font: 'inter', corners: 'soft', gameColours: 'own', poweredBy: true,
};

describe('theme', () => {
  it('measures contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
  it('a readable look has no problems; an unreadable one says what and offers a colour that passes', () => {
    expect(themeProblems(base)).toEqual([]);
    const [p, ...rest] = themeProblems({ ...base, text: '#cccccc' });
    expect(rest).toEqual([]);
    expect(p!.field).toBe('text');
    expect(themeProblems({ ...base, text: p!.fix! })).toEqual([]);
  });
  it('takes only plain colours', () => {
    for (const page of ['red', '#fff', 'url(x)', '#ffffff;}body{display:none']) expect(Theme.safeParse({ ...base, page }).success).toBe(false);
  });
});

describe('cafe settings', () => {
  it('checks Wi-Fi and web address, and refuses fields a cafe admin may not change', () => {
    const ok = (v: unknown) => CafeEdit.safeParse(v).success;
    expect(ok({ wifi: { name: 'Guest', password: '' } })).toBe(true);
    expect(ok({ wifi: { name: 'Guest', password: 'short' } })).toBe(false);
    expect(ok({ wifi: { name: 'é'.repeat(17), password: '' } })).toBe(false);
    expect(ok({ website: 'javascript:alert(1)' })).toBe(false);
    expect(ok({ timezone: 'Mars/Base' })).toBe(false);
    expect(ok({ timezone: '+05:30' })).toBe(false);
    expect(ok({ status: 'active' })).toBe(false);
  });
});

describe('offers and bills', () => {
  it('takes real days only', () => {
    expect(OfferPatch.safeParse({ from: '2028-02-29' }).success).toBe(true);
    for (const from of ['2026-02-30', '2026-13-01', '2026-1-1', '0000-00-00']) expect(OfferPatch.safeParse({ from }).success).toBe(false);
  });
  it('knows how many minor units a currency has', () => {
    expect(['INR', 'EUR', 'IDR', 'JPY', 'KWD'].map(minorUnits)).toEqual([100, 100, 100, 1, 1000]);
  });
});
