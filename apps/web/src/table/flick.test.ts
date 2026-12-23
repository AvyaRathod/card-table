import { describe, expect, it } from 'vitest';
import { FLICK_MIN_SPEED, releaseAction, releaseSpeed, turnDelta } from './flick';

describe('turnDelta', () => {
  it('takes the short way round a full turn', () => {
    expect(turnDelta(170, -170)).toBe(20); // crossing 180 is a small step forward, not a 340° jump
    expect(turnDelta(-170, 170)).toBe(-20);
    expect(turnDelta(10, 40)).toBe(30);
    expect(turnDelta(40, 10)).toBe(-30);
  });
});

describe('releaseSpeed', () => {
  it('is the average speed over the last 120 ms before release', () => {
    const samples = [
      { a: 0, t: 1000 },
      { a: 10, t: 1050 },
      { a: 40, t: 1100 },
    ];
    expect(releaseSpeed(samples, 1100)).toBeCloseTo(40 / 100);
  });
  it('reads a pause before letting go as no flick', () => {
    const samples = [
      { a: 0, t: 0 },
      { a: 80, t: 50 },
    ];
    expect(releaseSpeed(samples, 500)).toBe(0); // the movement is older than the window
  });
  it('is zero with fewer than two samples', () => {
    expect(releaseSpeed([{ a: 0, t: 0 }], 10)).toBe(0);
  });
});

describe('releaseAction', () => {
  it('spins on a fast flick, in either direction', () => {
    expect(releaseAction(FLICK_MIN_SPEED, 100)).toBe('spin');
    expect(releaseAction(-FLICK_MIN_SPEED * 2, 100)).toBe('spin');
  });
  it('spins on a tap, however little the finger moved', () => {
    expect(releaseAction(0, 3)).toBe('spin');
  });
  it('settles a slow drag back to where it started', () => {
    expect(releaseAction(0.05, 60)).toBe('settle');
  });
});
