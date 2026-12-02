/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CardId } from '@cardtable/schema';
import { buildDeck, cryptoRng, deckHash, randomInt, seededRng, shuffle, verifyDeck } from '../src';

describe('deck', () => {
  it('builds the Rummy deck: 2 copies + 2 jokers = 106 unique valid ids', () => {
    const ids = buildDeck({ base: 'standard52', copies: 2, jokers: 2 });
    expect(ids).toHaveLength(106);
    expect(new Set(ids).size).toBe(106);
    ids.forEach((id) => CardId.parse(id));
    expect(ids).toContain('10H#1');
    expect(ids.slice(-2)).toEqual(['JK#0', 'JK#1']);
  });

  it('removes ranks', () => {
    const ids = buildDeck({ base: 'standard52', copies: 1, jokers: 0, removeRanks: ['2', '3', '4', '5', '6'] });
    expect(ids).toHaveLength(32);
    expect(ids.some((id) => id.startsWith('2'))).toBe(false);
  });
});

describe('shuffle', () => {
  const deck = buildDeck({ base: 'standard52', copies: 1, jokers: 0 });

  it('is deterministic with a seeded RNG and is a permutation', () => {
    const a = shuffle(deck, seededRng(42));
    expect(a).toEqual(shuffle(deck, seededRng(42)));
    expect(a).not.toEqual(shuffle(deck, seededRng(43)));
    expect([...a].sort()).toEqual([...deck].sort());
    expect(a).not.toEqual(deck);
  });

  it('cryptoRng works here and randomInt stays in range', () => {
    const rng = cryptoRng();
    for (let i = 0; i < 1000; i++) {
      const x = randomInt(rng, 7);
      expect(x >= 0 && x < 7 && Number.isInteger(x)).toBe(true);
    }
    expect(shuffle(deck, rng)).toHaveLength(52);
  });

  it('is roughly uniform (first card position over many shuffles)', () => {
    const rng = seededRng(7);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) counts[shuffle([0, 1, 2, 3], rng)[0]!]!++;
    counts.forEach((c) => expect(c).toBeGreaterThan(850));
  });

  it('never uses Math.random in engine source', () => {
    const dir = new URL('../src/', import.meta.url);
    for (const f of readdirSync(dir)) expect(readFileSync(new URL(f, dir), 'utf8')).not.toMatch(/Math\.random/);
  });
});

describe('deck hash', () => {
  it('verifies the revealed order and salt, and rejects any change', () => {
    const order = buildDeck({ base: 'standard52', copies: 1, jokers: 0 });
    const h = deckHash(order, 'salt');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyDeck(h, order, 'salt')).toBe(true);
    expect(verifyDeck(h, order, 'salt2')).toBe(false);
    expect(verifyDeck(h, [order[1]!, order[0]!, ...order.slice(2)], 'salt')).toBe(false);
  });
});

describe('dealEvenly', () => {
  it('drops 2s (clubs first) until the deck splits evenly', () => {
    const d = { base: 'standard52' as const, copies: 1, jokers: 0, dealEvenly: true };
    expect(buildDeck(d, 4)).toHaveLength(52);
    expect(buildDeck(d, 5)).toHaveLength(50);
    expect(buildDeck(d, 5)).not.toContain('2C#0');
    expect(buildDeck(d, 5)).not.toContain('2D#0');
    expect(buildDeck(d, 6)).toHaveLength(48);
    expect(buildDeck(d, 7)).toHaveLength(49);
    expect(buildDeck(d, 7)).toContain('2S#0');
    expect(buildDeck({ ...d, dealEvenly: false }, 5)).toHaveLength(52);
  });
});
