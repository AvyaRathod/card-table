import { findGame } from '@cardtable/templates';

/**
 * Test mode: for reviewing every game's UI and UX on one phone. When it is on, the pass-and-play setup seats the whole
 * table and asks only for your own name, every other seat is played by CPU players (apps/web/src/testBots), and games
 * that normally need one phone per player can be played this way too. It is never on in production builds, and it is
 * turned on in code (this file) only, not from anything the app shows.
 */
const TEST_MODE_IN_CODE = true;

export const TEST_MODE = process.env.NODE_ENV !== 'production' && TEST_MODE_IN_CODE;

/** Which rules a game is set up under on this phone: test mode lifts the "everyone on their own phone" limit. */
export const playModeFor = (gameId: string): 'local' | 'online' => (!TEST_MODE || findGame(gameId)?.game.local ? 'local' : 'online');
