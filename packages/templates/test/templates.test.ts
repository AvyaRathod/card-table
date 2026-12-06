import { describe, expect, it } from 'vitest';
import { type Event, GameDef, type Seat } from '@cardtable/schema';
import { engine, seededRng } from '@cardtable/engine';
import { HELP, MIN_ANSWERS, PACKS, bluff, cleanAnswers, withCustomAnswers, bluffPlain, fillBlankDef, judgementDef, judgementRounds, rummy, rulesFor, klondikeDef, teenPatti, templates } from '../src';

const seats = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `P${i + 1}`, role: i ? 'player' : 'gm', plays: true }));

/** init + commit all setup events; returns the post-setup state. */
function start(def: GameDef, players: number) {
  const { state, events } = engine.init(def, seats(players), seededRng(9));
  return events.reduce((s, b, i) => engine.reduce(s, { ...b, seq: i + 1, at: 0, actor: null } as Event), state);
}
const count = (s: ReturnType<typeof start>, key: string) => s.zones[key]!.cards.length;

describe('templates', () => {
  it('all parse with the schema and have unique ids', () => {
    for (const t of templates) expect(GameDef.parse(t)).toEqual(t);
    expect(new Set(templates.map((t) => t.id)).size).toBe(templates.length);
  });

  it('all run init + setup at min and max players, keeping every card', () => {
    for (const t of templates)
      for (const n of [t.players.min, t.players.max]) {
        const s = start(t, n);
        const ids = Object.values(s.zones).flatMap((z) => z.cards.map((c) => c.id));
        expect(new Set(ids).size).toBe(ids.length);
        expect(s.turn).toBe('s1');
      }
  });

  it('Fill the Blank: every pack builds, 7 answers each, one face-up prompt; pack sizes and blanks', () => {
    for (const pack of ['family', 'spicy', 'nsfw'] as const) {
      const def = fillBlankDef({ pack, target: 5, vote: true, rando: true });
      expect(GameDef.parse(def)).toEqual(def);
      const s = start(def, 10);
      for (let i = 1; i <= 10; i++) expect(count(s, `hand@s${i}`)).toBe(7);
      expect(s.zones.prompt!.cards).toEqual([expect.objectContaining({ faceUp: true })]);
      expect(s.zones.prompt!.cards[0]!.id).toMatch(/^P\d+#0$/);
      const p = PACKS[pack]!;
      expect(p.prompts.length).toBeGreaterThanOrEqual(50);
      expect(p.answers.length).toBeGreaterThanOrEqual(150);
      expect(new Set(p.answers).size).toBe(p.answers.length);
      expect(p.prompts.filter((t) => (t.match(/___/g) ?? []).length === 2).length).toBeGreaterThanOrEqual(5);
    }
  });

  it('Fill the Blank custom answers: cleaned, snapshotted as the last answer ids, Zod-checked', () => {
    expect(cleanAnswers([' A cat ', 'a CAT', '', '   ', 'x'.repeat(200)])).toEqual(['A cat', 'x'.repeat(150)]);
    expect(cleanAnswers(Array.from({ length: 1200 }, (_, i) => `c${i}`))).toHaveLength(1000);
    const base = fillBlankDef();
    const n = PACKS.family!.answers.length;
    const mine = Array.from({ length: MIN_ANSWERS }, (_, i) => `Mine ${i}`);
    expect(withCustomAnswers(base, 'pack', mine)).toBe(base);
    const shared = GameDef.parse(withCustomAnswers(base, 'shared', mine));
    expect(shared.deck).toMatchObject({ answers: MIN_ANSWERS, customAnswers: mine });
    expect(shared.players).toEqual({ min: 3, max: 3 });
    const s = start(shared, 3);
    for (let i = 1; i <= 3; i++) expect(count(s, `hand@s${i}`)).toBe(7);
    const both = GameDef.parse(withCustomAnswers(base, 'both', mine));
    expect(both.deck).toMatchObject({ answers: n + MIN_ANSWERS });
    expect(both.players.max).toBe(10);
    // Too few: players.max < min, so the def is refused.
    expect(GameDef.safeParse(withCustomAnswers(base, 'shared', mine.slice(1))).success).toBe(false);
    // The trust boundary: limits and case-insensitive dedupe, and no more custom cards than answers.
    const deck = (customAnswers: string[], answers = n + customAnswers.length) => GameDef.safeParse({ ...base, deck: { ...base.deck, answers, customAnswers } }).success;
    expect(deck(['ok', 'fine'])).toBe(true);
    expect(deck(['Same', 'same'])).toBe(false);
    expect(deck(['x'.repeat(151)])).toBe(false);
    expect(deck(['  '])).toBe(false);
    expect(deck(Array.from({ length: 1001 }, (_, i) => `c${i}`))).toBe(false);
    expect(deck(['a', 'b'], 1)).toBe(false);
  });

  it('Rummy: 106 cards, 13 per hand, 1 face-up discard', () => {
    const s = start(rummy, 4);
    expect(Object.values(s.zones).flatMap((z) => z.cards)).toHaveLength(106);
    for (let i = 1; i <= 4; i++) expect(count(s, `hand@s${i}`)).toBe(13);
    expect(s.zones.discard!.cards).toEqual([expect.objectContaining({ faceUp: true })]);
    expect(count(s, 'draw')).toBe(106 - 52 - 1);
  });

  it('Teen Patti: 3 face-down cards each, chips and pot', () => {
    const s = start(teenPatti, 5);
    for (let i = 1; i <= 5; i++) expect(s.zones[`hand@s${i}`]!.cards.map((c) => c.faceUp)).toEqual([false, false, false]);
    expect(s.counters).toMatchObject({ pot: 0, 'chips@s1': 100 });
  });

  it('Bluff: the whole deck is dealt out', () => {
    const s = start(bluff, 5);
    expect(count(s, 'draw')).toBe(0);
    expect([1, 2, 3, 4, 5].map((i) => count(s, `hand@s${i}`))).toEqual([11, 11, 10, 10, 10]);
  });

  it('Solitaire: tableau pile n has n cards with only the top face up; 24 in stock', () => {
    const s = start(klondikeDef(), 1);
    for (let n = 1; n <= 7; n++) expect(s.zones[`t${n}`]!.cards.map((c) => c.faceUp)).toEqual([...Array(n - 1).fill(false), true]);
    expect(count(s, 'stock')).toBe(24);
    expect(count(s, 'waste')).toBe(0);
  });

  it('Judgement options: round lists, max cards caps the seats, scoring and the blind round', () => {
    expect(judgementRounds()).toEqual([7, 6, 5, 4, 3, 2, 1, 1]);
    expect(judgementRounds('down', 3)).toEqual([3, 2, 1]);
    expect(judgementRounds('downUp', 3)).toEqual([3, 2, 1, 2, 3]);
    const big = judgementDef({ rounds: 'downUp', maxCards: 13, scoring: 'tenPlusBid' });
    expect(GameDef.parse(big)).toEqual(big);
    expect(big.players).toEqual({ min: 3, max: 4 });
    expect(big.setup[1]).toMatchObject({ deal: { count: 13, byRound: judgementRounds('downUp', 13) } });
    expect(big.turn).toMatchObject({ bids: { scoring: 'tenPlusBid', blindLast: false } });
    const s = start(big, 4);
    expect(count(s, 'hand@s4')).toBe(13);
  });

  it('Bluff is a rules game (play-and-claim, enforced turns); bluffPlain keeps the old plain table', () => {
    expect(bluff.turn).toMatchObject({ pattern: 'play-and-claim', playTo: 'centre', clearTo: 'out' });
    expect(bluff.turns.enforce).toBe(true);
    expect(bluff.rules).toHaveLength(4);
    expect(GameDef.parse(bluffPlain)).toEqual(bluffPlain);
    expect(bluffPlain.turn).toBeUndefined();
  });
});

describe('how to play', () => {
  it('every template has help, with a plain name for every zone', () => {
    for (const t of templates) {
      const h = rulesFor(t)!;
      expect(h.summary && h.goal && h.onYourTurn.length && h.winning.length && h.appChecks).toBeTruthy();
      for (const z of t.zones) expect(h.zones[z.id]?.name, `${t.id}.${z.id}`).toBeTruthy();
    }
  });
  it('rulesFor finds a registered game\'s help (no prefix guessing) and falls back to notes', () => {
    expect(rulesFor({ id: 'teen-patti-blind' })).toBeNull();
    expect(rulesFor({ id: 'teen-patti' })).toBe(HELP.teenPatti);
    expect(rulesFor({ id: 'x', notes: ['Play fair'] })?.onYourTurn).toEqual(['Play fair']);
    expect(rulesFor({ id: 'x' })).toBeNull();
  });
});
