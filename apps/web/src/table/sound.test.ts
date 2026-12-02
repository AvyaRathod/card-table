import type { RedactedEvent } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { shouldChime } from './sound';

const turn = (seat: string, seq: number, at = 1_000) => ({ seq, at, actor: null, kind: 'turn', seat }) as RedactedEvent;

describe('turn chime', () => {
  const log = [turn('s1', 4), turn('s2', 9)];
  it('online: only when a live turn event gives this player the turn', () => {
    expect(shouldChime('mine', 's2', { turn: 's1', seq: 8 }, 's2', log, 2_000)).toBe(true);
    expect(shouldChime('mine', 's3', { turn: 's1', seq: 8 }, 's2', log, 2_000)).toBe(false); // someone else's turn
    expect(shouldChime('mine', 's2', { turn: 's2', seq: 8 }, 's2', log, 2_000)).toBe(false); // no change
  });
  it('never on the first render, a reconnect snapshot, or stale catch-up events', () => {
    expect(shouldChime('mine', 's2', null, 's2', log, 2_000)).toBe(false);
    expect(shouldChime('mine', 's2', { turn: 's1', seq: 20 }, 's2', log, 2_000)).toBe(false); // the turn event is older than what we had
    expect(shouldChime('mine', 's2', { turn: 's1', seq: 8 }, 's2', log, 60_000)).toBe(false);
  });
  it('pass-and-play: every new player, whoever holds the phone', () => {
    expect(shouldChime('any', 's1', { turn: 's1', seq: 8 }, 's2', log, 2_000)).toBe(true);
    expect(shouldChime('off', 's2', { turn: 's1', seq: 8 }, 's2', log, 2_000)).toBe(false);
  });
});
