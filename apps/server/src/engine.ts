import type { Engine, Rng } from '@cardtable/schema';
import { engine as real } from '@cardtable/engine';

export const engine: Engine = real;

export const cryptoRng: Rng = { nextUint32: () => crypto.getRandomValues(new Uint32Array(1))[0]! };
