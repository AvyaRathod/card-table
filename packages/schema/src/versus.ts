import { z } from 'zod';

// Solitaire versus: one deal, played whenever each person likes; only the summary of each game is kept.

const name = z.string().trim().min(1).max(40);
/** A random id the device makes up, so one person has one result. Never shown to others. */
const player = z.string().min(16).max(64);

export const VersusCreate = z.strictObject({
  seed: z.number().int().min(0).max(0xffffffff),
  level: z.enum(['easy', 'medium', 'hard']),
  /** The Solitaire rules version the seed was dealt with: another version would deal differently. */
  version: z.number().int().positive(),
  name,
  player,
});
export type VersusCreate = z.infer<typeof VersusCreate>;

export const VersusSummary = z.strictObject({
  won: z.boolean(),
  moves: z.number().int().min(0).max(100_000),
  undos: z.number().int().min(0).max(100_000),
  seconds: z.number().int().min(0).max(31 * 86_400),
  /** Cards on the four foundations (52 = won). */
  home: z.number().int().min(0).max(52),
});
export type VersusSummary = z.infer<typeof VersusSummary>;

export const VersusSubmit = z.strictObject({ player, name, result: VersusSummary });

export type VersusRow = VersusSummary & { name: string; you: boolean };
export interface VersusView {
  level: VersusCreate['level'];
  version: number;
  seed: number;
  /** Who made the challenge. */
  from: string;
  creator: boolean;
  /** How many have finished. */
  finished: number;
  /** Best first; null until your own result is in. */
  results: VersusRow[] | null;
}
