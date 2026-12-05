import type { GameDef } from '@cardtable/schema';

/** Plain-language help for one pile. `putVerb` = button label for moving selected cards onto it; `onlyTo` limits where its cards are offered to go. */
export interface ZoneHelp {
  name: string;
  purpose: string;
  putVerb?: string;
  onlyTo?: string[];
  /** Not shown while empty (a deck that is fully dealt out). */
  hideWhenEmpty?: boolean;
  /** Button under your hand that moves your whole hand here (e.g. Teen Patti fold). */
  wholeHand?: string;
}

/** How to play one built-in game, written for first-time players. Shown on the picker, in the lobby and behind the Rules button. */
export interface HowToPlay {
  /** One or two sentences for the game picker. */
  summary: string;
  goal: string;
  /** What each part of the screen is. */
  onScreen: string[];
  /** Numbered steps for your turn. */
  onYourTurn: string[];
  /** How a round ends and who wins. */
  winning: string[];
  /** What the app does and does not check. */
  appChecks: string;
  example?: string[];
  glossary?: [term: string, meaning: string][];
  tips?: string[];
  variations: string[];
  zones: Record<string, ZoneHelp>;
}

const teenPatti: HowToPlay = {
  summary: '3 cards each. Bet chips on who has the best hand. Last player left, or best hand at the show, wins the pot.',
  goal: 'Win the pot: hold the best 3-card hand at the show, or be the last player who has not folded.',
  onScreen: [
    'Your 3 cards are at the bottom. Only you can see them.',
    'Other players are at the top, with their chips.',
    'The Pot in the middle shows how many chips have been bet this round. Everyone starts with 100 chips.',
  ],
  onYourTurn: [
    'Choose to play blind (don’t look at your cards) or seen (look). Blind players bet half as much.',
    'Bet: say your amount out loud, then tap a Bet button. It moves chips from you to the Pot. Blind: bet the current stake. Seen: bet 2× the stake.',
    'Or fold: tap Fold my cards. Your cards go to Folded cards and you sit out the rest of this round.',
    'Tap End turn.',
  ],
  winning: [
    'When only 2 players are left, either can ask for a show (after paying the stake). Both tap Show my cards. The best hand wins.',
    'If everyone else folds, the last player wins without showing.',
    'The winner taps Take the pot. The host then taps Host → New round to collect and deal again. Chips carry over.',
    'Best hands, high to low: Trail (three of a kind) → Pure sequence (3 in a row, same suit) → Sequence (3 in a row) → Colour (same suit) → Pair → High card. A-K-Q is the top sequence, then A-2-3.',
  ],
  appChecks:
    'The app only deals, shows cards and keeps the chip count. It does not check bets or turns. Say every bet out loud. Everyone can see the Pot and everyone’s chips, so the table keeps each other honest.',
  glossary: [
    ['Boot', 'The small starting bet everyone puts in before the deal.'],
    ['Stake', 'The current bet a blind player must match.'],
    ['Chaal', 'A bet by a seen player.'],
    ['Show', 'Both remaining players turn their cards face up.'],
  ],
  variations: [
    'Boot: many groups put in 1–5 chips each before the deal. Tap Bet before the first turn.',
    'Side show: a seen player may ask the previous seen player to compare cards privately; the weaker hand folds.',
    'Wild cards (Joker, AK47, Muflis) are house variations; agree on them before you start.',
  ],
  zones: {
    draw: { name: 'Deck', purpose: 'Cards not dealt yet. Nobody plays from here.' },
    hand: { name: 'hand', purpose: 'Your 3 cards. Only you can see them until you show.' },
    muck: { name: 'Folded cards', purpose: 'Cards of players who folded. Face down, out of this round.', putVerb: 'Fold', wholeHand: 'Fold my cards' },
  },
};

const rummy: HowToPlay = {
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

const bluff: HowToPlay = {
  summary: 'Get rid of all your cards. Play them face down and say what they are — truth or lie. Get caught lying and you pick up the whole pile. Play goes on until only one player still has cards: that player loses.',
  goal: 'Empty your hand as early as you can (1st, 2nd, 3rd…). Do not be the last player still holding cards.',
  onScreen: [
    'All 52 cards are dealt out. Yours are at the bottom; only you can see them.',
    'Centre pile: the face-down cards everyone has played this round, and the rank everyone is claiming.',
    'Other players: their name and how many cards they hold. The player whose turn it is is highlighted.',
  ],
  onYourTurn: [
    'Tap 1 to 4 cards in your hand to pick them (tap again to put one back).',
    'Drag them onto the Centre pile (or just tap the pile). If a rank is already being played this round, they are played as that rank. You may lie.',
    'Starting a new round? After you drop them, tap the rank you claim (for example “K” for Kings).',
    'Can’t or don’t want to play? Tap Pass at the top instead.',
  ],
  winning: [
    'After every play, everyone else gets 20 seconds to Call bluff or Pass.',
    'Call bluff: the cards just played are turned face up for everyone.',
    'Caught lying (they don’t all match the claim): the liar picks up the whole centre pile, and the player who called bluff plays first in a new round, with any rank.',
    'Wrong call (they all match): the caller picks up the whole centre pile, and the player who made the claim plays first in a new round, with any rank.',
    'If everyone passes or the 20 seconds run out, the claim stands and the next player plays the same rank (or passes).',
    'When everyone else passes their turn in a row, the centre pile is cleared away (out of the game) and the last player who played cards plays first in a new round, with any rank.',
    'When you play your last cards and nobody calls bluff (or a bluff call on them is wrong), you finish: 1st, then 2nd, and so on. You keep watching, but you no longer take turns or call bluff.',
    'If the player who should play first next has finished, the next player still in the game plays first.',
    'The game goes on until only one player still has cards. That player is last and loses.',
  ],
  appChecks: 'The app runs Bluff for you: it keeps the turns, the claimed rank, the 20-second bluff calls and who picks up the pile. You still say your claim out loud, for fun.',
  example: [
    'Ravi drags 2 cards onto the pile; the round is Kings, so they count as “2 Kings”.',
    'Asha taps Pass. Meera taps Call bluff. The cards are turned over: K♠ and 4♦. Ravi lied, so Ravi picks up the whole centre pile and Meera plays first.',
    'Meera starts a new round: she drops 1 card and taps Q. Nobody calls bluff in 20 seconds. Ravi plays “2 Queens” too, Asha passes, Meera passes: the pile is cleared and Ravi starts a new rank.',
  ],
  tips: ['Real cards are safest when the pile is big.', 'If someone claims 4 Kings and you hold a King, they are lying.'],
  variations: [
    'Some groups claim the next rank up each turn (Aces, then 2s, then 3s…) instead of repeating the same rank. Not supported by the app yet.',
    'With 6 or more players some groups use 2 decks. Not supported by the app yet.',
  ],
  zones: {
    draw: { name: 'Deck', purpose: 'Empty after the deal.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    centre: { name: 'Centre pile', purpose: 'Face-down cards played this round. A bluff call decides who picks it up.' },
    out: { name: 'Cleared cards', purpose: 'Finished rounds. Out of the game (not shown on the table).' },
  },
};

const kaaliTeeri: HowToPlay = {
  summary: 'Bid for points, pick trump and call secret partner cards, then win hands. The 3♠ (Kaali Teeri) is worth 30.',
  goal: 'Bid winner: take MORE points than your bid with your secret partners. Everyone else: stop them.',
  onScreen: [
    'The strip above the Middle shows the bid, who made it, the trump suit, the partner cards and the points so far.',
    'The Middle shows the hand being played. On your turn, drag a card from your hand onto it.',
    'Each player shows the points they have taken so far.',
  ],
  onYourTurn: [
    'Bidding: tap Bid to go higher (+5 each time, opening 125), or Pass. Passing is final. Last bidder left wins.',
    'Bid winner: you have 60 seconds to pick a trump suit, then call partner cards you do not hold (how many is set before the game; Auto = 1 card with 4 players, 2 with 5–7, 3 with 8). Whoever holds one is secretly on your team. If time runs out, the app picks your longest suit and the best cards you don’t hold.',
    'Play: drag one card onto the Middle. You must follow the suit led if you can. Otherwise play trump (it can win) or any card.',
    'Highest trump wins the hand; with no trump, the highest card of the led suit. The winner takes the points and leads next.',
    'Bidding is easiest with your phone upright; for the hands, turn it sideways.',
  ],
  winning: [
    'Points: 3♠ = 30 · every A, K, Q, J, 10 = 10 · every 5 = 5 · the rest 0. 250 in all.',
    'A partner is revealed the moment they play a called card.',
    'When all cards are played: the bid team made it if it took MORE than the bid (equal is not enough).',
    'Made it: bid winner scores 2× the bid, each partner 1× the bid, others 0. Missed: bid winner loses the bid, each other player scores the bid.',
    'The host picks how many rounds to play (5 unless changed). Scores add up; the deal moves one seat on each round. After each round everyone sees the scores, then the next round deals.',
    'After the last round the host ends the game or keeps going for more rounds. Highest total wins.',
  ],
  appChecks: 'The app runs everything: bidding, turns, follow suit, who wins each hand, partner reveals and the score.',
  glossary: [
    ['Kaali Teeri', '“Black three”: the 3 of spades, worth 30 points. It ranks as an ordinary 3.'],
    ['Trump', 'The suit the bid winner picks. Any trump beats every other suit.'],
    ['Partner card', 'A card the bid winner calls. Its holder joins the bid team in secret.'],
  ],
  tips: [
    'Count your aces and kings before you bid: each is a hand you can probably win.',
    'Make your longest suit trump. Call partners in your weakest suits.',
    'The hand with the 3♠ in it is usually the one to win.',
  ],
  variations: [
    'Odd player counts: 2s are taken out so the deal is even (5 players: 2♣ 2♦; 6 players: all four 2s). They score nothing.',
    'Two decks (host’s choice): 6 players get 17 cards each (one 2♣ and one 2♦ out), 8 players 13 each. 500 points, opening bid 250.',
    'Two decks: if two identical cards are played in one hand, the second one wins. Only the first copy of a called card played makes a partner; whoever plays the other copy is not one. You can’t call a card you hold a copy of.',
  ],
  zones: {
    draw: { name: 'Deck', purpose: 'Empty after the deal.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    trick: { name: 'Middle', purpose: 'The hand being played. Drag one card here on your turn.', putVerb: 'Play' },
    won: { name: 'hands won', purpose: 'Cards from the hands you won, face down.' },
  },
};

const judgement: HowToPlay = {
  summary: 'Say exactly how many tricks you will win, then win exactly that many. Hands shrink each round; trump rotates.',
  goal: 'Score the most points over all rounds. You only score when you win exactly the number of tricks you bid.',
  onScreen: [
    'The strip above the Middle shows the round, the cards each player holds, the trump suit and the bids so far.',
    'Each player shows their bid and the tricks they have won this round (“bid 2 · won 1”).',
    'Scores (top) shows the score sheet: every round and everyone’s total.',
  ],
  onYourTurn: [
    'Bid: tap a number, 0 up to the cards in your hand: the tricks you think you will win. The player after the dealer bids first; the dealer bids last.',
    'The dealer may not bid the number that makes all bids add up to the cards in the round (it is greyed out), so someone must miss.',
    'Play: drag one card onto the Middle. Follow the suit led if you can. If you can’t, play trump to win or any other card.',
    'Highest trump wins the trick; with no trump, the highest card of the suit led. The winner leads the next trick.',
  ],
  winning: [
    'Win exactly your bid: bid 0 or 1 = 10 points, bid 2 or more = 10 × your bid (bid 4, won 4 = 40).',
    'Win more or fewer than you bid: you lose points. Bid 0 = −5, bid 1 = −10, bid 2 or more = −10 × your bid (bid 3, won 2 = −30).',
    'Default game: 8 rounds of 7, 6, 5, 4, 3, 2, 1, 1 cards. Trump goes ♠ ♦ ♣ ♥ and repeats. The dealer moves one seat each round.',
    'Round 8 is blind: bid before you look at your card. After the last round the highest total wins; ties share the win.',
  ],
  appChecks: 'The app runs everything: deals, the bidding order and the dealer rule, follow suit, who wins each trick, the scores and the next round.',
  glossary: [
    ['Trick', 'One card from each player. The best card wins all of them.'],
    ['Trump', 'This round’s strong suit. Any trump beats every other suit.'],
    ['Hook rule', 'The dealer, bidding last, cannot make the bids add up to the cards in the round.'],
  ],
  tips: [
    'Count sure winners before you bid: aces, kings with company, and trumps.',
    'Once you have won your bid, play low and try to lose the rest.',
    'In the blind round, bidding 0 is usually safer.',
  ],
  variations: [
    'Rounds: 7 → 1 then blind (taash.in), 7 → 1 only, or down and back up. Pick when you create the game.',
    'Max cards: start from more than 7 with fewer players (13 cards for up to 4 players).',
    'Scoring: 10 + bid for an exact bid, instead of 10 / 10 × bid.',
  ],
  zones: {
    draw: { name: 'Deck', purpose: 'Empty after the deal.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    trick: { name: 'Middle', purpose: 'The trick being played. Drag one card here on your turn.', putVerb: 'Play' },
    won: { name: 'tricks won', purpose: 'Cards from the tricks you won, face down.' },
  },
};

// In Klondike, cards from the Waste, Foundations and columns only ever go to a Foundation or a column.
const build = [1, 2, 3, 4].map((n) => `f${n}`).concat([1, 2, 3, 4, 5, 6, 7].map((n) => `t${n}`));
const columns = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7].map((n): [string, ZoneHelp] => [`t${n}`, { name: `Column ${n}`, purpose: 'Build down in alternating colours.', putVerb: `To column ${n}`, onlyTo: build }]),
);
const foundations = Object.fromEntries(
  [1, 2, 3, 4].map((n): [string, ZoneHelp] => [`f${n}`, { name: `Foundation ${n}`, purpose: 'Build one suit from A up to K.', putVerb: `To foundation ${n}`, onlyTo: build }]),
);

const solitaire: HowToPlay = {
  summary: 'Classic patience for one player. Build all four suits from Ace up to King.',
  goal: 'Move all 52 cards onto the 4 Foundations, one suit each, from A up to K.',
  onScreen: [
    'Stock (top left): face-down cards to turn over when you are stuck. Waste: the cards you turned; only the top one can be played.',
    'Foundations (top right): 4 empty spaces. Each one takes a single suit, Ace first.',
    'Columns 1–7: face-up cards sit on top of hidden ones.',
  ],
  onYourTurn: [
    'Tap a face-up card. Buttons appear naming where it can go. Tap one.',
    'In the columns, build down in alternating colours: a red 6 on a black 7.',
    'Tapping a card in a column also takes every card on top of it, so you can move a whole run.',
    'When a column’s top card is face down, tap it → Turn face up.',
    'Only a King (or a run starting with a King) may go into an empty column.',
    'Stuck? Tap the Stock → Turn over a card. When the Stock is empty, tap the Waste → Turn the Waste back over.',
  ],
  winning: ['You win when all four Foundations reach King.', 'If no move is left, the game is lost. Start a new one from the home screen.'],
  appChecks: 'The app does not check your moves. Follow the colour and order rules yourself.',
  variations: ['Draw 3: turn 3 cards at a time and play only the top one.', 'Vegas: one pass through the Stock only.'],
  zones: {
    stock: { name: 'Stock', purpose: 'Face down. Turn cards over onto the Waste when you are stuck.', onlyTo: ['waste'] },
    waste: { name: 'Waste', purpose: 'Turned cards. Only the top one can be played.', putVerb: 'Turn over onto Waste', onlyTo: build },
    ...foundations,
    ...columns,
  },
};

const lastCard: HowToPlay = {
  summary: 'Match the top card by suit or number. First to play every card wins.',
  goal: 'Be the first to get rid of all your cards.',
  onScreen: ['Draw pile and play pile in the middle. Your 7 cards at the bottom.'],
  onYourTurn: [
    'Play one card that matches the top card’s suit or number.',
    'Can’t play? The app draws a card for you and your turn ends.',
    '8 = wild: play it on anything, then pick the next suit.',
    '2 = next player draws 2 and misses a turn. J = skip the next player. Q = reverse direction.',
  ],
  winning: ['The first player with no cards left wins.', 'Say “Last card!” when you have one card left.'],
  appChecks: 'The app checks every play, draws for you when you are stuck, and runs the special cards.',
  variations: ['Pick a variation before you start. The colour-card variations play the same way with their own deck.'],
  zones: {
    draw: { name: 'Draw pile', purpose: 'Tap to draw a card instead of playing. Drawing ends your turn.' },
    discard: { name: 'Play pile', purpose: 'Play a card here that matches the top card.', putVerb: 'Play' },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
  },
};

const lastCardStack: HowToPlay = {
  ...lastCard,
  summary: 'Last Card where a 2 can answer a 2: the draw grows (+2, +4, …) until someone can’t stack.',
  onYourTurn: [
    ...lastCard.onYourTurn.slice(0, 3),
    '2 = next player draws 2, unless they play a 2 too: then the next one draws 4, and so on. Whoever draws also misses the turn.',
    'J = skip the next player. Q = reverse direction.',
  ],
};

const lastCardDraw: HowToPlay = {
  ...lastCard,
  summary: 'Last Card where you keep drawing until you can play.',
  onYourTurn: [lastCard.onYourTurn[0]!, 'Can’t play? The app draws for you until a card fits. Then play it.', ...lastCard.onYourTurn.slice(2)],
};

/** Last Card on the colour deck (Teal ▲, Rose ✦, Saffron ●, Plum ■). One entry per variation, by def id. */
const colour: HowToPlay = {
  summary: 'Match the top card’s colour or symbol. First to play every card wins.',
  goal: 'Be the first to get rid of all your cards.',
  onScreen: ['Draw pile and play pile in the middle. Your 7 cards at the bottom.'],
  onYourTurn: [
    'Play a card of the same colour, or the same number or symbol.',
    'Can’t play? The app draws one for you and your turn ends.',
    'Skip ⦸ skips the next player. Reverse ⇄ turns play around. +2: the next player draws 2 and misses a turn.',
    'Wild: play on anything and pick the colour. Wild +4: the same, and the next player draws 4 and misses a turn.',
  ],
  winning: ['The first player with no cards left wins.', 'Saying “Last card!” is up to you: the app doesn’t check it.'],
  appChecks: 'The app checks every play, draws for you when you are stuck, and runs the action cards.',
  variations: ['Pick a variation before you start: Classic, Stacking, Draw till you play, Seven-Zero or Liar’s.'],
  zones: {
    draw: { name: 'Draw pile', purpose: 'Tap to draw a card instead of playing. Drawing ends your turn.' },
    discard: { name: 'Play pile', purpose: 'Play a card here that matches the top card.', putVerb: 'Play' },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
  },
};
const colourTurn = (extra: string) => [...colour.onYourTurn, extra];
const colourClassic: HowToPlay = {
  ...colour,
  onYourTurn: colourTurn('Wild +4 is only allowed if you have no card of the colour in play. The next player may Challenge: caught, you draw 4; wrong, they draw 6.'),
};
const colourStack: HowToPlay = {
  ...colour,
  summary: 'Last Card where a +2 answers a +2 (and +4 a +4): the draw grows until someone can’t.',
  onYourTurn: colourTurn('Hit by +2? Play a +2 to pass it on, bigger. Can’t? Draw the lot and miss your turn. Same for +4.'),
};
const colourDraw: HowToPlay = {
  ...colour,
  summary: 'Last Card where you keep drawing until you can play.',
  onYourTurn: [colour.onYourTurn[0]!, 'Can’t play? The app draws for you until a card fits. Then play it.', ...colour.onYourTurn.slice(2)],
};
const colourSevenZero: HowToPlay = {
  ...colour,
  summary: 'Last Card where a 7 swaps hands with anyone and a 0 moves every hand one seat on.',
  onYourTurn: colourTurn('7: pick a player and swap hands. 0: every hand moves to the next player.'),
};
const colourLiar: HowToPlay = {
  ...colour,
  summary: 'Last Card played face down: any card can go, if nobody calls “Liar!”.',
  onYourTurn: [
    'Play any card face down: you say it matches. Or tap the Draw pile.',
    'Everyone else has a few seconds to call “Liar!”. Nobody calls: the card turns up and counts, even if it was a lie.',
    'Called and it didn’t match: it comes back and you draw 2. It did match: the caller draws 2.',
    ...colour.onYourTurn.slice(2),
  ],
  appChecks: 'The app checks every call, deals the penalties and runs the action cards.',
};

const fillBlank: HowToPlay = {
  summary: 'A judge reads a prompt with a blank. Everyone else secretly plays the funniest answer card. The judge picks a winner.',
  goal: 'Be first to the target score (7 by default) by playing the answer the judge likes best.',
  onScreen: ['The prompt card is in the middle. Your 7 answer cards are at the bottom.', 'Scores and who has played show at the top.'],
  onYourTurn: [
    'Tap an answer card, then Submit. A prompt with two blanks takes two cards, in order.',
    'When everyone has played, the cards are shuffled and shown without names.',
    'The judge taps the funniest. Its owner gets a point. Hands refill to 7 and the next player judges.',
  ],
  winning: ['First to the target score wins. The host can end the game any time from the host menu.'],
  appChecks: 'The app runs everything: deals, hides who played what, scores and rotates the judge. Slow players get a card played for them when time runs out.',
  variations: ['Family or Spicy (adults) cards.', 'Rando: a pretend player plays random cards. Losing to Rando is a rite of passage.', 'Everyone votes: no judge, vote for any card but your own.'],
  zones: {
    answers: { name: 'Answer deck', purpose: 'Refills hands.' },
    prompts: { name: 'Prompt deck', purpose: 'The prompts still to come.' },
    prompt: { name: 'Prompt', purpose: 'This round’s prompt.' },
    submitted: { name: 'Played cards', purpose: 'Answers played this round, shown without names.' },
    usedAnswers: { name: 'Used answers', purpose: 'Shuffled back in when the deck runs low.' },
    usedPrompts: { name: 'Used prompts', purpose: 'Prompts already played.' },
    hand: { name: 'hand', purpose: 'Your answer cards. Only you can see them.' },
  },
};

const truthOrDare: HowToPlay = {
  summary: 'Spin the bottle. The neck picks who asks, the base who answers. Truth or dare? Adults only.',
  goal: 'No winner: have fun. Anyone can pass, and nobody does anything they are not up for.',
  onScreen: ['Everyone sits in a circle around the bottle.', 'Neck = asks. Base = answers.'],
  onYourTurn: [
    'Tap Spin. The bottle stops on two players.',
    'The answerer taps Truth or Dare.',
    'The asker gets 5 secret options (Shuffle for new ones, twice) and taps one. Everyone sees it.',
    'Answer or do it. The asker taps Done, and the asker spins next. Not up for it? Pass.',
  ],
  winning: ['No points. The host ends the game from the host menu.'],
  appChecks: 'The app spins the bottle (truly random), deals the options, keeps them secret from the answerer and counts passes.',
  variations: ['Couples: flirty, partners only. Nothing with anyone else’s partner.', 'Singles: spicy, with willing players only.'],
  zones: {
    dares: { name: 'Dares', purpose: 'Dares still to come.' },
    truths: { name: 'Truths', purpose: 'Truths still to come.' },
    usedDares: { name: 'Used dares', purpose: 'Shuffled back in when the deck runs low.' },
    usedTruths: { name: 'Used truths', purpose: 'Shuffled back in when the deck runs low.' },
    prompt: { name: 'This round', purpose: 'The truth or dare everyone sees.' },
    hand: { name: 'Options', purpose: 'The asker’s 5 options. Only the asker sees them.' },
  },
};

const neverHaveIEver: HowToPlay = {
  summary: 'Take turns reading a “Never have I ever…”. Everyone answers I have or I have not, then all answers show.',
  goal: 'No winner: find out who has done what. Traditionally, everyone who has takes a sip.',
  onScreen: ['Whose turn it is, and the statement once it is asked.', 'Who has answered so far, then everyone’s answer.'],
  onYourTurn: [
    'You get 5 secret options. Tap one, then Ask.',
    'Everyone (you too) taps I have or I have not. Nobody sees answers until all are in.',
    'All answers show. If you have: take a sip.',
    'The next player round the circle asks.',
  ],
  winning: ['No points. Each player’s “I have” count shows next to their name. The host ends the game from the host menu.'],
  appChecks: 'The app deals the options, keeps answers hidden until everyone has answered, and moves the turn round the circle.',
  variations: ['Party: fine for most groups.', 'Spicy: sex and dating. Adults only.'],
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    questions: { name: 'Statements', purpose: 'Statements still to come.' },
    used: { name: 'Used', purpose: 'Shuffled back in when the deck runs low.' },
    prompt: { name: 'This round', purpose: 'The statement everyone answers.' },
    hand: { name: 'Options', purpose: 'Your 5 options on your turn. Only you see them.' },
  },
};

const mafia: HowToPlay = {
  summary: 'Secret roles. Each night the mafia kill, the police investigate, the doctors save. Each day everyone votes someone out.',
  goal: 'Town (civilians, police, doctors): vote out every mafia member. Mafia: kill until only one other player is left.',
  onScreen: ['Your role, only on your phone. Keep it hidden.', 'Who is still in. Players who are out show their role.'],
  onYourTurn: [
    'Night: mafia pick who to kill, police pick someone to suspect, doctors pick someone to save. Each team must agree on one player: if their top picks tie, that team picks again. Civilians wait.',
    'Morning: everyone sees who the mafia attacked, and whether a doctor saved them. Everyone sees if police guessed right, but not whom they suspected. Police see their own answer.',
    'Day: talk it over, then everyone still in votes to eliminate one player. Most votes is out. A tie: everyone votes again until one player has the most.',
    'Night falls again.',
  ],
  winning: ['Town wins when every mafia member is out.', 'Mafia win when only one player who is not mafia is left.'],
  appChecks: 'The app deals roles at random, keeps every role and night pick secret, counts the votes and announces each night and day.',
  variations: ['Choose how many mafia, police and doctors before starting; everyone else is a civilian. Too many for the group? The app lowers them.'],
  zones: { deck: { name: 'Roles', purpose: 'Shuffled to deal roles.' } },
};

const housie: HowToPlay = {
  summary: 'Tambola: the host calls out numbers, everyone marks their own ticket, first to complete a pattern shouts and wins it.',
  goal: 'Win prizes: First, Second and Third line, Four corners, and Full house 1, 2 and 3.',
  onScreen: ['Players: only your own ticket. The called numbers are NOT shown: listen to the host!', 'Host: the number to call out, the board of numbers called, and the ticket checker.'],
  onYourTurn: [
    'Host: tap Next number and call it out loud.',
    'Players: if it is on your ticket, tap it to mark it. Miss one and that is on you.',
    'Done a pattern? Shout it! The host picks your name and the prize and taps Check.',
    'The app checks your ticket against the numbers really called: a winner, or a bogey for everyone to laugh at.',
  ],
  winning: ['Each prize goes to the first valid claim. The game ends when Full house 3 is won (or the host ends it).'],
  appChecks: 'The app deals random tickets, draws the numbers (no repeats), and checks claims against the numbers called, not against marks.',
  variations: ['The host can play too (they get a ticket), or just run the game.'],
  zones: { bag: { name: 'Bag', purpose: 'Numbers not yet drawn.' }, called: { name: 'Called', purpose: 'Numbers drawn.' }, spare: { name: 'Spare', purpose: 'Unused.' } },
};

/** How to play each built-in template, by GameDef id. */
export const howToPlay: Record<string, HowToPlay> = { 'teen-patti': teenPatti, 'rummy-13': rummy, bluff, 'kaali-teeri': kaaliTeeri, judgement, 'last-card': lastCard, 'last-card-stack': lastCardStack, 'last-card-draw': lastCardDraw, 'last-card-colour': colourClassic, 'last-card-colour-stack': colourStack, 'last-card-colour-draw': colourDraw, 'last-card-colour-seven-zero': colourSevenZero, 'last-card-colour-liar': colourLiar, 'fill-blank': fillBlank, 'truth-or-dare': truthOrDare, 'never-have-i-ever': neverHaveIEver, mafia, housie, klondike: solitaire };

/** Help for a game: the built-in text, or a minimal fallback from the def's own notes. Variants (e.g. "teen-patti-blind") match by prefix. */
export function rulesFor(def: Pick<GameDef, 'id' | 'notes'>): HowToPlay | null {
  const known = howToPlay[def.id] ?? Object.entries(howToPlay).find(([id]) => def.id.startsWith(id))?.[1];
  if (known) return known;
  if (!def.notes?.length) return null;
  return { summary: def.notes[0]!, goal: '', onScreen: [], onYourTurn: def.notes, winning: [], appChecks: 'The app does not check the rules. Play the way your group agrees.', variations: [], zones: {} };
}
