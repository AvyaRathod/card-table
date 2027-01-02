// The fan of a hand of cards, ported from github.com/aarsh-mehta/mono-deal (client/src/utils/peek-fan.ts).

const MARGIN = 8;
const MAX_TILT = 8;
const TILT = 1.6;
/** Neighbours stay at least this far apart (px), so every card keeps a strip to touch. */
const MIN_GAP = 10;
/** The same while one card is raised. */
const MIN_STEP = 16;

/** Where each of `n` cards `w` wide lies on a rail `rail` wide, with card `peek` raised: `x` from the middle, `tilt` in degrees, `z` on top of its neighbours. `gap` = the distance between two cards at rest. */
export function fanOf(n: number, rail: number, w: number, peek: number | null) {
  const mid = (n - 1) / 2;
  const tilt = Math.min(TILT, mid > 0 ? MAX_TILT / mid : TILT);
  const swing = ((w * 370) / 220) * Math.sin((mid * tilt * Math.PI) / 180);
  const room = Math.max(220, rail - 2 * MARGIN);
  const spare = Math.min(w * 0.45, room * 0.12);
  const gap = n < 2 ? w : Math.max(MIN_GAP, Math.min(w * 0.6, (room - w - swing * 2) / (n - 1)));
  const push = Math.max(w * 0.3 - gap + 8, Math.min(gap * 0.9 + 12, spare), 0);
  // The push fades with distance, but never so fast that the cards beside the raised one are squeezed under it.
  const pushes = [0];
  for (let d = 1; d <= n; d++) pushes.push(d === 1 ? push : Math.max(push / (d * 0.6), pushes[d - 1]! - (gap - Math.min(gap, MIN_STEP))));
  const dense = n > 2 && 2 * gap + pushes[2]! < w + Math.min(gap, MIN_STEP);
  const cards = Array.from({ length: n }, (_, i) => {
    const d = peek === null ? 0 : i - peek;
    // At rest the fan fills the rail; pushed aside, the outer cards stop at its edge.
    const edge = (left: number) => (rail - w) / 2 - left * Math.min(gap, MIN_STEP);
    const x = (i - mid) * gap + Math.sign(d) * pushes[Math.abs(d)]!;
    return {
      x: d > 0 ? Math.min(x, edge(n - 1 - i)) : Math.max(x, -edge(i)),
      tilt: i === peek ? 0 : (i - mid) * tilt,
      z: i === peek ? 100 : d > 0 && dense ? 100 - d : i,
    };
  });
  /** The card whose place is nearest to `x` from the middle. */
  const at = (x: number) => Math.max(0, Math.min(n - 1, Math.round(x / gap + mid)));
  return { gap, cards, at };
}
