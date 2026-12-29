import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index';

/** One per partner cafe (named by its id): the only writer of who is at which table. */
export class Floor extends DurableObject<Env> {
  /** RPC: a table was added, changed, archived or given a new QR. */
  async tablesChanged(): Promise<void> {}
  /** RPC: this account no longer works here. */
  async dropMember(_userId: string): Promise<void> {}
  /** RPC: the tables with a session now. */
  async openTables(): Promise<string[]> {
    return [];
  }
}
