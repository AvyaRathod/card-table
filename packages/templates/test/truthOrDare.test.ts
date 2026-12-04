import { describe, expect, it } from 'vitest';
import { GameDef } from '@cardtable/schema';
import { TOD_PACKS, truthOrDareDef } from '../src';

const couples = TOD_PACKS['tod-couples']!;
const singles = TOD_PACKS['tod-singles']!;
const all = (p: typeof couples) => [...p.prompts, ...p.answers];

describe('Truth or Dare decks', () => {
  it('both modes have plenty of short, unique truths and dares', () => {
    for (const p of [couples, singles]) {
      expect(p.prompts.length).toBeGreaterThanOrEqual(75);
      expect(p.answers.length).toBeGreaterThanOrEqual(75);
      const lines = all(p).map((l) => l.toLowerCase());
      expect(new Set(lines).size).toBe(lines.length);
      for (const l of all(p)) expect(l.length).toBeLessThanOrEqual(100);
    }
  });

  it('the two modes are different decks', () => {
    const c = new Set(all(couples));
    expect(all(singles).filter((l) => c.has(l))).toEqual([]);
  });

  it('couples: anything physical or flirty is with your partner, never anyone else', () => {
    const physical = /kiss|touch|lap|massage|lick|make out|spoon|nibble|blow|flirt|seduc|lips|neck|body shot|heaven|footsie|hug|cuddle|dance/i;
    const others = /willing|someone|anyone|player|person|stranger|crush|\bex\b|in this room|who here/i;
    for (const l of all(couples)) {
      expect(l, l).not.toMatch(others);
      if (physical.test(l)) expect(l, l).toMatch(/partner|you two|together/i);
    }
  });

  it('singles: dares with someone else name a willing player', () => {
    const withOther = /\b(kiss|lap dance|massage|make out|spoon|body shot|heaven)\b/i;
    for (const l of singles.answers) if (withOther.test(l) && !/your own|a chair|a pillow/i.test(l)) expect(l, l).toMatch(/willing|up for it|the asker/i);
  });

  it('defs parse, one per mode', () => {
    for (const m of ['couples', 'singles'] as const) {
      const d = truthOrDareDef(m);
      expect(GameDef.parse(d)).toEqual(d);
      expect(d.deck).toMatchObject({ base: 'text', pack: `tod-${m}` });
    }
  });
});
