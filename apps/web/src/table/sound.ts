import type { RedactedEvent, SeatId } from '@cardtable/schema';

/** Whose turn changes chime: `mine` = only when it becomes this device's player's turn (online); `any` = every new player (pass-and-play: hand the phone over). */
export type TurnSound = 'mine' | 'any' | 'off';

/** A turn event older than this is catch-up after a reconnect, not news. */
const FRESH_MS = 10_000;

/**
 * Chime when the turn moved to a new player through a live `turn` event: not on the first render (initial snapshot),
 * not when a snapshot replaced the table (reconnect), not for events replayed long after they happened.
 */
export function shouldChime(mode: TurnSound, viewer: SeatId, prev: { turn: SeatId | null; seq: number } | null, turn: SeatId | null, log: RedactedEvent[], now: number): boolean {
  if (mode === 'off' || !prev || !turn || turn === prev.turn || (mode === 'mine' && turn !== viewer)) return false;
  const ev = log.findLast((e) => e.kind === 'turn');
  return !!ev && ev.kind === 'turn' && ev.seat === turn && ev.seq > prev.seq && now - ev.at < FRESH_MS;
}

let ctx: AudioContext | null = null;

/** Phones keep audio locked until a user gesture: call from the first pointerdown. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {} // no Web Audio: stay silent
}

/** A short, soft two-note chime made with Web Audio (no sound file). Silent until unlocked. */
export function turnChime() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  for (const [i, freq] of [660, 880].entries()) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const at = t + i * 0.12;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.08, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.32);
  }
}
