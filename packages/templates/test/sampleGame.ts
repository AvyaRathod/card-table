import { GameDef } from '@cardtable/schema';
import { z } from 'zod';
import rummyJson from '../../schema/test/fixtures/rummy-13.json';
import { ALL_GAMES, type Game, type HowToPlay, defineGame } from '../src/index';

/** Tests only: a plain table game (13-card Rummy, no longer in the app) to try rooms, tables and the engine with. */
export const rummy = GameDef.parse(rummyJson);

const help: HowToPlay = {
  summary: '13 cards each. Draw one, discard one, and be first to arrange all 13 into sequences and sets.',
  goal: 'Be first to arrange all 13 cards into groups: at least 2 sequences (one of them pure, with no joker), the rest sequences or sets.',
  onScreen: [
    'Draw pile: face-down cards. Discard pile: the top card is face up.',
    'Your hand is at the bottom. Use Sort to put it in order.',
    'Your melds sit above your hand: the groups you lay down face up when you declare.',
    'Two decks and two printed jokers are in play.',
  ],
  onYourTurn: [
    'Draw 1 card: tap the Draw pile → Draw a card, or tap the Discard pile → Take the top card.',
    'Look for sequences and sets in your hand. Sort helps.',
    'Discard 1 card: tap it in your hand, then Discard.',
    'Tap End turn. Play passes to the next player.',
  ],
  winning: [
    'When your 13 cards make valid groups, discard your 14th card, then put your groups in your melds (tap cards → Put in melds) and say “Rummy!”. Everyone checks.',
    'Other players count points for cards not in a valid group: A, K, Q, J = 10, number cards = their number, jokers = 0. Most you can lose in one deal is 80.',
    'Add your points with the + under your name. Lowest total wins. The host taps Host → New round to deal again.',
  ],
  appChecks: 'The app deals, shows the piles and keeps points. It does not check your groups or turns: the table checks a declare together.',
  glossary: [
    ['Pure sequence', '3 or more cards in a row of one suit, no joker: 5♥ 6♥ 7♥.'],
    ['Sequence', 'Same, but a joker may stand in for a card: 5♠ Joker 7♠.'],
    ['Set', '3 or 4 cards of the same rank in different suits: 8♠ 8♥ 8♣.'],
    ['Declare', 'Show your finished hand to end the deal.'],
  ],
  tips: ['Take from the Discard pile only if the card fits a group: everyone sees what you took.', 'Throw high cards (K, Q, J) early if they don’t fit; they cost 10 points each.'],
  variations: [
    'Wild joker: turn one card from the Draw pile face up at the start; every card of that rank is also a joker.',
    'Drop: before your first draw you may drop out for 20 points (40 points later in the deal).',
    'Pool rummy: keep playing deals; a player who passes 101 (or 201) points is out.',
  ],
  zones: {
    draw: { name: 'Draw pile', purpose: 'Face down. On your turn you may draw the top card.', putVerb: 'Put back on Draw pile' },
    discard: { name: 'Discard pile', purpose: 'Top card is face up; anyone may take it on their turn instead of drawing.', putVerb: 'Discard' },
    hand: { name: 'hand', purpose: 'Your 13 cards. Only you can see them.', putVerb: 'Put back in hand' },
    melds: { name: 'melds', purpose: 'Your finished groups, face up for everyone.', putVerb: 'Put in melds' },
  },
};

/** Registers it, so a room can be opened with it by id. */
export function addSampleGame() {
  if (ALL_GAMES.some((g) => g.id === (rummy.id as string))) return;
  const game = defineGame({ id: rummy.id, help, name: rummy.name, pitch: 'A sample.', category: 'cards', online: true, local: true, options: z.strictObject({}), build: () => rummy, version: 1 });
  (ALL_GAMES as unknown as Game[]).push(game);
}
