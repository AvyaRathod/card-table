import { describe, expect, it } from 'vitest';
import { engine } from '@cardtable/engine';
import { allowedIntents, OPTIONS, spinResult, viewOf } from '../src';
import { room } from './harness';

/** Truth or Dare as packages/templates builds it, with a small made-up pack (20 truths, 20 dares). */
const def = {
  schema: 1,
  id: 'truth-or-dare',
  name: 'Truth or Dare',
  players: { min: 2, max: 12 },
  deck: { base: 'text', pack: 'test', prompts: Array(20).fill(1), answers: 20 },
  zones: [
    ...['dares', 'truths', 'usedDares', 'usedTruths'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
  ],
  setup: [{ move: { from: 'dares', to: 'truths', count: 20 } }, { shuffle: 'dares' }, { shuffle: 'truths' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'spin' },
  counters: [],
};

type R = ReturnType<typeof room>;
const t = (r: R) => r.rs.spin!;

describe('spinResult (where the bottle stops)', () => {
  const perm = (seed: number) => {
    // A deterministic shuffle of 16+ distinct ids.
    const ids = Array.from({ length: 20 }, (_, i) => `P${i}#0`);
    let x = seed;
    for (let i = ids.length - 1; i > 0; i--) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      const j = x % (i + 1);
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    return ids;
  };
  it('picks two different players, the answerer opposite the asker', () => {
    for (let n = 2; n <= 12; n++)
      for (let seed = 1; seed < 200; seed++) {
        const { asker, answerer, angle } = spinResult(perm(seed), n);
        expect(asker).not.toBe(answerer);
        expect(asker).toBeGreaterThanOrEqual(0);
        expect(answerer).toBeLessThan(n);
        // The neck points at the asker's slice; the answerer sits nearest the base (neck + 180°).
        const slice = 360 / n;
        const gap = (a: number, b: number) => Math.min(Math.abs(a - b) % 360, 360 - (Math.abs(a - b) % 360));
        expect(gap(angle, asker * slice)).toBeLessThan(slice / 2);
        const base = angle + 180;
        const nearest = Math.min(...Array.from({ length: n }, (_, i) => gap(base, i * slice)));
        expect(gap(base, answerer * slice)).toBeCloseTo(nearest, 6);
        if (n % 2 === 0) expect(answerer).toBe((asker + n / 2) % n);
      }
  });
  it('every player can be the asker', () => {
    const seen = new Set(Array.from({ length: 300 }, (_, s) => spinResult(perm(s + 1), 5).asker));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('Truth or Dare (spin pattern)', () => {
  it('spin → truth or dare → asker picks 1 of 5 → done → next spin', () => {
    const r = room(def, 4, 7);
    expect(t(r)).toMatchObject({ step: 'spin', spins: 0 });
    expect(r.state.turn).toBe('s1');
    // The turn holder (or the host) spins; others can't.
    expect(r.rule('s3', { type: 'spin' })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'spin' }).ok).toBe(true);
    const { asker, answerer } = t(r);
    expect(t(r)).toMatchObject({ step: 'choose', spins: 1 });
    expect(asker).not.toBe(answerer);
    expect(r.state.turn).toBe(answerer);

    // Only the answerer chooses.
    expect(r.rule(asker!, { type: 'choose', dare: true })).toMatchObject({ ok: false });
    expect(r.rule(answerer!, { type: 'choose', dare: true }).ok).toBe(true);
    expect(t(r)).toMatchObject({ step: 'pick', dare: true });
    expect(r.state.turn).toBe(asker);
    const options = r.hand(asker!);
    expect(options).toHaveLength(OPTIONS);
    expect(options.every((id) => id.startsWith('A'))).toBe(true); // dares

    // Shuffle twice for new options, then no more.
    expect(r.rule(asker!, { type: 'redraw' }).ok).toBe(true);
    expect(r.hand(asker!)).toHaveLength(OPTIONS);
    expect(r.hand(asker!)).not.toEqual(options);
    expect(r.rule(asker!, { type: 'redraw' }).ok).toBe(true);
    expect(r.rule(asker!, { type: 'redraw' })).toMatchObject({ ok: false });

    // Only the asker picks, and only one of their options.
    const pick = r.hand(asker!)[2]!;
    expect(r.rule(answerer!, { type: 'ask', card: pick })).toMatchObject({ ok: false });
    expect(r.rule(asker!, { type: 'ask', card: options.find((o) => !r.hand(asker!).includes(o))! })).toMatchObject({ ok: false });
    expect(r.rule(asker!, { type: 'ask', card: pick }).ok).toBe(true);
    expect(t(r)).toMatchObject({ step: 'perform', prompt: pick });
    expect(r.state.zones.prompt!.cards).toEqual([{ id: pick, faceUp: true }]);

    // Only the asker says done.
    expect(r.rule(answerer!, { type: 'done' })).toMatchObject({ ok: false });
    expect(allowedIntents(r.def, r.state, r.rs, answerer!).map((a) => a.type)).toEqual(['pass']);
    expect(r.rule(asker!, { type: 'done' }).ok).toBe(true);
    expect(t(r)).toMatchObject({ step: 'spin', prompt: null, dare: null, redraws: 0 });
    expect(r.hand(asker!)).toEqual([]);
    expect(r.state.zones.prompt!.cards).toEqual([]);
    expect(r.state.turn).toBe(asker); // the asker spins next
    // No cards lost: 40 in the piles.
    const all = ['dares', 'truths', 'usedDares', 'usedTruths'].reduce((n, z) => n + r.state.zones[z]!.cards.length, 0);
    expect(all).toBe(40);
  });

  it('the answerer never sees the options until one is picked', () => {
    const r = room(def, 3, 2);
    r.rule('s1', { type: 'spin' });
    const { asker, answerer } = t(r);
    const n = r.events.length;
    r.rule(answerer!, { type: 'choose', dare: false });
    const deal = r.events.slice(n);
    const theirs = engine.redactState(r.state, answerer!).zones[`hand@${asker}`]!.cards;
    expect(theirs).toHaveLength(OPTIONS);
    expect(theirs.every((c) => !('id' in c))).toBe(true);
    expect(JSON.stringify(viewOf(r.rs))).not.toMatch(/P\d+#/);
    // Nor in the events they receive.
    for (const e of deal) expect(JSON.stringify(engine.redactEvent(e, answerer!, r.state))).not.toMatch(/P\d+#/);
    // The asker sees them.
    expect(engine.redactState(r.state, asker!).zones[`hand@${asker}`]!.cards.every((c) => 'id' in c)).toBe(true);
    const pick = r.hand(asker!)[0]!;
    r.rule(asker!, { type: 'ask', card: pick });
    expect(engine.redactState(r.state, answerer!).zones.prompt!.cards).toEqual([{ id: pick, faceUp: true }]);
  });

  it('pass counts for the answerer and starts the next spin', () => {
    const r = room(def, 2, 5);
    r.rule('s1', { type: 'spin' });
    const { asker, answerer } = t(r);
    expect([asker, answerer].sort()).toEqual(['s1', 's2']);
    r.rule(answerer!, { type: 'choose', dare: true });
    r.rule(asker!, { type: 'ask', card: r.hand(asker!)[0]! });
    expect(r.rule(answerer!, { type: 'pass' }).ok).toBe(true);
    expect(t(r)).toMatchObject({ step: 'spin', passes: { [answerer!]: 1 } });
  });

  it('many rounds keep going (piles refill)', () => {
    const r = room(def, 5, 9);
    for (let i = 0; i < 30; i++) {
      expect(r.rule(r.state.turn!, { type: 'spin' }).ok).toBe(true);
      const { asker, answerer } = t(r);
      r.rule(answerer!, { type: 'choose', dare: i % 2 === 0 });
      expect(r.hand(asker!)).toHaveLength(OPTIONS);
      expect(r.rule(asker!, { type: 'ask', card: r.hand(asker!)[0]! }).ok).toBe(true);
      expect(r.rule(asker!, { type: 'done' }).ok).toBe(true);
    }
    expect(t(r).spins).toBe(30);
  });
});
