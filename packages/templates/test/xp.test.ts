import { describe, expect, it } from 'vitest';
import { XP, levelOf, xpFor, xpToNext } from '../src/xp';

describe('xp', () => {
  it('pays for finishing, more for winning and for company; never less than the finish', () => {
    expect(xpFor({ won: null, players: 1 })).toBe(XP.finish);
    expect(xpFor({ won: false, players: 4 })).toBe(XP.finish + 3 * XP.perOther);
    expect(xpFor({ won: true, players: 4 })).toBe(XP.finish + XP.win + 3 * XP.perOther);
    expect(xpFor({ won: true, players: 40 })).toBe(XP.finish + XP.win + XP.othersMax * XP.perOther);
    for (const players of [-3, 0, 0.5, Number.NaN]) expect(xpFor({ won: false, players })).toBeGreaterThanOrEqual(XP.finish);
  });

  it('levels start at 1 and ask a little more each time', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 100 });
    expect(levelOf(-50)).toEqual({ level: 1, into: 0, need: 100 });
    expect(levelOf(99)).toEqual({ level: 1, into: 99, need: 100 });
    expect(levelOf(100)).toEqual({ level: 2, into: 0, need: 150 });
    expect(levelOf(100 + 150 + 10)).toEqual({ level: 3, into: 10, need: 200 });
    let total = 0;
    for (let l = 1; l < 20; l++) total += xpToNext(l);
    expect(levelOf(total).level).toBe(20);
  });
});
