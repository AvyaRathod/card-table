import type { Engine, Rng } from '@cardtable/schema';
import { fakeEngine } from '@cardtable/schema/testing';

// shortcut: fake engine until Lane A merges; swap for `import { engine } from '@cardtable/engine'` (B5).
export const engine: Engine = fakeEngine;

export const cryptoRng: Rng = { nextUint32: () => crypto.getRandomValues(new Uint32Array(1))[0]! };
