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

/** The player's sound setting (this device), for games with their own sounds and a button to turn them off. */
const SOUND_KEY = 'cardtable-solitaire-sound';
/** Storage can throw (private mode, blocked site data): sound just stays on. */
export const soundOn = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
};
export function saveSound(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {}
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

/** A burst of noise through a filter that sweeps from one pitch to another: a whoosh, a boom or a splash. */
function noise(c: AudioContext, at: number, secs: number, type: BiquadFilterType, from: number, to: number, volume: number, attack = 0.01) {
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * secs), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + secs);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + secs);
  src.connect(filter).connect(gain).connect(c.destination);
  src.start(at);
}

/** Sea Battle: a missile flies for `flight` seconds, then hits (a boom, longer when it sinks a ship) or splashes. */
export function missileSound(result: 'miss' | 'hit' | 'sunk', flight: number) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  if (flight) noise(ctx, t, flight, 'bandpass', 2600, 500, 0.12, flight * 0.4);
  const at = t + flight;
  if (result === 'miss') return noise(ctx, at, 0.45, 'bandpass', 900, 2400, 0.14);
  const secs = result === 'sunk' ? 1.3 : 0.6;
  noise(ctx, at, secs, 'lowpass', 1400, 60, 0.4);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(130, at);
  osc.frequency.exponentialRampToValueAtTime(32, at + secs);
  gain.gain.setValueAtTime(0.3, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + secs);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + secs);
}

/** One plain note that fades away, sliding to `to` if given. Starts `after` seconds from now. */
export function note(freq: number, { to = freq, decay, volume, wave = 'sine', after = 0 }: { to?: number; decay: number; volume: number; wave?: OscillatorType; after?: number }) {
  if (!ctx || ctx.state !== 'running') return;
  const at = ctx.currentTime + after;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + decay);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.004); // no click at the start
  gain.gain.setTargetAtTime(0.0001, at + 0.004, decay / 3);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + decay * 2);
}
