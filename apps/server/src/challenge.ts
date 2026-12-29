import { DurableObject } from 'cloudflare:workers';
import type { VersusCreate, VersusRow, VersusSummary, VersusView } from '@cardtable/schema';
import type { Env } from './index';

/** A challenge and its results are deleted this long after it was made. */
export const CHALLENGE_DAYS = 30;
/** Results one challenge keeps. */
export const CHALLENGE_PLAYERS = 20;

type Entry = VersusSummary & { name: string; player: string };
type Data = VersusCreate & { results: Entry[] };

/** Winners first, fastest then fewest moves; the rest by cards home, then fewest moves. */
const rank = (a: Entry, b: Entry) =>
  Number(b.won) - Number(a.won) || (a.won ? a.seconds - b.seconds || a.moves - b.moves : b.home - a.home || a.moves - b.moves || a.seconds - b.seconds);

/** One Solitaire versus challenge, named by its code. */
export class Challenge extends DurableObject<Env> {
  private load() {
    return this.ctx.storage.get<Data>('c');
  }

  /** False = the code is taken. */
  async create(input: VersusCreate): Promise<boolean> {
    if (await this.load()) return false;
    await this.ctx.storage.put('c', { ...input, results: [] } satisfies Data);
    await this.ctx.storage.setAlarm(Date.now() + CHALLENGE_DAYS * 86_400_000);
    return true;
  }

  async view(player: string): Promise<VersusView | null> {
    const c = await this.load();
    return c ? seen(c, player) : null;
  }

  /** The first result of a player stands. null = no such challenge; 'full' = no room for another player. */
  async submit(player: string, name: string, result: VersusSummary): Promise<VersusView | 'full' | null> {
    const c = await this.load();
    if (!c) return null;
    if (!c.results.some((r) => r.player === player)) {
      if (c.results.length >= CHALLENGE_PLAYERS) return 'full';
      c.results.push({ ...result, name, player });
      await this.ctx.storage.put('c', c);
    }
    return seen(c, player);
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

function seen(c: Data, player: string): VersusView {
  const done = c.results.some((r) => r.player === player);
  const results: VersusRow[] = [...c.results].sort(rank).map(({ player: p, ...r }) => ({ ...r, you: p === player }));
  return { level: c.level, version: c.version, seed: c.seed, from: c.name, creator: c.player === player, finished: c.results.length, results: done ? results : null };
}
