/**
 * Flick-to-spin maths for the Truth or Dare bottle. Pure functions, so the gesture rules are tested without a browser.
 * A flick only asks the server to spin: where the bottle lands is still decided by the rules engine.
 */

/** Release speed, in degrees per millisecond, that counts as a flick (about a turn a second). */
export const FLICK_MIN_SPEED = 0.35;
/** A press that moves less than this (degrees) is a tap, and a tap also spins. */
export const TAP_MAX_TRAVEL = 8;
/** Only the last this-many milliseconds before release decide the speed, so a pause before letting go reads as no flick. */
export const SPEED_WINDOW_MS = 120;

/** The signed change of pointer angle from `from` to `to`, in (-180, 180]: a turn never counts as going the long way round. */
export const turnDelta = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** Samples are `a` = how far the bottle has been dragged (degrees, unwrapped) at time `t` (ms). */
export type Sample = { a: number; t: number };

/** Average speed (degrees per millisecond) over the samples inside the last SPEED_WINDOW_MS before `now`; 0 when there is not enough motion. */
export function releaseSpeed(samples: readonly Sample[], now: number): number {
  const recent = samples.filter((s) => now - s.t <= SPEED_WINDOW_MS);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const dt = last.t - first.t;
  return dt > 0 ? (last.a - first.a) / dt : 0;
}

/**
 * What a release means: `spin` for a flick (fast enough, either direction) or a tap, `settle` for a slow drag
 * that lets the bottle fall back to where it was.
 */
export function releaseAction(speed: number, travelled: number): 'spin' | 'settle' {
  return Math.abs(speed) >= FLICK_MIN_SPEED || travelled <= TAP_MAX_TRAVEL ? 'spin' : 'settle';
}
