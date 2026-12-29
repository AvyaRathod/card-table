import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index';

/** One per partner cafe (named by its id): the only writer of who is at which table. */
export class Floor extends DurableObject<Env> {}
