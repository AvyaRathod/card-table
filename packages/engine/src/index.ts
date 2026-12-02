// Pure table engine (Lane A): implements the frozen `Engine` contract from @cardtable/schema.
export { engine } from './engine';
export { buildDeck, cryptoRng, deckHash, randomInt, seededRng, shuffle, verifyDeck } from './deck';
