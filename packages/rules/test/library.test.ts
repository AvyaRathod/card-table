import { describe, expect, it } from 'vitest';
import { type Card, GameDef, parseCardId } from '@cardtable/schema';
import { minDeadwood, notesOf, teenPattiScore } from '../src';
import { compareScores } from '../src/forms';
import { id, room } from './harness';
import g01 from './fixtures/01-teen-patti.json';
import g02 from './fixtures/02-andar-bahar.json';
import g03 from './fixtures/03-rummy-13.json';
import g04 from './fixtures/04-gin-rummy.json';
import g05 from './fixtures/05-bluff.json';
import g06 from './fixtures/06-klondike.json';
import g07 from './fixtures/07-snap.json';
import g08 from './fixtures/08-crazy-eights.json';
import g09 from './fixtures/09-uno-style.json';
import g10 from './fixtures/10-hearts.json';
import g11 from './fixtures/11-mendikot.json';
import g12 from './fixtures/12-court-piece.json';
import g13 from './fixtures/13-twenty-nine.json';
import g14 from './fixtures/14-kachuful.json';
import g15 from './fixtures/15-gadha.json';

const games = [g01, g02, g03, g04, g05, g06, g07, g08, g09, g10, g11, g12, g13, g14, g15];
const cards = (...codes: string[]): Card[] => codes.map((c) => (c === 'JK' ? parseCardId('JK#0') : parseCardId(id(c))));

describe('F2 rule library (15 games)', () => {
  it.each(games.map((g) => [g.name, g] as const))('%s parses and starts over the engine', (_n, g) => {
    const def = GameDef.parse(g);
    expect(def.rules?.length).toBeGreaterThan(0);
    const r = room(g, def.players.min);
    expect(r.state.phase).toBe('playing');
    expect(r.log.filter((l) => l.includes('skipped'))).toEqual([]);
  });

  it('at least 12 of 15 games need at most 1 Note', () => {
    const counts = games.map((g) => notesOf(GameDef.parse(g)).length);
    expect(counts.filter((n) => n <= 1).length).toBeGreaterThanOrEqual(12);
    expect(counts.filter((n) => n <= 1).length).toBe(13); // F2's own count: Teen Patti and 29 fail
  });
});

describe('evaluator', () => {
  const opts = { groups: 'setOrRun' as const, size: 3, ace: 'both' as const, isWild: (c: Card) => c.rank === 'JK', value: (c: Card) => (c.rank === 'JK' ? 0 : 10) };

  it('forms / deadwood: sets, runs, ace both, wilds, pure-run minimums', () => {
    expect(minDeadwood(cards('QH', 'KH', 'AH', '2C', '2D', '2S'), opts)).toBe(0);
    expect(minDeadwood(cards('QH', 'KH', 'AH', '2C', '2D', '9S'), opts)).toBe(30);
    expect(minDeadwood(cards('KH', 'AH', '2H'), opts)).toBe(30); // no wrap-around
    expect(minDeadwood(cards('4H', 'JK', '6H'), opts)).toBe(0);
    expect(minDeadwood(cards('4H', 'JK', '6H'), { ...opts, minPureRuns: 1 })).toBe(Infinity);
    expect(minDeadwood(cards('4H', '5H', '6H', '9C', '9D', 'JK'), { ...opts, minRuns: 1, minPureRuns: 1 })).toBe(0);
  });

  it('Teen Patti order: trail > pure sequence > sequence > colour > pair > high; AKQ > A23 > KQJ', () => {
    const s = (...c: string[]) => teenPattiScore(cards(...c));
    const ranked = [s('7H', '7S', '7D'), s('AH', 'KH', 'QH'), s('AH', '2H', '3H'), s('KH', 'QH', 'JH'), s('4C', '5D', '6H'), s('2S', '7S', '9S'), s('9C', '9D', '2H'), s('AC', '9D', '2H')];
    for (let i = 1; i < ranked.length; i++) expect(compareScores(ranked[i - 1]!, ranked[i]!)).toBeGreaterThan(0);
  });

  it('a broken rule degrades to warn, never block, and never throws', () => {
    const bad = JSON.parse(JSON.stringify(g08));
    bad.rules = [{ mode: 'block', legal: { cmp: [{ count: 'nowhere' }, 'eq', 0] } }, { when: 'played', then: { points: { who: 'self', add: 1 } } }];
    const r = room(bad, 2);
    const s2card = r.hand('s2')[0]!;
    r.act('s1', { type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: [r.hand('s1')[0]!] } });
    const v = r.check('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [s2card] } });
    expect(v.verdict).toBe('warn');
    expect(v.messages[0]).toMatch(/could not be checked: no zone "nowhere"/);
    expect(r.log.some((l) => /rule 2 skipped: no counter "points"/.test(l))).toBe(true);
  });
});
