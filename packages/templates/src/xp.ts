/**
 * Experience points: earned at the end of every game, never taken away. Shared by the app (guest progress, the
 * end-of-game award) and the server (which recomputes every award itself, so a phone can't post its own number).
 */

/** How one finished game went for this player. `won` is null in games with no winner (most party games). */
export type Outcome = { won: boolean | null; players: number };

export const XP = {
  /** Every finished game, solo or not, won or lost. */
  finish: 20,
  /** Winning (or sharing the win in) a game that has winners. */
  win: 30,
  /** Each other player at the table, up to `othersMax` of them: playing together is worth more. */
  perOther: 2,
  othersMax: 5,
} as const;

export function xpFor({ won, players }: Outcome): number {
  const others = Number.isFinite(players) ? Math.min(Math.max(Math.floor(players) - 1, 0), XP.othersMax) : 0;
  return XP.finish + (won ? XP.win : 0) + others * XP.perOther;
}

/** XP from level `level` to the next: 100, 150, 200, … (each level asks a little more). */
export const xpToNext = (level: number) => 100 + 50 * (level - 1);

/** Level (from 1) for a total, with the progress into it: `into` of `need` XP toward the next level. */
export function levelOf(total: number): { level: number; into: number; need: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(total));
  while (left >= xpToNext(level)) left -= xpToNext(level++);
  return { level, into: left, need: xpToNext(level) };
}
