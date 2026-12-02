import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { fixtures } from '../table/fixtures';
import { predict } from './predict';

const [rummy, , bluff] = fixtures;
const hand = { zone: 'hand', seat: 's1' };

describe('predict (optimistic own moves)', () => {
  it('a card played face down into a hidden pile is predicted as a blank, like the room would redact it', () => {
    const evs = predict(bluff!.snapshot, 's1', { type: 'move', from: hand, to: { zone: 'centre' }, cards: { ids: ['2S#0'] } });
    expect(evs).toMatchObject([{ kind: 'moved', positions: [0], cards: [{ hidden: true }] }]);
    const after = engine.reduce(bluff!.snapshot, evs![0]!);
    expect(after.zones['centre']!.cards).toHaveLength(10);
  });

  it('sort predicts the permutation; counter predicts the value', () => {
    const order = [...(rummy!.snapshot.zones['hand@s1']!.cards as { id: string }[])].map((c) => c.id).reverse();
    expect(predict(rummy!.snapshot, 's1', { type: 'sort', zone: hand, order })).toMatchObject([{ kind: 'sorted', perm: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0] }]);
    const snap = { ...rummy!.snapshot, counters: { 'points@s1': 3 } };
    expect(predict(snap, 's1', { type: 'counter', counter: { counter: 'points', seat: 's1' }, delta: 2 })).toMatchObject([{ value: 5 }]);
  });

  it('declines what it cannot know or is not allowed: hidden picks, missing perms, paused game, shuffles', () => {
    const s = rummy!.snapshot;
    expect(predict(s, 's1', { type: 'move', from: { zone: 'draw' }, to: hand, cards: { top: 1 } })).toBeNull();
    expect(predict(s, 's1', { type: 'move', from: hand, to: { zone: 'melds', seat: 's2' }, cards: { ids: ['AS#0'] } })).toBeNull();
    expect(predict({ ...s, phase: 'paused' }, 's1', { type: 'move', from: hand, to: { zone: 'discard' }, cards: { ids: ['AS#0'] } })).toBeNull();
    expect(predict(s, 's1', { type: 'shuffle', zone: hand })).toBeNull();
  });
});
