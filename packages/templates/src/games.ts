import { type Cond, DEAL_ALL, type GameDef, MAX_CUSTOM_CARDS, MAX_CUSTOM_LEN, type Rule, type SetupStep, type ZoneDef } from '@cardtable/schema';
import { PACKS, blanks } from './packs';
import { TOD_PACKS } from './truthOrDare';
import { MLT_PACKS } from './mostLikelyTo';
import { NHIE_PACKS } from './neverHaveIEver';
import { WYR_PACKS } from './wouldYouRather';
import { CHARADES_PACKS } from './charades';
import { SECRET_WORD_PACKS } from './secretWord';
import { TRIVIA_PACKS } from './trivia';
import { FOREHEAD_PACKS } from './forehead';
import { IMPOSTER_PACKS } from './imposter';
import { LOBBYIST_PACKS } from './lobbyist';
import { NPAT_PACKS } from './npat';
import type { PackSource } from './content';

/** Answer cards per hand in Fill the Blank (packages/rules HAND_SIZE). */
const HAND_SIZE = 7;

const drawPile: ZoneDef = { id: 'draw', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'top', put: 'gm', shuffle: 'gm' } };
const hand: ZoneDef = { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: { take: 'owner', put: 'owner', reorder: 'owner' } };

/** Bluff / Cheat as a rules game (docs/rule-library/games/05-bluff.md): claim a rank, play face down, anyone may challenge; the app runs turns and challenges. */
export const bluff: GameDef = {
  schema: 1,
  id: 'bluff',
  name: 'Bluff',
  players: { min: 3, max: 8 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    drawPile,
    hand,
    { id: 'centre', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'any', put: 'any' } },
    { id: 'out', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'top', put: 'any' } },
  ],
  setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: DEAL_ALL } }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'play-and-claim', playTo: 'centre', claim: 'rank', maxCards: 4, sameClaim: true, clearTo: 'out' },
  counters: [],
  rules: [
    { when: 'challenge', if: { matchesClaim: true }, then: { move: { from: 'centre', to: { zone: 'hand', of: 'challenger' }, count: 'all' } } },
    { when: 'challenge', if: { not: { matchesClaim: true } }, then: { move: { from: 'centre', to: { zone: 'hand', of: 'claimer' }, count: 'all' } } },
    // Nobody called bluff on your last cards: you finish when the next turn starts. Play goes on until one player is left.
    { when: 'turnStart', if: { cmp: [{ count: { zone: 'hand', of: 'prev' } }, 'eq', 0] }, then: { win: 'prev' } },
    // A true claim of your last cards, wrongly called: the caller took the pile and you finish now (the next player leads).
    { when: 'challenge', if: { cmp: [{ count: { zone: 'hand', of: 'claimer' } }, 'eq', 0] }, then: { win: 'claimer' } },
  ],
};

/** The old rule-less Bluff table (players enforce everything). Kept for tests that drive Bluff as a plain table; not in the picker. */
export const bluffPlain: GameDef = {
  schema: 1,
  id: 'bluff',
  name: 'Bluff',
  players: { min: 3, max: 8 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [drawPile, hand, { id: 'centre', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'any', put: 'any' } }],
  // count 52 deals until the deck runs out, whatever the number of players.
  setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 52 } }],
  turns: { order: 'clockwise', enforce: false },
  counters: [],
  notes: [
    'On your turn play 1–4 cards face down to the centre and claim their rank out loud.',
    'Anyone may call bluff: flip the last set played. If it was a lie the player takes the centre pile, otherwise the caller does.',
  ],
};

const tableau = [1, 2, 3, 4, 5, 6, 7].map((n) => `t${n}`);

export type SolitaireLevel = 'easy' | 'medium' | 'hard';
/** Solitaire levels: Easy and Medium turn 1 card at a time, Hard 3; only Easy deals are always winnable. */
export const SOLITAIRE_LEVELS: Record<SolitaireLevel, { name: string; about: string; draw: 1 | 3; winnable: boolean }> = {
  easy: { name: 'Easy', about: 'One card at a time. Every deal can be won.', draw: 1, winnable: true },
  medium: { name: 'Medium', about: 'One card at a time. Random deals.', draw: 1, winnable: false },
  hard: { name: 'Hard', about: 'Three cards at a time. Random deals.', draw: 3, winnable: false },
};

/**
 * Klondike Solitaire for one player: stock, waste, 4 foundations, 7 columns. The klondike pattern checks every move
 * and makes it (players send rules intents, never raw moves), so the zones are the GM's only.
 */
export function klondikeDef(level: SolitaireLevel = 'easy'): GameDef {
  const { draw, winnable } = SOLITAIRE_LEVELS[level];
  const zone = (id: string, layout: ZoneDef['layout'], visibility: ZoneDef['visibility']): ZoneDef => ({ id, owner: 'table', layout, visibility, perms: {} });
  return {
    schema: 1,
    id: 'klondike',
    name: 'Solitaire',
    players: { min: 1, max: 1 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [zone('stock', 'stack', 'none'), zone('waste', 'stack', 'top'), ...[1, 2, 3, 4].map((n) => zone(`f${n}`, 'stack', 'top')), ...tableau.map((id) => zone(id, 'spread', 'none'))],
    setup: [
      { shuffle: 'stock' },
      ...tableau.flatMap((to, i): SetupStep[] => [...(i ? [{ move: { from: 'stock', to, count: i } }] : []), { move: { from: 'stock', to, count: 1, faceUp: true } }]),
    ],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'klondike', draw, ...(winnable && { winnable }) },
    counters: [],
  };
}

/** Kaali Teeri setup choices on the create screen. */
export interface KaaliTeeriOptions {
  /** 2 = the two-deck tables of kalinitidi.com: 6 players (102 cards) or 8 (104), 500 points, opening bid 250. */
  decks?: 1 | 2;
  /** Rounds to play; the GM may add more at the end. */
  rounds?: number;
  /** Partner cards the bid winner calls; omitted = by player count (1 for 4, 2 for 5–7, 3 for 8). */
  partners?: number;
}

/**
 * Kaali Teeri (Kali Tiggi): bid for the right to name trump and call secret partner cards, then win tricks for points.
 * 3♠ = 30, A K Q J 10 = 10, 5s = 5: 250 in all per deck. The deck drops 2s so it deals evenly (5 → 2♣ 2♦ out, 6 → all
 * four 2s; two decks at 6 → two 2s out). docs/rule-library/games/16-kaali-teeri.md.
 */
export function kaaliTeeriDef({ decks = 1, rounds = 5, partners }: KaaliTeeriOptions = {}): GameDef {
  const two = decks === 2;
  return {
    schema: 1,
    id: 'kaali-teeri',
    name: 'Kaali Teeri',
    players: two ? { min: 6, max: 8 } : { min: 4, max: 8 },
    deck: { base: 'standard52', copies: two ? 2 : 1, jokers: 0, dealEvenly: true },
    rounds,
    zones: [
      drawPile,
      hand,
      { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
      { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
    ],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: DEAL_ALL } }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', auction: { opening: two ? 250 : 125, step: 5, ...(partners ? { partners } : {}) } },
    counters: [
      { id: 'points', owner: 'each', initial: 0 },
      { id: 'score', owner: 'each', initial: 0 },
    ],
    cardOrder: {
      ace: 'high',
      values: {
        default: 0,
        cards: [
          { rank: '3', suit: 'S', value: 30 },
          { rank: ['A', 'K', 'Q', 'J', '10'], value: 10 },
          { rank: '5', value: 5 },
        ],
      },
    },
    rules: [
      { id: 'follow suit', mode: 'block', legal: { followsSuit: true } },
      { when: 'trickComplete', then: { points: { who: 'self', counter: 'points', add: { sum: 'trick' } } } },
    ],
  };
}

export const kaaliTeeri = kaaliTeeriDef();

/** Elevens: 2–4 players, make 11 with the face-up cards. The packages/rules `elevens` pattern deals and holds every card. */
export const elevens: GameDef = {
  schema: 1,
  id: 'elevens',
  name: 'Elevens',
  players: { min: 2, max: 4 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'elevens' },
  counters: [],
};

/** Judgement setup choices (taash.in plays `taash`, 7 cards, `taash` scoring). */
export interface JudgementOptions {
  /** `taash`: max → 1, then a blind 1-card round (8 rounds from 7). `down`: max → 1. `downUp`: max → 1 → max. */
  rounds?: 'taash' | 'down' | 'downUp';
  /** Cards in the biggest hand, 1–13. Above 7 the table seats fewer players (52 cards must go round). */
  maxCards?: number;
  /** `taash`: made 0 or 1 = 10, made 2+ = 10 × bid. `tenPlusBid`: made = 10 + bid. Missed (`taash`): bid 0 = -5, bid 1 = -10, bid n = -10n; missed (`tenPlusBid`) = 0. */
  scoring?: 'taash' | 'tenPlusBid';
}

/** Cards per hand, round by round. */
export function judgementRounds(rounds: JudgementOptions['rounds'] = 'taash', max = 7): number[] {
  const down = Array.from({ length: max }, (_, i) => max - i);
  return rounds === 'down' ? down : rounds === 'downUp' ? [...down, ...down.slice(0, -1).reverse()] : [...down, 1];
}

/**
 * Judgement (Kachuful, Oh Hell): bid the exact number of tricks you will win. Hands shrink each round, trump rotates
 * ♠ ♦ ♣ ♥, the dealer may not make the bids add up. docs/rule-library/games/17-judgement.md.
 */
export function judgementDef({ rounds = 'taash', maxCards = 7, scoring = 'taash' }: JudgementOptions = {}): GameDef {
  const max = Math.min(13, Math.max(1, Math.floor(maxCards)));
  return {
    schema: 1,
    id: 'judgement',
    name: 'Judgement',
    players: { min: 3, max: Math.min(7, Math.floor(52 / max)) },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      drawPile,
      hand,
      { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
      { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
    ],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: max, byRound: judgementRounds(rounds, max) } }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', bids: { scoring, blindLast: rounds === 'taash' } },
    counters: [{ id: 'score', owner: 'each', initial: 0 }],
    cardOrder: { ace: 'high', trump: { rotate: ['S', 'D', 'C', 'H'] } },
    rules: [{ id: 'follow suit', mode: 'block', legal: { followsSuit: true } }],
  };
}

export const judgement = judgementDef();

/** No card in the trick yet: this play leads. */
const leading: Cond = { cmp: [{ count: 'target' }, 'eq', 0] };
/** No trick taken yet this round. */
const firstTrick: Cond = { cmp: [{ count: { zone: 'won', of: 'all' } }, 'eq', 0] };

/**
 * Hearts: 4 players, 13 cards each. Pass 3 cards (left, right, across, none), the 2♣ leads, follow suit, the highest
 * of the suit led takes the trick. Each heart taken -1, the Q♠ -13; all of them (shooting the moon) -26 to everyone
 * else. Hearts can't be led until one has been played (unless you hold only hearts). Ends when someone reaches -target.
 */
export function heartsDef(target = 100): GameDef {
  return {
    schema: 1,
    id: 'hearts',
    name: 'Hearts',
    players: { min: 4, max: 4 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      drawPile,
      hand,
      { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
      { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
    ],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', firstLead: { holds: '2C' }, hearts: { target } },
    counters: [{ id: 'score', owner: 'each', initial: 0 }],
    cardOrder: { ace: 'high' },
    rules: [
      { id: 'follow suit', mode: 'block', legal: { followsSuit: true } },
      { id: 'lead the 2♣ first', mode: 'block', legal: { any: [{ not: leading }, { not: firstTrick }, { all: [{ rank: '2' }, { suit: 'C' }] }] } },
      {
        id: 'no leading hearts until one has been played',
        mode: 'block',
        legal: { any: [{ not: leading }, { not: { suit: 'H' } }, { cmp: [{ count: { zone: 'won', of: 'all' }, where: { suit: 'H' } }, 'gt', 0] }] },
      },
    ],
  };
}

export const hearts = heartsDef();

/**
 * Spades: 4 players in fixed partnerships (opposite seats), 13 cards each, everyone bids their tricks (0 = nil), the
 * team's bids add up. Spades are trump and can't be led until one has been played (unless you hold only spades).
 * Scoring in packages/rules bids.ts (`spades`). Ends after the round a team reaches `target`.
 */
export function spadesDef(target = 500): GameDef {
  return {
    schema: 1,
    id: 'spades',
    name: 'Spades',
    players: { min: 4, max: 4 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      drawPile,
      hand,
      { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
      { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
    ],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', bids: { spades: { target } } },
    counters: [{ id: 'score', owner: 'each', initial: 0 }],
    cardOrder: { ace: 'high', trump: 'S' },
    rules: [
      { id: 'follow suit', mode: 'block', legal: { followsSuit: true } },
      {
        id: 'no leading spades until one has been played',
        mode: 'block',
        legal: { any: [{ not: leading }, { not: { suit: 'S' } }, { cmp: [{ count: { zone: 'won', of: 'all' }, where: { suit: 'S' } }, 'gt', 0] }] },
      },
    ],
  };
}

export const spades = spadesDef();

/**
 * Go Boom: 2–6 players, 10 cards each for two and 7 for more. Match the hand's starting card by suit or number; the first
 * empty hand wins. The packages/rules `boom` pattern deals and holds every card.
 */
export const goBoom: GameDef = {
  schema: 1,
  id: 'go-boom',
  name: 'Go Boom',
  players: { min: 2, max: 6 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'boom' },
  counters: [],
};

/**
 * German Whist: 2 players, 13 cards each, the other 26 are the stock with its top card turned up (its suit is trump). The
 * first 13 tricks win cards from the stock and any card may be played; the last 13 count and suit must be followed
 * (packages/rules whist.ts).
 */
export const germanWhist: GameDef = {
  schema: 1,
  id: 'german-whist',
  name: 'German Whist',
  players: { min: 2, max: 2 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { ...drawPile, perms: {} },
    { id: 'up', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
    hand,
    { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
    { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
  ],
  setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }, { move: { from: 'draw', to: 'up', count: 1, faceUp: true } }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', whist: true },
  counters: [],
  cardOrder: { ace: 'high' },
  rules: [{ id: 'follow suit', mode: 'block', legal: { any: [{ cmp: [{ count: 'up' }, 'gt', 0] }, { followsSuit: true }] } }],
};

/** Speed: 2 players at once, no turns, first to play all 20 cards. The packages/rules `speed` pattern deals and holds every card. */
export const speed: GameDef = {
  schema: 1,
  id: 'speed',
  name: 'Speed',
  players: { min: 2, max: 2 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'speed' },
  counters: [],
};

/** Golf: 2–4 players, a 3×2 grid each, lowest total wins. The packages/rules `golf` pattern deals and holds every card. */
export const golf: GameDef = {
  schema: 1,
  id: 'golf',
  name: 'Golf',
  players: { min: 2, max: 4 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'golf' },
  counters: [],
};

/** A game whose packages/rules pattern holds everything itself: the one zone is there because a game needs one (and to be shuffled). */
const ownTable = (id: string, name: string, players: GameDef['players'], turn: GameDef['turn'], deck: GameDef['deck'] = { base: 'standard52', copies: 1, jokers: 0 }): GameDef => ({
  schema: 1,
  id,
  name,
  players,
  deck,
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn,
  counters: [],
});
/** Scat (31): 2–9 players, three cards each, the lowest hand loses a life. The packages/rules `scat` pattern deals and holds every card. */
export const scatDef = (lives = 3): GameDef => ownTable('scat', 'Scat', { min: 2, max: 9 }, { pattern: 'scat', lives });
const TWO = { min: 2, max: 2 };
/** Rules, decks and names of these five: docs/board-and-property-games.md. */
export const fourDef = (wins = 2): GameDef => ownTable('four-in-a-row', 'Four in a Row', TWO, { pattern: 'four', wins });
export const gooseDef = ownTable('goose', 'Goose', { min: 2, max: 6 }, { pattern: 'goose' });
export const baghChalDef = (games = 2): GameDef => ownTable('bagh-chal', 'Bagh Chal', TWO, { pattern: 'bagh', games });
export const reversiDef = (old = false): GameDef => ownTable('reversi', 'Reversi', TWO, { pattern: 'reversi', old });
/** The Mansion of Happiness: a race of 67 squares with one die. */
export const mansionDef = ownTable('mansion-of-happiness', 'The Mansion of Happiness', { min: 2, max: 6 }, { pattern: 'mansion' });
// Two decks: one random number needs as many cards as there are empty squares (64).
export const latrunculiDef = (simple = false): GameDef => ownTable('latrunculi', 'Latrunculi', TWO, { pattern: 'latrunculi', simple }, { base: 'standard52', copies: 2, jokers: 0 });
export const kriegsspielDef = ownTable('kriegsspiel', 'Kriegsspiel', TWO, { pattern: 'krieg' });
export const seaBattleDef = (salvo = false): GameDef => ownTable('sea-battle', 'Sea Battle', TWO, { pattern: 'battle', salvo });
export const whoIsItDef = (wins = 1): GameDef => ownTable('who-is-it', 'Who Is It?', TWO, { pattern: 'who', wins });
/** Ten Rush: two players race to cover pairs. The packages/rules `ten` pattern deals and holds every card. */
export const tenRush = ownTable('ten-rush', 'Ten Rush', TWO, { pattern: 'ten' });

/** Same Same: `short` plays for 20 centre cards, `full` for every card left after the deal. */
export const sameSameDef = (length: 'short' | 'full' = 'short'): GameDef => ownTable('same-same', 'Same Same', { min: 2, max: 8 }, { pattern: 'same', cards: length === 'full' ? 57 : 20 }, { base: 'same' });
export const landGrab = ownTable('land-grab', 'Land Grab', { min: 2, max: 5 }, { pattern: 'land' }, { base: 'land', edition: 'classic' });
export const landGrabCutThroat = ownTable('land-grab-cut-throat', 'Land Grab: Cut Throat', { min: 2, max: 5 }, { pattern: 'land' }, { base: 'land', edition: 'cutthroat' });

/**
 * Last Card: shed your hand on a standard deck (docs/rule-library/games/09-uno-style.md). 8 = wild, choose the suit;
 * 2 = next player draws 2 and misses a turn; J = skip; Q = reverse. Two decks so 2–8 can play. First empty hand wins.
 * `stack`: a 2 may answer a 2 and the draw grows until someone can't. `drawUntil`: stuck players draw until they can play.
 */
function playingCardsDef(id: string, name: string, variant?: 'stack' | 'drawUntil'): GameDef {
  return {
    schema: 1,
    id,
    name,
    players: { min: 2, max: 8 },
    deck: { base: 'standard52', copies: 2, jokers: 0 },
    // The play pile has no take: in play-or-draw you only ever play onto it.
    zones: [drawPile, { id: 'discard', owner: 'table', layout: 'stack', visibility: 'top', perms: { put: 'any' } }, hand],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 7 } }, { move: { from: 'draw', to: 'discard', count: 1, faceUp: true } }],
    turns: { order: 'clockwise', enforce: true },
    turn: 'play-or-draw',
    counters: [],
    rules: [
      { id: 'match', mode: 'block', legal: { any: [{ matchesTop: ['suit', 'rank'] }, { rank: '8' }] } },
      { when: 'played', if: { rank: '8' }, then: { chooseSuit: true } },
      { when: 'played', if: { rank: '2' }, then: variant === 'stack' ? { drawStack: 2 } : [{ draw: 2, who: 'next' }, { skip: 1 }] },
      { when: 'played', if: { rank: 'J' }, then: { skip: 1 } },
      { when: 'played', if: { rank: 'Q' }, then: { reverse: true } },
      { when: 'noLegalPlay', then: variant === 'drawUntil' ? { drawUntilPlayable: true } : { draw: 1 } },
      { when: 'zoneEmpty', zone: 'hand', then: { win: 'owner' } },
      { note: 'Say "Last card!" when you are down to one card.' },
    ],
  };
}

/** The playing-card Last Card ("Classic (playing cards)"). The Stack 2s / Draw till you play defs stay for rooms made before the colour deck. */
export const lastCard = playingCardsDef('last-card', 'Last Card');
export const lastCardStack = playingCardsDef('last-card-stack', 'Last Card: Stack 2s', 'stack');
export const lastCardDrawUntil = playingCardsDef('last-card-draw', 'Last Card: Draw till you play', 'drawUntil');

/**
 * Last Card variations, in picker order. One home card ("Last Card", id LAST_CARD); the variation picks the def.
 * `adds` = the one line saying what it changes. New variations (e.g. a harsher one, or a two-sided deck) go here
 * plus a branch in lastCardDef.
 */
export const LAST_CARD_VARIANTS = [
  { id: 'classic', name: 'Classic', adds: 'Play a Wild +4 only with no card of the colour. Smell a bluff? Challenge it.' },
  { id: 'stack', name: 'Stacking', adds: 'Answer a +2 with a +2 (or +4 with +4): the draw keeps growing.' },
  { id: 'draw', name: 'Draw till you play', adds: 'Can’t play? Keep drawing until a card fits.' },
  { id: 'seven-zero', name: 'Seven-Zero', adds: 'A 7 swaps hands with anyone. A 0 moves every hand one seat on.' },
  { id: 'liar', name: 'Liar’s', adds: 'Cards go down face down. Call “Liar!” on one that doesn’t match.' },
  { id: 'cards', name: 'Classic (playing cards)', adds: 'A normal deck: 8 is wild, 2 = draw two, J skips, Q reverses.' },
] as const;
export type LastCardVariant = (typeof LAST_CARD_VARIANTS)[number]['id'];
/** The Last Card family's id on the home screen, in prefs and in URLs (= the colour Classic def's id). */
export const LAST_CARD = 'last-card-colour';

const notLast: Cond = { cmp: [{ count: 'hand' }, 'gt', 0] };
const sevenZero: Rule[] = [
  { when: 'played', if: { all: [{ rank: '7' }, notLast] }, then: { swapHands: true } },
  { when: 'played', if: { all: [{ rank: '0' }, notLast] }, then: { passHands: true } },
];

/** Last Card on the colour deck (`variant` from LAST_CARD_VARIANTS); `cards` = the playing-card game. */
export function lastCardDef(variant: LastCardVariant = 'classic'): GameDef {
  if (variant === 'cards') return lastCard;
  const v = LAST_CARD_VARIANTS.find((x) => x.id === variant) ?? LAST_CARD_VARIANTS[0];
  const stack = v.id === 'stack';
  const liar = v.id === 'liar';
  const wild = ['wild', 'wild4'] as const;
  return {
    schema: 1,
    id: v.id === 'classic' ? LAST_CARD : `${LAST_CARD}-${v.id}`,
    name: v.id === 'classic' ? 'Last Card' : `Last Card: ${v.name}`,
    players: { min: 2, max: 8 },
    deck: { base: 'colour' },
    zones: [drawPile, { id: 'discard', owner: 'table', layout: 'stack', visibility: 'top', perms: { put: 'any' } }, hand],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 7 } }, { move: { from: 'draw', to: 'discard', count: 1, faceUp: true } }],
    turns: { order: 'clockwise', enforce: true },
    turn: liar ? { pattern: 'play-or-draw', liar: true } : 'play-or-draw',
    counters: [],
    rules: [
      // Liar's keeps this rule to judge face-down cards; the pattern lets any card go down.
      { id: 'match', mode: 'block', legal: { any: [{ matchesTop: ['suit', 'rank'] }, { rank: [...wild] }] } },
      { when: 'played', if: { rank: [...wild] }, then: { chooseSuit: true } },
      { when: 'played', if: { rank: 'draw2' }, then: stack ? { drawStack: 2 } : [{ draw: 2, who: 'next' }, { skip: 1 }] },
      { when: 'played', if: { rank: 'wild4' }, then: stack ? { drawStack: 4 } : liar ? [{ draw: 4, who: 'next' }, { skip: 1 }] : { drawStack: 4, challenge: true } },
      { when: 'played', if: { rank: 'skip' }, then: { skip: 1 } },
      { when: 'played', if: { rank: 'reverse' }, then: { reverse: true } },
      // Seven-Zero: not on your last card (you have just won).
      ...(v.id === 'seven-zero' ? sevenZero : []),
      { when: 'noLegalPlay', then: v.id === 'draw' ? { drawUntilPlayable: true } : { draw: 1 } },
      { when: 'zoneEmpty', zone: 'hand', then: { win: 'owner' } },
      { note: 'Say "Last card!" when you are down to one card.' },
    ],
  };
}


/** Fill the Blank setup choices. */
export interface FillBlankOptions {
  /** Card pack: built in `family` (clean), `spicy` (adults), `nsfw` (explicit, 18+), or one added in /admin. */
  pack?: string;
  /** Points to win. */
  target?: number;
  /** No judge: everyone plays a card and votes for the best one (not their own). */
  vote?: boolean;
  /** Rando: a pretend player who plays random cards each round. */
  rando?: boolean;
}

/** Fill the Blank answer cards: the pack's, only the shared custom cards (server /cards), or both. Prompts always come from the pack. */
export type AnswerMode = 'pack' | 'shared' | 'both';

/** Custom answer cards as the def carries them: trimmed, capped at MAX_CUSTOM_LEN, no empties, no duplicates ignoring case, at most MAX_CUSTOM_CARDS. */
export function cleanAnswers(cards: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of cards) {
    const t = c.trim().slice(0, MAX_CUSTOM_LEN).trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, MAX_CUSTOM_CARDS);
}

/** Fewest answer cards a game can run on: a hand for each of the minimum 3 players plus one spare hand. */
export const MIN_ANSWERS = HAND_SIZE * 4;

/**
 * A text-deck def with custom answer cards snapshotted in (the server does this at room creation): they become the
 * last answers, after the pack's (`both`) or alone (`shared`). Fewer answers cap the table size (a hand each plus a
 * spare hand), so too few cards make players.max < players.min, which GameDef rejects.
 */
export function withCustomAnswers(def: GameDef, mode: AnswerMode, custom: string[]): GameDef {
  if (def.deck.base !== 'text' || mode === 'pack') return def;
  const mine = cleanAnswers(custom);
  const { customAnswers: old = [], ...deck } = def.deck;
  const answers = (mode === 'shared' ? 0 : deck.answers - old.length) + mine.length;
  return {
    ...def,
    players: { ...def.players, max: Math.min(def.players.max, Math.floor(answers / HAND_SIZE) - 1) },
    deck: { ...deck, answers, ...(mine.length ? { customAnswers: mine } : {}), ...(deck.text && mode === 'shared' ? { text: { ...deck.text, answers: [] } } : {}) },
  };
}

/**
 * Fill the Blank: an original fill-in-the-blank party game on text cards (packs.ts). A rotating judge shows a prompt,
 * everyone else secretly plays answer cards, the judge picks the funniest without knowing whose it is.
 */
export function fillBlankDef({ pack: packId = 'family', target = 7, vote = false, rando = false }: FillBlankOptions = {}, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: packId, pack: PACKS[packId]! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'fill-blank',
    name: 'Fill the Blank',
    players: { min: 3, max: 10 },
    deck: { base: 'text', pack, prompts: p.prompts.map(blanks), answers: p.answers.length },
    zones: [
      pile('answers'),
      pile('prompts'),
      { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
      pile('submitted'),
      pile('usedAnswers'),
      pile('usedPrompts'),
      { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
    ],
    setup: [
      { move: { from: 'answers', to: 'prompts', count: p.prompts.length } },
      { shuffle: 'answers' },
      { shuffle: 'prompts' },
      { deal: { from: 'answers', to: 'hand', count: HAND_SIZE } },
      { move: { from: 'prompts', to: 'prompt', count: 1, faceUp: true } },
    ],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'judge', target, vote, rando },
    counters: [],
  };
}


/** Truth or Dare setup: `couples` (flirty, partners only) or `singles` (spicy, with willing players). Adults only. */
export type TodMode = 'couples' | 'singles';

/**
 * Truth or Dare (spin the bottle), on a text deck: truths are the prompts, dares the answers (truthOrDare.ts). The
 * bottle (server random) picks the asker and answerer; packages/rules `spin` pattern runs the round.
 */
export function truthOrDareDef(mode: TodMode = 'couples', src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: `tod-${mode}`, pack: TOD_PACKS[`tod-${mode}`]! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'truth-or-dare',
    name: 'Truth or Dare',
    players: { min: 2, max: 12 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [
      pile('dares'),
      pile('truths'),
      pile('usedDares'),
      pile('usedTruths'),
      { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
      { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
    ],
    setup: [{ move: { from: 'dares', to: 'truths', count: p.prompts.length } }, { shuffle: 'dares' }, { shuffle: 'truths' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'spin' },
    counters: [],
  };
}


/** Never Have I Ever setup: `mild` (party, anyone) or `spicy` (18+). */
export type NhieMode = 'mild' | 'spicy';

/**
 * Never Have I Ever, on a text deck (prompts = statements; neverHaveIEver.ts). Turns go round the circle; packages/rules
 * `nhie` pattern deals the asker 5 options and collects everyone's answers.
 */
export function neverHaveIEverDef(mode: NhieMode = 'mild', src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: `nhie-${mode}`, pack: NHIE_PACKS[`nhie-${mode}`]! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'never-have-i-ever',
    name: 'Never Have I Ever',
    players: { min: 2, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [
      pile('box'),
      pile('questions'),
      pile('used'),
      { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
      { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
    ],
    setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'nhie' },
    counters: [],
  };
}

/**
 * Would You Rather, on a text deck (prompts = "first|second"; wouldYouRather.ts). Same flow as Never Have I Ever (the
 * packages/rules `nhie` pattern): the asker picks 1 of 5, everyone answers; `yes` = the first choice, `no` = the second.
 */
export function wouldYouRatherDef(src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'wyr-party', pack: WYR_PACKS['wyr-party']! };
  return { ...neverHaveIEverDef(), id: 'would-you-rather', name: 'Would You Rather', deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length }, setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }] };
}

/** Forehead's turn length: short 30s, normal 60s, long 90s. */
export const FOREHEAD_SECONDS = { short: 30, normal: 60, long: 90 } as const;

/**
 * Forehead (guess the word), on a text deck (prompts = words; forehead.ts). packages/rules `guess` pattern: each
 * player in turn guesses while everyone else sees the word and gives clues, for `seconds`; `rounds` turns each.
 */
export function foreheadDef(rounds = 2, seconds = 60, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'forehead-mixed', pack: FOREHEAD_PACKS['forehead-mixed']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'forehead',
    name: 'Forehead',
    players: { min: 3, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('words'), pile('current'), pile('used')],
    setup: [{ move: { from: 'box', to: 'words', count: p.prompts.length } }, { shuffle: 'words' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'guess', rounds, seconds },
    counters: [],
  };
}

/** Acting time per turn: short 45s, normal 60s, long 90s. */
export const CHARADES_SECONDS = { short: 45, normal: 60, long: 90 } as const;

/**
 * Charades: Forehead's rules with two teams (guess pattern, `teams`): the player up acts the word, which only they and
 * the other team see; their teammates guess. Text deck: prompts = things to act (charades.ts).
 */
export function charadesDef(rounds = 1, seconds = 60, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'charades-mixed', pack: CHARADES_PACKS['charades-mixed']! };
  return { ...foreheadDef(rounds, seconds), id: 'charades', name: 'Charades', players: { min: 4, max: 20 }, deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length }, setup: [{ move: { from: 'box', to: 'words', count: p.prompts.length } }, { shuffle: 'words' }], turn: { pattern: 'guess', rounds, seconds, teams: true } };
}

/**
 * Secret Word: Charades' rules (guess pattern, teams) but the player up describes the word out loud without saying it
 * or its forbidden words. Text deck: prompts = "word|forbidden, …" (secretWord.ts).
 */
export function secretWordDef(rounds = 1, seconds = 60, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'secret-word-mixed', pack: SECRET_WORD_PACKS['secret-word-mixed']! };
  return { ...charadesDef(rounds, seconds), id: 'secret-word', name: 'Secret Word', deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length }, setup: [{ move: { from: 'box', to: 'words', count: p.prompts.length } }, { shuffle: 'words' }] };
}

/** Writing time for Two Truths and a Lie: short 2 min, normal 3, long 5. */
export const TWO_TRUTHS_SECONDS = { short: 120, normal: 180, long: 300 } as const;

/** Two Truths and a Lie: no cards (packages/rules `twotruths` pattern: typed statements, secret votes). */
export function twoTruthsDef(seconds = 180): GameDef {
  return {
    schema: 1,
    id: 'two-truths',
    name: 'Two Truths and a Lie',
    players: { min: 3, max: 20 },
    deck: { base: 'text', pack: 'two-truths', prompts: [1], answers: 1 },
    zones: [{ id: 'box', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
    setup: [],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'twotruths', seconds },
    counters: [],
  };
}

/**
 * Fishbowl: Charades' teams on the Forehead words (guess pattern, `bowl`): `perPlayer` words a player go in a bowl
 * and the same words go round three stages: describe, one word, act.
 * shortcut: pack words only; players typing their own words (the paper-slip original) needs typed slips in the guess pattern.
 */
export function fishbowlDef(perPlayer = 4, seconds = 60, src?: PackSource): GameDef {
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  // The Forehead words, under their own key.
  const { id: pack, pack: p } = src ?? { id: 'fishbowl-words', pack: FOREHEAD_PACKS['forehead-mixed']! };
  const base = foreheadDef(1, seconds, { id: pack, pack: p });
  return { ...base, id: 'fishbowl', name: 'Fishbowl', players: { min: 4, max: 20 }, deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length }, zones: [...base.zones, pile('bowl'), pile('passed')], turn: { pattern: 'guess', rounds: 1, seconds, teams: true, bowl: perPlayer } };
}

/** Answer time per question: short 10s, normal 20s, long 30s. */
export const TRIVIA_SECONDS = { short: 10, normal: 20, long: 30 } as const;

/** Team Trivia, on a text deck (prompts = "question|right|wrong|wrong|wrong"; trivia.ts). packages/rules `trivia` pattern. */
export function triviaDef(rounds = 10, seconds = 20, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'trivia-general', pack: TRIVIA_PACKS['trivia-general']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'trivia',
    name: 'Team Trivia',
    players: { min: 2, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('questions'), pile('used'), { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} }],
    setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'trivia', rounds, seconds },
    counters: [],
  };
}

/** Drawing time per turn: short 60s, normal 80s, long 120s. */
export const DRAW_SECONDS = { short: 60, normal: 80, long: 120 } as const;

/** Draw & Guess, on the Forehead words under their own key (packages/rules `draw` pattern; strokes on the room's drawing channel). */
export function drawGuessDef(rounds = 1, seconds = 80, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'draw-words', pack: FOREHEAD_PACKS['forehead-mixed']! };
  const base = foreheadDef(rounds, seconds, { id: pack, pack: p });
  return { ...base, id: 'draw-guess', name: 'Draw & Guess', deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length }, turn: { pattern: 'draw', rounds, seconds } };
}

/** Name Place Animal Thing setup: the classic four categories, or 6 drawn at random each round (Categories). */
export type NpatMode = 'classic' | 'categories';
/** Writing time per round: short 60s, normal 90s, long 120s. */
export const NPAT_SECONDS = { short: 60, normal: 90, long: 120 } as const;

/**
 * Name Place Animal Thing, on a text deck (prompts = letters, answers = categories; npat.ts). packages/rules `npat`
 * pattern: each round a letter and the categories go up, everyone types answers against the clock, then all show.
 */
export function nameplaceDef(mode: NpatMode = 'classic', rounds = 5, seconds = 90, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: `npat-${mode}`, pack: NPAT_PACKS[`npat-${mode}`]! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  const up = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'spread', visibility: 'all', perms: {} });
  return {
    schema: 1,
    id: 'name-place-animal-thing',
    name: 'Name Place Animal Thing',
    players: { min: 2, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('letters'), pile('usedLetters'), up('letter'), pile('cats'), pile('usedCats'), up('round')],
    // The deck is answers then prompts, prompts on top: the letters come off first.
    setup: [
      { move: { from: 'box', to: 'letters', count: p.prompts.length } },
      { move: { from: 'box', to: 'cats', count: p.answers.length } },
      { shuffle: 'letters' },
      ...(mode === 'categories' ? [{ shuffle: 'cats' }] : []),
    ],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'npat', rounds, seconds, pick: Math.min(p.answers.length, mode === 'classic' ? 4 : 6), letters: p.prompts.join('') },
    counters: [],
  };
}

/**
 * Hot Seat, on Would You Rather's questions (prompts = "first|second"; wouldYouRather.ts, its own pack key).
 * packages/rules `hotseat` pattern: each player in turn picks a side in secret while everyone else predicts it.
 */
export function hotSeatDef(rounds = 2, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'hotseat-questions', pack: WYR_PACKS['wyr-party']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'hot-seat',
    name: 'Hot Seat',
    players: { min: 3, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('questions'), pile('used'), { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} }],
    setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'hotseat', rounds },
    counters: [],
  };
}

/**
 * Most Likely To, on a text deck (prompts = "Who is most likely to …"; mostLikelyTo.ts). packages/rules `mlt` pattern
 * puts a prompt up each round and collects everyone's secret vote for another player, for `rounds` rounds.
 */
export function mostLikelyToDef(rounds = 10, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'mlt-party', pack: MLT_PACKS['mlt-party']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'most-likely-to',
    name: 'Most Likely To',
    players: { min: 3, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('questions'), pile('used'), { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} }],
    setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'mlt', rounds },
    counters: [],
  };
}

/** Imposter: hidden players, words to play, and the discussion clock. */
export type ImposterOptions = { imposters: number; white: number; rounds: number; seconds: number; hints: boolean };
export const IMPOSTER_MAX_PLAYERS = 20;

/**
 * Imposter: civilians get the word, the Imposters a hint (or nothing, with hints off), Mr. White nothing (packages/rules `imposter` pattern).
 * The words and hints travel in `deck.text` so the rules can read them; each phone is sent only its own word.
 */
export function imposterDef({ imposters = 1, white = 0, rounds = 5, seconds = 180, hints = true }: Partial<ImposterOptions> = {}, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'imposter-mixed', pack: IMPOSTER_PACKS['imposter-mixed']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'imposter',
    name: 'Imposter',
    players: { min: 3, max: IMPOSTER_MAX_PLAYERS },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length, text: { prompts: p.prompts, answers: p.answers } },
    zones: [pile('box'), pile('words'), pile('used')],
    setup: [{ move: { from: 'box', to: 'words', count: p.prompts.length } }, { shuffle: 'words' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'imposter', imposters, white, rounds, seconds, hints },
    counters: [],
  };
}

export const imposter = imposterDef();

/** The Lobbyist: yes/no questions, one secret player arguing against their own answer (packages/rules `lobbyist` pattern). */
export function lobbyistDef(rounds = 5, minutes = 2, src?: PackSource): GameDef {
  const { id: pack, pack: p } = src ?? { id: 'lobbyist-questions', pack: LOBBYIST_PACKS['lobbyist-questions']! };
  const pile = (id: string): ZoneDef => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'the-lobbyist',
    name: 'The Lobbyist',
    players: { min: 3, max: 20 },
    deck: { base: 'text', pack, prompts: p.prompts.map(() => 1), answers: p.answers.length },
    zones: [pile('box'), pile('questions'), pile('used'), { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} }],
    setup: [{ move: { from: 'box', to: 'questions', count: p.prompts.length } }, { shuffle: 'questions' }],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'lobbyist', rounds, seconds: minutes * 60 },
    counters: [],
  };
}

/** Mafia setup: how many of each special role (the rest are civilians). The rules lower them if there are too few players. */
export type MafiaOptions = { mafia: number; police: number; doctor: number };
export const MAFIA_MAX_PLAYERS = 20;

/**
 * Mafia: no cards to play. The deck's one job is randomness: its crypto shuffle seats the roles (packages/rules
 * `mafia` pattern), which then live in the rules state, each phone seeing only its own.
 */
export function mafiaDef({ mafia = 1, police = 1, doctor = 1 }: Partial<MafiaOptions> = {}): GameDef {
  return {
    schema: 1,
    id: 'mafia',
    name: 'Mafia',
    players: { min: 4, max: MAFIA_MAX_PLAYERS },
    deck: { base: 'text', pack: 'mafia', prompts: [1], answers: MAFIA_MAX_PLAYERS },
    zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
    setup: [],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'mafia', mafia, police, doctor },
    counters: [],
  };
}

export const mafia = mafiaDef();

/** Cabo setup choices. */
export interface CaboOptions {
  /** Cards each (you look at half). */
  cards: 4 | 6;
  /** The app keeps showing the cards you have seen (a memory aid). */
  easy: boolean;
}

/**
 * Cabo: a memory card game on a standard deck (the packages/rules `cabo` pattern deals and holds every card; the one
 * zone is shuffled for the deal). Points A 1 … Q 12, red K 0, black K 13. Lowest wins; past 100 the game ends.
 */
export function caboDef({ cards = 4, easy = false }: Partial<CaboOptions> = {}): GameDef {
  return {
    schema: 1,
    id: 'cabo',
    name: 'Cabo',
    players: { min: 2, max: 5 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
    setup: [],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'cabo', cards, easy },
    counters: [],
  };
}

export const cabo = caboDef();

/**
 * Housie (tambola): 90 numbers on a text deck (answer n = number n + 1; the one prompt card is set aside). The
 * packages/rules `housie` pattern deals tickets, draws numbers for the host and checks claims. The host need not play.
 */
export const housie: GameDef = {
  schema: 1,
  id: 'housie',
  name: 'Housie',
  players: { min: 1, max: 40 },
  deck: { base: 'text', pack: 'housie', prompts: [1], answers: 90 },
  zones: [
    { id: 'bag', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'called', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'spare', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
  ],
  setup: [{ move: { from: 'bag', to: 'spare', count: 1 } }, { shuffle: 'bag' }],
  turns: { order: 'clockwise', enforce: false },
  turn: { pattern: 'housie' },
  counters: [],
};

/** Housie's Bingo variation: 75 balls, 5×5 cards (packages/rules housie pattern, `bingo`). */
export const bingo: GameDef = { ...housie, deck: { base: 'text', pack: 'housie', prompts: [1], answers: 75 }, turn: { pattern: 'housie', bingo: true } };
