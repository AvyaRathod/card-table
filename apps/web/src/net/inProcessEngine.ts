import type { Engine } from '@cardtable/schema';
import { fakeEngine } from '@cardtable/schema/testing';

// shortcut: fake engine (accepts everything, moves no cards); replace with the real engine from @cardtable/engine when Lane A merges.
export const engine: Engine = fakeEngine;
