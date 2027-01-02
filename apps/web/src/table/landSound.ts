import type { RulesView, SeatId } from '@cardtable/schema';
import { note, soundOn } from './sound';

// Land Grab's sounds and vibrations: the "Hum" set of github.com/aarsh-mehta/mono-deal (useSoundManager.ts, useHaptics.ts).

type Hum = readonly [notes: readonly number[], gap: number, volume: number, decay: number, slideTo?: number];
const SOUNDS = {
  card: [[220], 0, 0.16, 0.4],
  action: [[220, 277], 0.16, 0.2, 0.4],
  no: [[196], 0, 0.2, 0.7, 98],
  pay: [[165, 196, 247], 0.16, 0.2, 0.4],
  rent: [[196, 220, 196], 0.18, 0.2, 0.4],
  steal: [[110, 165, 220, 294], 0.13, 0.2, 0.35],
  set: [[196, 247, 294, 392], 0.18, 0.22, 0.45],
  turn: [[196, 247, 294], 0.18, 0.2, 0.4],
  win: [[196, 247, 294, 392, 494], 0.22, 0.24, 0.5],
  lose: [[165], 0, 0.18, 1.4, 65],
  error: [[110, 87], 0.18, 0.2, 0.35],
  open: [[330], 0, 0.1, 0.1],
  tick: [[392], 0, 0.08, 0.08],
} satisfies Record<string, Hum>;
/** Milliseconds on, off, on… (Android; iPhones don't let a web page vibrate.) */
const BUZZES: Record<string, number[]> = {
  peek: [8], tap: [12], turn: [18], card: [22], action: [22], primary: [22],
  error: [22, 60, 22, 60, 22], steal: [18, 40, 18, 40, 40], set: [26, 60, 26], win: [40, 80, 40, 80, 90], lose: [200],
};
export type LandCue = keyof typeof SOUNDS | 'peek' | 'tap' | 'primary';

/** Play a moment's sound and vibration, unless this player turned sound off. */
export function cue(name: LandCue) {
  if (!soundOn()) return;
  if (name in BUZZES) navigator.vibrate?.(BUZZES[name]!);
  if (!(name in SOUNDS)) return;
  const [notes, gap, volume, decay, to]: Hum = SOUNDS[name as keyof typeof SOUNDS];
  const wave = notes.length > 1 ? 'sine' : 'triangle';
  notes.forEach((f, i) => note(f, { ...(to ? { to } : {}), decay, volume, wave, after: i * gap }));
}

type Land = NonNullable<RulesView['land']>;
/** What changed for `me` between two looks at the table, as one sound: the most important thing wins. */
export function whatYouHear(was: Land, now: Land, me: SeatId, won: boolean): LandCue | null {
  if (now.step === 'over') return was.step === 'over' ? null : won ? 'win' : 'lose';
  const last = was.news.at(-1)?.n ?? 0;
  const owes = (g: Land) => g.asks.some((a) => a.wait === me && a.kind === 'pay' && !a.blocked);
  const full = (g: Land) => g.tables[me]?.sets.filter((s) => s.full).length ?? 0;
  if (now.news.some((n) => n.n > last && (n.what === 'took' || n.what === 'swapped') && n.to === me)) return 'steal';
  if (owes(now) && !owes(was)) return 'rent';
  if (full(now) > full(was)) return 'set';
  return now.turn === me && was.turn !== me ? 'turn' : null;
}
