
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

const scat: HowToPlay = {
  summary: 'Three cards each. Get as close to 31 as you can in one suit. The lowest hand each round loses a life. Also called 31.',
  goal: 'Have the best three cards, and be the last player with a life left.',
  onScreen: [
    'Your three cards are at the bottom, with your score. The cards that count have their points under them.',
    'Points: A = 11, K, Q and J = 10, 2 to 10 as shown. Three of a kind = 30½.',
    'Everyone else is at the top. The dots are their lives.',
  ],
  onYourTurn: [
    'Take one card: the top of the stock (only you see it) or the top of the discard pile (everyone sees it).',
    'Then tap one of your four cards to discard it.',
    'Or knock instead of taking a card. Everyone else gets one last turn, then all cards are shown.',
  ],
  winning: [
    'Only one suit counts. K♥ 7♥ 9♠ is worth 17, not 26.',
    'Get exactly 31 and the round ends at once, even straight from the deal.',
    'When the cards are shown, the lowest score loses a life, even if that player knocked. Players tied for lowest all lose one, unless everyone is tied: then nobody does.',
    'No lives left? You are out, but you can watch. The last player left wins.',
  ],
  appChecks: 'The app deals, adds up your score, spots a 31, gives the last turns, takes the lives and shuffles the discard pile into a new stock if it runs out.',
  glossary: [
    ['Knock', 'End the round. You take no more turns; everyone else gets one.'],
    ['Stock', 'The face-down cards not dealt yet.'],
  ],
  tips: ['You only have to beat the lowest hand. Knocking early with 21 or more often catches someone.', 'Watch what others take from the discard pile: it tells you their suit.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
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
    'Made it: bid winner scores 2× the bid, each partner 1× the bid, others 0. Missed: bid winner loses the bid, partners score nothing, everyone else scores the bid.',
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

const elevens: HowToPlay = {
  summary: 'Play a card and make 11 with the face-up cards in the centre. Collect the most cards.',
  goal: 'Have the most cards collected when the deck and every hand run out.',
  onScreen: [
    'The centre holds the face-up cards anyone can take.',
    'Under each name is a pile with the number of cards they have collected.',
    'Your hand is at the bottom. Nobody else sees it.',
  ],
  onYourTurn: [
    'Tap a card in your hand. The cards it takes light up in the centre, and the button says what will happen.',
    'Your card and one or more centre cards must add up to 11: 2 + 9, 3 + 8, 4 + 7, 5 + 6, 10 + A, or 2 + 4 + 5. An ace counts as 1. You collect them all, your own card too.',
    'If there is more than one way, you choose. If nothing makes 11, your card stays in the centre for others to take.',
    'A queen takes a queen, and a king takes a king. With no match in the centre you can’t play it, unless you have nothing else left: then one goes down in the centre.',
    'A jack sweeps every card in the centre.',
  ],
  winning: [
    'Whenever the centre is cleared, up to 4 new cards are turned up from the deck.',
    'After everyone has played 4 cards, everyone gets 4 more. Near the end it may be fewer, always the same number each.',
    'When no equal deal is left, the game ends. Cards still in the centre belong to nobody. Most cards wins; ties share it.',
  ],
  appChecks: 'The app deals, finds every way to make 11, turns up new cards and counts what each player collects.',
  tips: ['Save a jack for a full centre.', 'When you must leave a card, leave one that makes no easy 11 for the next player.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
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

const hearts: HowToPlay = {
  summary: 'Four players, 13 cards each. Take tricks without taking hearts or the Queen of spades.',
  goal: 'Lose the fewest points. Every heart you take costs 1; the Queen of spades costs 13.',
  onScreen: [
    'The strip above the Middle shows the round, where this round’s cards are passed, and the target.',
    'Each player shows their total (it only goes down). Scores (top) shows every round.',
  ],
  onYourTurn: [
    'Start of a round: pick 3 cards to pass, then tap Pass. Rounds go: pass left, right, across, then no passing, and repeat. Everyone passes at once.',
    'Whoever holds the 2♣ leads it. Then drag one card onto the Middle on your turn.',
    'Follow the suit led if you can. If you can’t, play anything: a good time to drop hearts or the Queen of spades.',
    'The highest card of the suit led takes the trick and leads next. There is no trump.',
    'You can’t lead a heart until someone has taken one (unless you hold only hearts).',
  ],
  winning: [
    'End of a round: −1 for each heart you took, −13 for the Queen of spades.',
    'Shoot the moon: take all 13 hearts and the Queen of spades, and everyone else gets −26 instead of you.',
    'When someone reaches the target (−100 by default), the game ends. The highest total (closest to 0) wins; ties share it.',
  ],
  appChecks: 'The app runs everything: the pass, the 2♣ lead, follow suit, the hearts rule, who takes each trick, the scores and the next round.',
  glossary: [
    ['Trick', 'One card from each player. The highest card of the suit led takes them all.'],
    ['Broken', 'Hearts are broken once someone has taken a heart. Then hearts can be led.'],
    ['Shoot the moon', 'Take every heart and the Queen of spades: everyone else loses 26.'],
  ],
  tips: ['Pass high spades if you don’t have many spades: the Queen of spades is dangerous.', 'Get rid of a whole suit early, so you can drop bad cards when it is led.'],
  variations: ['Game to: 50 points (shorter) or 100.'],
  zones: {
    draw: { name: 'Deck', purpose: 'Empty after the deal.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    trick: { name: 'Middle', purpose: 'The trick being played. Drag one card here on your turn.', putVerb: 'Play' },
    won: { name: 'tricks taken', purpose: 'Cards from the tricks you took, face down.' },
  },
};

const germanWhist: HowToPlay = {
  summary: 'Two players. Win 13 tricks to build the best hand you can, then play that hand: only the last 13 tricks count.',
  goal: 'Win the most tricks in the second half.',
  onScreen: [
    'The strip shows the trump suit, and how many cards are left to win or the score of the second half.',
    'The turned-up card is what this trick is played for.',
  ],
  onYourTurn: [
    'Drag one card onto the Middle. The other player answers with one card.',
    'First half: play any card you like, you don’t have to follow suit. The winner takes the turned-up card; the loser takes the next card from the stock, unseen.',
    'Second half (the stock is gone): follow the suit led if you can. If you can’t, play anything.',
    'The highest card of the suit led wins, unless someone played a trump: then the highest trump wins. The winner leads next.',
  ],
  winning: ['The first 13 tricks score nothing: they only win you cards.', 'The last 13 tricks count. Whoever wins more of them wins the game.'],
  appChecks: 'The app deals, sets trump, hands out the cards you win, makes you follow suit in the second half and counts the tricks.',
  glossary: [
    ['Trick', 'One card from each player. The best one wins both.'],
    ['Trump', 'The suit of the first card turned up. It beats every other suit, all game.'],
    ['Stock', 'The 26 cards left after the deal.'],
  ],
  tips: ['A low card turned up? Lose the trick on purpose: the unseen card may be better.', 'Save high trumps for the second half.'],
  variations: [],
  zones: {
    draw: { name: 'Stock', purpose: 'The loser of the trick takes the next card from here, unseen.', hideWhenEmpty: true },
    up: { name: 'Prize', purpose: 'The winner of this trick takes this card.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    trick: { name: 'Middle', purpose: 'The trick being played. Drag one card here on your turn.', putVerb: 'Play' },
    won: { name: 'tricks taken', purpose: 'Cards from the tricks you took, face down.' },
  },
};

const speed: HowToPlay = {
  summary: 'Two players, no turns. Both play as fast as they can onto the two piles in the middle.',
  goal: 'Be the first to play all 20 of your cards.',
  onScreen: [
    'Your 5 cards are at the bottom. The rest of your 20 wait face down in your own pile.',
    'The two face-up cards in the middle are what you play on. Beside each is a face-down stuck pile.',
    'The number beside each name is the cards they still have to play.',
  ],
  onYourTurn: [
    'There are no turns: play whenever you can.',
    'Tap a card that is one higher or one lower than either middle card. Suits don’t matter, and an ace goes on a king or a 2.',
    'If it fits both piles, tap the pile you want.',
    'You get a new card by itself, so you always hold 5 until your pile runs out.',
    'Both going for the same pile? The first to get there has it. The other card goes back to its hand.',
  ],
  winning: ['The first to play their last card wins at once.', 'If the other player leaves, you win.'],
  appChecks: 'The app deals and refills your hand. When neither of you can play it counts 3, 2, 1 and turns up a new card on each pile. It does the same if nobody plays for 20 seconds. When the stuck piles run out, it shuffles the played cards into new ones.',
  tips: ['Look for runs: a 6, then a 7, then an 8 can all go at once.', 'Fits both piles? Pick the one that leaves your next card a place to go.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
};

const golf: HowToPlay = {
  summary: 'Six face-down cards each, in two rows of three. Swap them one at a time for better ones. The lowest total wins.',
  goal: 'Have the fewest points when all the cards are turned up.',
  onScreen: [
    'Your six cards are at the bottom; everyone else’s are above. Nobody knows a face-down card, not even its owner.',
    'The number beside each name is what their face-up cards add up to.',
    'Points: K = 0, 2 = −2, A = 1, 3 to 10 as shown, J and Q = 10.',
  ],
  onYourTurn: [
    'To start, everyone turns up any two of their cards.',
    'Then, on your turn, take the top card of the stock (unseen until you take it) or of the discard pile.',
    'Tap the card of yours it replaces, face up or face down. That one goes on the discard pile, and your new card stays face up. You must replace a card every time.',
  ],
  winning: [
    'Two cards of the same rank, one above the other, cancel out: that column is worth 0.',
    'When someone has all six cards face up, everyone else gets one last turn. Then every card is turned up.',
    'The lowest total wins; ties share it.',
  ],
  appChecks: 'The app deals, keeps face-down cards hidden, adds up the points, gives the last turns and shuffles a new stock if it runs out.',
  tips: ['Two 2s in a column score 0, not −4: keep them in different columns.', 'Ahead? Turn up your last card quickly, before the others catch up.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
};

const deckZone: HowToPlay['zones'] = { deck: { name: 'Deck', purpose: 'Used by the app. Nothing to do here.' } };

const tenRush: HowToPlay = {
  summary: 'Two players, half the deck each, no turns. Spot two cards that match or add up to 10, and cover them before the other player does.',
  goal: 'Be the first to get rid of your whole pile.',
  onScreen: [
    'Eight open piles: your four are at the bottom, the other player’s four are above.',
    'Your face-down pile, with how many cards are left in it. Nobody sees its next card, not even you.',
  ],
  onYourTurn: [
    'There are no turns: both of you play at the same time, as fast as you can.',
    'Tap two cards, on any of the eight piles, that have the same value (8 and 8, K and K) or add up to 10 (7 and 3, 5 and 5, 9 and A).',
    'Your next two cards cover them: the first goes on the first card you tapped. Then look for another pair.',
    'No pairs left? After 3, 2, 1, you each tap a pile for your next card. Both cards land together, and you play on.',
  ],
  winning: [
    'The first player with no cards left wins.',
    'With one card left, it covers the first card you tap of a pair, and you win.',
    'If you both run out on the same 3, 2, 1, you share the win.',
  ],
  appChecks: 'The app deals, spots when no pairs are left and counts you in. If you both go for the same card, the faster tap gets it. If nobody plays for 20 seconds, it does the 3, 2, 1 as well, and it picks a pile for anyone who doesn’t choose one in 5 seconds.',
  tips: ['An ace is 1. 10, J, Q and K only match their own kind.', 'Look at the other player’s piles too: they are yours to play on.', 'A wrong pair costs nothing: just tap again.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Split in half to deal.' } },
};

const goose: HowToPlay = {
  summary: 'An old race game for 2 to 6. Throw two dice and hop round the board. First to land on 63 wins.',
  goal: 'Land on square 63, exactly.',
  onScreen: ['Your goose wears the scarf colour shown beside your name. The number beside each name is their square.', 'Squares marked i do something. Tap one to see it up close and read what it does.', 'Geese can share a square.'],
  onYourTurn: [
    'Tap Throw the dice. Your goose hops that many squares.',
    'Land on a goose and you fly on by the same number again. Another goose? Keep going.',
    'First throw: a 9 is special. A 6 and a 3 take you to 26, a 4 and a 5 to 53.',
    '6 The bridge: across to 12.',
    '19 The inn: miss a turn.',
    '31 The well and 52 The prison: wait until another player lands there and takes your place.',
    '42 The maze: back to 30. 58 Death: back to square 1.',
  ],
  winning: ['The first to land on 63 wins.', 'Throw too much and you count up to 63, then step back for the rest.'],
  example: ['You throw 6 on your first turn and land on the bridge: it takes you across to 12.', 'Next you throw 6 again and land on 18, a goose: you fly on 6 more, to 24.'],
  variations: [],
  appChecks: 'The app throws the dice, moves the geese and keeps track of who is waiting. If nobody at the table could move, it lets everyone out. If the room has a turn timer and it runs out, it throws for you.',
  tips: ['Close to 63, a big throw can bounce you back onto Death.', 'Stuck in the well? Hope for company.'],
  zones: { deck: { name: 'Dice', purpose: 'Used by the app to throw the dice. Nothing to do here.' } },
};

const baghChal: HowToPlay = {
  summary: 'A board game from Nepal for two. One plays 4 tigers, the other 20 goats. Tigers hunt, goats surround.',
  goal: 'Tigers: eat 5 goats. Goats: trap all 4 tigers so that none can move.',
  onScreen: [
    'The board has 25 points joined by lines. The tigers start on the red corners.',
    'Above the board: goats still to come in, goats eaten out of 5, and tigers trapped out of 4.',
    'Your side is shown beside your name. When you can choose, the points you may tap are marked.',
  ],
  onYourTurn: [
    'Goats: tap any empty point to put a goat there. No goat can move until all 20 are in.',
    'Goats, once all are in: tap a goat, then an empty point next to it along a line.',
    'Tigers: tap a tiger, then an empty point next to it along a line.',
    'Or jump over a goat right next to the tiger, in a straight line, to the empty point behind it. That goat is eaten. One goat a turn, and you never have to jump.',
    'Tigers can’t jump over a tiger, or over 2 goats in a row.',
  ],
  winning: [
    'The tigers win a game when they have eaten 5 goats. The goats win it when no tiger can move.',
    'Then you swap sides and play again. Whoever’s tigers ate more goats wins. The same number is a draw.',
    'Playing just one game? Whoever wins it, wins.',
  ],
  appChecks: 'The app shows every point a piece can go to and takes eaten goats off. Once all the goats are in, it refuses a move that brings back a position you have already seen. If the room has a turn timer and it runs out, it makes a random move for you.',
  tips: ['Goats: start along the edges, where a tiger can’t jump over you.', 'Tigers: stay near the middle. The corners are traps.'],
  variations: ['One game only: choose it on the setup screen.'],
  zones: deckZone,
};

const reversi: HowToPlay = {
  summary: 'Two players, black and white. Catch a line of the other player’s discs and they all turn to your colour.',
  goal: 'Have the most discs when nobody can play any more.',
  onScreen: ['The number beside each name is how many discs they have.', 'On your turn, a ring marks every square you can play.', 'The latest disc has a red ring and dot. The discs it caught have a small red dot.'],
  onYourTurn: [
    'Tap a marked square. Your new disc must catch at least one of theirs in a straight line between itself and another of your discs.',
    'The line can go across, up and down, or diagonally. Every disc you catch turns over, in every direction at once.',
    'If you can’t catch anything, you pass. If you can, you have to play.',
  ],
  winning: ['The game stops when the board is full, or when neither of you can play.', 'Most discs wins. The same number is a draw.'],
  appChecks: 'The app marks where you can play, turns the discs over, passes for you when you can’t play, and counts. If the room has a turn timer and it runs out, it plays one of your squares at random.',
  tips: ['Nobody can ever turn over a disc in a corner, so be careful with the squares next to one: they often give it away.', 'Having the most discs early means little. The last ten moves can turn it all round.'],
  variations: ['The old London way (chosen at setup), as in the 1880s: the board starts empty, you take turns filling the four middle squares, and each player has 32 discs. Out of discs? You pass.'],
  zones: deckZone,
};

const four: HowToPlay = {
  summary: 'Two players take turns dropping discs into a board of 7 columns. Get four of yours in a line.',
  goal: 'Line up four of your discs: across, up and down, or diagonally.',
  onScreen: ['The board is 7 across and 6 high. Your colour is shown beside your name.', 'The number beside each name is the rounds they have won.', 'The latest disc has a ring round it.'],
  onYourTurn: ['Tap a column. Your disc falls to the lowest free space in it.', 'A full column takes no more discs.'],
  winning: ['Four in a line wins the round. A full board with no line is a draw, and nobody scores.', 'Whoever did not start the last round starts the next. First to the chosen number of rounds wins.'],
  appChecks: 'The app drops the discs, finds the line, and keeps score. If the room has a turn timer and it runs out, the turn passes.',
  tips: ['The middle column is part of the most lines.', 'Before you drop, look at the space just above: that is what you give the other player.'],
  variations: [],
  zones: deckZone,
};

const mansion: HowToPlay = {
  summary: 'A race of 67 squares for 2 to 6 players with one die, from a board of the 1840s. Virtues carry you on, vices send you back.',
  goal: 'Be the first to land on the Mansion of Happiness, square 67.',
  onScreen: ['The whole board. Everyone has a counter in their own colour, and starts outside, before square 1.', 'The number beside each name is the square they are on.', 'The squares with a small “i” do something: tap one to see it up close and read what it does.'],
  onYourTurn: [
    'Throw the die. Your counter moves that many squares.',
    'A virtue carries you 6 further: 2, 4, 13, 15, 18, 23, 31, 33, 38, 42, 45, 52 and 54.',
    'A vice sends you back where you were: 7, 20, 25 and 61.',
    'Other pictures send you on or back: 6 to 10, 9 to 12, 14 to 6, 17 to 11, 26 to 18, 28 to 22, 43 to 36, 47 to 40 and 63 to 55.',
    'Cheat (34) locks you in the House of Correction for 1 turn, Robber (57) in Prison for 2. Then you start the game again.',
  ],
  winning: ['Land on 67 exactly. Throw too much and you go back to the Seat of Expectation, 60. Throw too much a second time and you start again.', 'First on 67 wins.'],
  appChecks: 'The app throws the die, moves the counters and keeps the prisoners. If the room has a turn timer and it runs out, it throws for you.',
  tips: [
    'Land on another player’s square and you take it: they go back to where you came from.',
    'Poverty, the Whipping Post, the Stocks and the other punishments do nothing if the die takes you there. Only the guilty are punished.',
    'While someone is locked in 30 or 50, a throw that lands there sends you back. If you are sent there for the same crime you take their cell, and they start again.',
  ],
  variations: [],
  zones: { deck: { name: 'Die', purpose: 'The app shuffles these cards to throw the die. Nothing to do here.' } },
};

const latrunculi: HowToPlay = {
  summary: 'A Roman war game for two. Place 20 soldiers each, then trap the enemy’s soldiers between yours.',
  goal: 'Leave the other player with one soldier.',
  onScreen: ['Light and red are the two armies. Your colour is beside your name.', 'The number beside each name is their soldiers. Under it: how many they have taken.', 'A soldier behind bars is a prisoner. His ring still shows whose he is.'],
  onYourTurn: [
    'First, take turns putting a soldier on any empty square, until all 40 are down. Nobody is trapped yet. In a hurry? Tap Place the rest for me.',
    'Then march: tap a soldier, and tap a marked square. He goes one square forward, back or sideways, or jumps over one friend if the square behind is empty.',
    'Trap an enemy between two of your soldiers, in a row or a column. In a corner, hold the two squares next to him. He is now your prisoner: he can’t move or help.',
    'On your next turn, your prisoner is taken away, and then you move. If you hold several, you pick one each turn.',
    'To save a friend, trap one of his two guards before he is taken away. He is free at once, and the guard is your prisoner.',
  ],
  winning: ['Leave the enemy with one soldier and you win.', 'If a player can’t move at all, the game stops and whoever took more soldiers wins. The same goes after 100 moves in a row with no capture. Taken the same number? You share the win.'],
  example: ['Your soldiers stand on both sides of a red one: he is trapped.', 'Red traps one of those two soldiers. The first red soldier is free again, and now yours is a prisoner.'],
  appChecks: 'The app marks where a soldier can go, spots every trap and takes prisoners away. If the room has a turn timer and it runs out, it plays a random move for you.',
  tips: ['You can step between two enemies safely. Only the player who moves can trap.', 'If a guard walks away, his prisoner is free.', 'The same soldier can’t go there and back a third time running.', 'Nobody wrote down the full Roman rules. These follow the historian Ulrich Schädler’s reconstruction.'],
  variations: ['Simple: a trapped soldier leaves the board at once, even several in one move. Nobody is taken prisoner, freed or jumps.'],
  zones: deckZone,
};

const kriegsspiel: HowToPlay = {
  summary: 'The Prussian officers’ war game of the 1820s, for two. You each command an army and only know what your own troops can see. The app is the umpire.',
  goal: 'Carry out your secret mission by the end of turn 12. You can both manage it, or neither of you.',
  onScreen: [
    'The map, with your own army on it. Blue starts along the bottom edge, Red along the top.',
    'Enemy blocks are what your troops see right now. A ? means someone is there, but too far off to say who. A faded block is where you last saw them.',
    'Your mission. Tap Show on the map to mark its squares. The other side has one too, and you won’t know which.',
    'The umpire’s report: what happened to your troops last turn.',
  ],
  onYourTurn: [
    'Tap one of your units. The marked squares are where it can be this turn. You can tap further away too: it keeps marching until it gets there.',
    'Give up to three orders, then tap Send orders. The others carry on with their last order. Both sides move at the same time.',
    'Infantry goes 1 square and has strength 3. Cavalry goes 2, strength 2. Guns go 1, strength 2, and never into a wood. On a road each goes one more. No corners: only up, down and sideways.',
    'Cross the river on a bridge, or stop in the ford. A wood also ends the move. Two units fit in a square, and your General besides.',
    'Fire is automatic, at the nearest enemy in sight. Guns that stay put hit on 3 or more next door, 4 at two squares, 5 at three. Infantry hits on 5 or more next door. Woods, villages and hills take 1 off the die. A hit costs 1 strength.',
    'Go into an enemy’s square to charge. Each side rolls a die: 1 more if you were first in that wood, village or hill, 1 more for cavalry in the open, 1 more with two units. The lower total loses 2 strength and falls back. A tie costs both 1 and they fight on.',
    'Keep the General near. Units more than 4 squares from him get orders a turn late, and so does everyone when an enemy reaches him. He moves like cavalry, and never fights.',
  ],
  winning: ['After turn 12 the app shows both missions. Whoever managed theirs wins.', 'To hold a square you need a unit on it that can fight, and no enemy there.', 'If one side has no troops left, the other side wins at once.', 'Then you can watch the whole battle again, turn by turn, with both sides shown.'],
  appChecks: 'The app is the umpire. It moves both armies, rolls the dice and tells each side only what its troops can see: 2 squares away, 3 from a hill, 1 into a wood or a village. If the room has a turn timer and it runs out, your orders go as they stand.',
  tips: ['Put guns on a hill and leave them there: they see further and fire every turn.', 'Cavalry finds the enemy; infantry holds the ground.', 'Fall back into a village or a wood when you are weak.'],
  variations: [],
  zones: { deck: { name: 'Dice', purpose: 'Used by the app to throw the dice. Nothing to do here.' } },
};

const seaBattle: HowToPlay = {
  summary: 'Two players hide five ships each, then fire at squares they can’t see. A hit earns another shot.',
  goal: 'Sink all five of the other player’s ships first.',
  onScreen: ['Their sea is the big board: tap it to fire. Your own sea is below, with your ships.', 'Fire is a hit; a dot is a miss. A sunk ship is shown whole, and the sea round it is cleared.', 'The list of ships crosses out the ones that are sunk.'],
  onYourTurn: [
    'First, place your ships: tap one, then tap the sea. Turn swings it round, and Shuffle places all five for you. Ships can’t touch, not even at a corner. Tap Ready when done.',
    'Then take turns: tap a square on their sea, and tap Fire. Hit a ship and you fire again; miss and it is their turn.',
    'In Salvo, you fire one shot for each ship you still have afloat, all at once, and then it is always their turn.',
  ],
  winning: ['A ship sinks when every square of it is hit. The squares round it are cleared for you, since no ship can be there.', 'The first to sink all five wins. Then both seas are shown.'],
  appChecks: 'The app keeps your ships off the other phone, answers every shot, and says when a ship sinks.',
  tips: ['After a hit, try the squares next to it.', 'The smallest ship is 2 long, so you never need to try two squares side by side when searching.'],
  variations: [],
  zones: deckZone,
};

const whoIsIt: HowToPlay = {
  summary: 'You each have a secret face out of the same 24. Ask yes or no questions until you know who the other player has.',
  goal: 'Name the other player’s face before they name yours.',
  onScreen: ['Your secret face is at the top. Only you can see it.', 'The 24 faces are your board. Faces turned down are ones you have ruled out.', 'You can see how many faces the other player has left, but not which.'],
  onYourTurn: [
    'Ask one question: tap one from the list, type your own, or ask out loud. The other player taps Yes or No.',
    'Then tap the faces it rules out to turn them down. Tap again to turn one back up.',
    'Sure? Tap “Name them”, then the face. That uses your turn.',
  ],
  winning: ['Name the right face and you win the round.', 'Name the wrong face and the other player wins it.'],
  appChecks: 'The app picks the faces and keeps them secret. The other player answers every question, so answer truthfully: the app does not check.',
  tips: ['Ask what about half of your remaining faces share.', 'If the other player is down to one or two faces, a guess may be worth the risk.'],
  variations: [],
  zones: deckZone,
};

const sameSame: HowToPlay = {
  summary: 'A race for sharp eyes. Your card and the centre card always share exactly one picture. Find it first. 2 to 8 players, all at once.',
  goal: 'Have the most cards when the centre cards run out.',
  onScreen: ['The centre card is the same for everyone. Under it (or beside it) is your own card.', 'At the top: how many cards are left, and how many each player has.'],
  onYourTurn: [
    'There are no turns. Look for the one picture that is on both cards. It can be a different size and turned another way.',
    'Tap it, on either card. If you are first, the centre card becomes your new card and counts as one more.',
    'A new centre card comes up at once, and everyone looks again.',
    'A wrong tap makes you wait 2 seconds.',
  ],
  winning: ['When the last centre card is gone, the player with the most cards wins. Equal cards share the win.'],
  appChecks: 'The app decides who was first and checks every tap. If nobody finds the picture in 30 seconds, the centre card goes out and a new one comes up.',
  tips: ['Look at the big pictures first, then the small ones.', 'Go through your own card one picture at a time and look for each in the centre.'],
  variations: ['Short: play for 20 cards. A few minutes.', 'Full: play for the whole pack of 57 cards.'],
  zones: deckZone,
};

const landGrab: HowToPlay = {
  summary: 'Collect streets, charge rent, and take what you need from the others. Three full sets win. 2 to 5 players.',
  goal: 'Have three full sets of streets, each a different colour, on your turn.',
  onScreen: [
    'At the top are the other players. The dots are their full sets. Under them is one player’s table: money on the left, streets beside it.',
    'Tap a name or swipe to see another player’s table. Tap a table to see its cards bigger.',
    'In the middle are the draw pile and the last card played. Below is your own table, then your hand. Only you see your hand.',
    'The number in a card’s top corner is what it is worth when you pay.',
  ],
  onYourTurn: [
    'You draw 2 cards (5 if your hand is empty). Then play up to 3. Tap a card to see what you can do with it, or drag it to your bank or your streets.',
    'Streets go in front of you. Wild streets count as one of their colours, and on your turn you can move them for free: drag one to another set, or tap it.',
    'Money and action cards can go in your bank. An action card in the bank is only money from then on.',
    'Or play an action card for what it says: charge rent, take a street, and so on.',
    'Tap End turn when you are done. You can keep 7 cards; discard the rest.',
  ],
  winning: ['The first player to have three full sets of different colours on their turn wins.', 'Each street shows how many its set needs.'],
  appChecks: 'The app deals, counts the rent, moves the cards, and asks you whenever a card is aimed at you.',
  glossary: [
    ['Paying', 'You pay from your table, never your hand. You choose the cards. There is no change. With nothing on the table, you pay nothing.'],
    ['No Way!', 'Cancels an action aimed at you. They can answer it with a No Way! of their own.'],
    ['Floor and Tower', 'Buildings for a full set. They raise its rent, and go if the set is taken.'],
  ],
  tips: ['Keep some money in the bank, or you will pay with your streets.', 'Save a No Way! for when you have two full sets.'],
  variations: [],
  zones: deckZone,
};

const landGrabCutThroat: HowToPlay = {
  ...landGrab,
  summary: 'Land Grab with meaner cards. Whole banks and colours change hands, and if you can’t pay, you owe. 2 to 5 players.',
  goal: 'Be the first with three full sets of streets, each a different colour. It counts on anyone’s turn.',
  winning: ['The first player with three full sets of different colours wins at once, even on someone else’s turn.', 'Each street shows how many its set needs.'],
  glossary: [
    ['Paying', 'You pay from your table, never your hand. You choose the cards. There is no change.'],
    ['IOU', 'If you can’t pay in full, you give what you can and one IOU. At the start of your next turn, each IOU costs you a card from your hand and one of your 3 plays. Whoever gets the card uses it at once. You have three IOUs.'],
    ['No Way!', 'Cancels an action aimed at you. On your own turn it uses one of your 3 plays.'],
    ['Kiosk', 'A building for any of your colours, full set or not. Rent goes up by 5.'],
  ],
  tips: ['A big bank is a target. Spread your cards.', 'Pay an IOU with a card that is no use to the other player.'],
};

const spades: HowToPlay = {
  summary: 'Four players in two teams, partners sitting opposite. Bid your tricks together, then make them. Spades are always trump.',
  goal: 'Your team reaches the target (500 by default) first by making its bids.',
  onScreen: [
    'The strip shows the round, the team bids so far and the target.',
    'Each player shows their bid and tricks won (“bid 3 · won 1”), and your partner is marked Partner.',
    'Scores (top) shows every round and both teams’ totals.',
  ],
  onYourTurn: [
    'Bid: tap how many tricks you think you’ll win, 0 to 13. Your bid and your partner’s add up to the team’s bid. 0 is “nil”: you promise to win no tricks at all.',
    'The player after the dealer leads. Drag one card onto the Middle on your turn.',
    'Follow the suit led if you can. If you can’t, a spade (trump) beats every other suit, or throw anything.',
    'Highest spade wins the trick; with no spade, the highest card of the suit led. The winner leads next.',
    'You can’t lead a spade until someone has played one (unless you hold only spades).',
  ],
  winning: [
    'Team made its bid: 10 × the bid, +1 for each extra trick (a “bag”). Missed it: −10 × the bid.',
    'Nil: +100 if that player wins no tricks, −100 if they win any.',
    'Every 10 bags a team collects costs 100 points, so don’t win too many extra.',
    'After the round a team reaches the target, the higher total wins.',
  ],
  appChecks: 'The app runs everything: deals, the bidding order, follow suit, the spades rule, who wins each trick, team scores, bags and the next round.',
  glossary: [
    ['Trick', 'One card from each player. The best card wins all of them.'],
    ['Nil', 'A bid of 0: win no tricks at all for +100.'],
    ['Bag', 'A trick your team won over its bid. 10 bags = −100.'],
  ],
  tips: ['Count aces, kings and long spades before you bid.', 'Bid nil with a hand of low cards; your partner will try to cover you.'],
  variations: ['Game to: 300 (shorter) or 500.'],
  zones: {
    draw: { name: 'Deck', purpose: 'Empty after the deal.', hideWhenEmpty: true },
    hand: { name: 'hand', purpose: 'Your cards. Only you can see them.' },
    trick: { name: 'Middle', purpose: 'The trick being played. Drag one card here on your turn.', putVerb: 'Play' },
    won: { name: 'tricks won', purpose: 'Cards from the tricks you won, face down.' },
  },
};

const goBoom: HowToPlay = {
  summary: 'Match the card that started the hand, by suit or by number. The first player with no cards left wins.',
  goal: 'Get rid of all your cards.',
  onScreen: [
    'Your cards are at the bottom. The ones you can play now are lit.',
    'In the middle: the card to match, what everyone has played to this hand, and the draw pile.',
    '“Highest” marks the best card of the starting suit so far.',
  ],
  onYourTurn: [
    'Starting a hand? Play any card. Everyone else plays one card in turn.',
    'Your card must have the same suit or the same number as the starting card. Later cards don’t change what to match.',
    'Nothing fits? Tap the draw pile. You draw until a card fits, then you play it. You can’t draw if you can play.',
    'If the draw pile is empty and nothing fits, your turn is skipped.',
  ],
  winning: [
    'The highest card of the starting suit wins the hand and starts the next one. Ace is high. A card that matches only by number never wins it.',
    'The game ends the moment someone plays their last card, even in the middle of a hand. That player wins.',
    'Winning hands scores nothing: it only lets you choose the next starting card.',
  ],
  appChecks: 'The app deals (10 cards each for two players, 7 for three or more), lights up what fits, draws, skips and decides who wins each hand.',
  tips: ['Start with a suit you hold many of: the others may have to draw.', 'Keep a high card to win a hand and choose the next start.'],
  variations: [],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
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
  goal: 'Move all 52 cards onto the 4 Foundations (top right), one suit each, from A up to K.',
  onScreen: [
    'Stock (top left): face-down cards. Waste (next to it): the cards you turned; only the top one can be played.',
    'Foundations (top right, marked A): each one takes a single suit, Ace first.',
    'Columns 1–7: face-up cards sit on top of hidden ones. A hidden card turns up by itself once it is uncovered.',
    'Bottom bar: New game, Restart this deal, Level, Hint, Undo 5 moves, Undo 1 move.',
  ],
  onYourTurn: [
    'Tap a face-up card: it jumps to the best place it can go. If it shakes, it has nowhere to go.',
    'Or drag it (and every card on it) onto a column or a foundation.',
    'Columns build down in alternating colours: a red 6 on a black 7. Only a King (or a run starting with one) goes in an empty column.',
    'Stuck? Tap the Stock to turn cards over. When it is empty, tap it again to turn the Waste back over.',
    'Hint lights up a good move. When every card is face up, Auto-finish plays the rest for you.',
  ],
  winning: ['You win when all four Foundations reach King.', 'If no move is left, the app says so: Undo, or start a new game.'],
  appChecks: 'The app checks every move and only allows legal ones. Your game is saved on this phone, so you can leave and continue later.',
  variations: ['Easy: one card at a time, and every deal can be won.', 'Medium: one card at a time, random deals.', 'Hard: three cards at a time, random deals.'],
  zones: {
    stock: { name: 'Stock', purpose: 'Face down. Tap to turn cards over onto the Waste.', onlyTo: ['waste'] },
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
  goal: 'Be first to the target score (7 unless the host picks another) by playing the answer the judge likes best.',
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

const wouldYouRather: HowToPlay = {
  summary: 'Take turns asking a “Would you rather…?”. Everyone secretly picks one of the two, then all picks show.',
  goal: 'No winner: find out who thinks like you, and argue about it.',
  onScreen: ['Whose turn it is, and the two choices once they are asked.', 'Who has picked so far, then everyone’s pick.'],
  onYourTurn: [
    'You get 5 secret options. Tap one, then Ask.',
    'Everyone (you too) taps one of the two choices. Nobody sees picks until all are in.',
    'All picks show. Explain yourself!',
    'The next player round the circle asks.',
  ],
  winning: ['No points. The host ends the game from the host menu.'],
  variations: [],
  appChecks: 'The app deals the options, keeps picks hidden until everyone has picked, and moves the turn round the circle.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    questions: { name: 'Questions', purpose: 'Questions still to come.' },
    used: { name: 'Used', purpose: 'Shuffled back in when the deck runs low.' },
    prompt: { name: 'This round', purpose: 'The question everyone answers.' },
    hand: { name: 'Options', purpose: 'Your 5 options on your turn. Only you see them.' },
  },
};

const forehead: HowToPlay = {
  summary: 'Take turns guessing a word. Everyone else sees it on their phone and gives clues. The guesser never sees it.',
  goal: 'Guess the most words.',
  onScreen: ['Guesser: only the clock. Everyone else: the word.', 'Each player’s words guessed, next to their name.'],
  onYourTurn: [
    'When it’s your turn to guess, tap Start. The clock starts.',
    'Everyone else gives clues without saying the word (or parts of it). Shout your guesses.',
    'When you get it, the others tap Got it: a point to you and a new word. Stuck? Anyone can tap Pass.',
    'When time runs out, the next player round the circle guesses.',
  ],
  winning: ['After everyone has had their turns, the most words guessed wins. Ties share the win.'],
  variations: ['Turns each: how many times everyone guesses.', 'Turn length: 30, 60 or 90 seconds.'],
  appChecks: 'The app picks the words (no repeats until the pack runs out), hides each word from the guesser, runs the clock and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    words: { name: 'Words', purpose: 'Words still to come.' },
    current: { name: 'This word', purpose: 'The word up now. The guesser never sees it.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every word has been up.' },
  },
};

const charades: HowToPlay = {
  summary: 'Two teams take turns acting out words, no talking. Only the actor and the other team see the word.',
  goal: 'Your team guesses the most words.',
  onScreen: ['Actor and the other team: the word. The actor’s teammates: only the clock.', 'Each team’s total, and who is on which team.'],
  onYourTurn: [
    'When it’s your turn to act, tap Start. The clock starts.',
    'Act the word out without speaking, pointing at things or mouthing it. Your teammates shout guesses.',
    'When they get it, you (or the other team) tap Got it: a point for your team and a new word. Stuck? Tap Pass.',
    'The other team sees the word too. Talking or mouthing it? They tap Buzz: the word is lost and they score a point.',
    'When time runs out, the other team acts next.',
  ],
  winning: ['After everyone has acted, the team with more words wins. Ties share the win.'],
  variations: ['Turns each: how many times everyone acts.', 'Turn length: 45, 60 or 90 seconds.'],
  appChecks: 'The app splits the teams, picks the words, shows each word only to the actor and the other team, runs the clock and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    words: { name: 'Words', purpose: 'Words still to come.' },
    current: { name: 'This word', purpose: 'The word up now. The actor’s teammates never see it.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every word has been up.' },
  },
};

const secretWord: HowToPlay = {
  summary: 'Two teams take turns describing a word without saying it, or any of the forbidden words on the card.',
  goal: 'Your team guesses the most words.',
  onScreen: ['Describer and the other team: the word and its forbidden words. The describer’s teammates: only the clock.', 'Each team’s total, and who is on which team.'],
  onYourTurn: [
    'When it’s your turn to describe, tap Start. The clock starts.',
    'Describe the word out loud without saying it, part of it, or any forbidden word. No gestures. Your teammates shout guesses.',
    'When they get it, you (or the other team) tap Got it: a point for your team and a new word. Stuck? Tap Pass.',
    'The other team sees the card too. Say a forbidden word? They tap Buzz: the word is lost and they score a point.',
    'When time runs out, the other team describes next.',
  ],
  winning: ['After everyone has described, the team with more points wins. Ties share the win.'],
  variations: ['Turns each: how many times everyone describes.', 'Turn length: 45, 60 or 90 seconds.'],
  appChecks: 'The app splits the teams, picks the words, shows each card only to the describer and the other team, runs the clock and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    words: { name: 'Words', purpose: 'Cards still to come.' },
    current: { name: 'This word', purpose: 'The card up now. The describer’s teammates never see it.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every card has been up.' },
  },
};

const twoTruths: HowToPlay = {
  summary: 'Everyone secretly writes two true things about themselves and one lie. Then spot each other’s lies.',
  goal: 'Score the most: spot lies, and fool everyone with yours.',
  onScreen: ['While writing: three boxes and a Lie button for each.', 'Then one player at a time: their three statements, and who has voted.', 'After each vote: the lie, and who guessed what.'],
  onYourTurn: [
    'Write three short statements about yourself: two true, one made up. Tap Lie next to the made-up one. Tap Done.',
    'One by one, each player’s statements go up. Everyone else taps the one they think is the lie. Nobody sees the votes yet.',
    'Once everyone has voted (or time runs out), the lie shows. A point for each right vote, and a point to the writer for everyone they fooled.',
    'The writer tells the story behind it, then taps Next.',
  ],
  winning: ['After everyone’s statements, the most points wins. Ties share the win.'],
  variations: ['Writing time: 2, 3 or 5 minutes.'],
  appChecks: 'The app keeps everyone’s statements and lies secret, collects the votes, and keeps score.',
  zones: { box: { name: 'Box', purpose: 'Unused: this game has no cards.' } },
};

const fishbowl: HowToPlay = {
  summary: 'Two teams, one bowl of words, three rounds: describe them, then one word only, then act them out.',
  goal: 'Your team guesses the most words across all three rounds.',
  onScreen: ['The player up and the other team: the word. Their teammates: only the clock.', 'Which round it is, words left in the bowl, and each team’s total.'],
  onYourTurn: [
    'When it’s your turn, tap Start. The clock starts. Get your team to guess as many words from the bowl as you can.',
    'Round 1: describe the word without saying it. Round 2: just one word. Round 3: act it out, no talking.',
    'You (or the other team) tap Got it for a point. Pass puts the word back in the bowl. Broke the rules? The other team taps Buzz and scores.',
    'When the bowl is empty, every word goes back in for the next round. Same words, harder clues. You will remember them!',
  ],
  winning: ['After round 3 empties the bowl, the team with more points wins. Ties share the win.'],
  variations: ['Words each: how many words go in the bowl per player (the app picks them).', 'Turn length: 45, 60 or 90 seconds.'],
  appChecks: 'The app splits the teams, fills the bowl, shows each word only to the player up and the other team, runs the clock and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    words: { name: 'Pack', purpose: 'Words not in this game.' },
    bowl: { name: 'Bowl', purpose: 'This game’s words still to guess this round.' },
    current: { name: 'This word', purpose: 'The word up now. The player’s teammates never see it.' },
    passed: { name: 'Passed', purpose: 'Back into the bowl once it empties.' },
    used: { name: 'Guessed', purpose: 'Back into the bowl for the next round.' },
  },
};

const trivia: HowToPlay = {
  summary: 'Quiz night on your phones. A question goes up, everyone taps an answer before the clock runs out.',
  goal: 'Get the most answers right.',
  onScreen: ['The question and four answers.', 'Who has answered (never what), and the clock.', 'After each question: the right answer and who got it.'],
  onYourTurn: [
    'Read the question and tap the answer you think is right. Nobody sees it yet, and you can change it until everyone is in.',
    'Once everyone has answered (or time runs out), the right answer shows. A point for each right answer.',
    'The host taps Next question.',
  ],
  winning: ['After the last question, the most points wins. Ties share the win.'],
  variations: ['Questions: how many in the game.', 'Answer time: 10, 20 or 30 seconds.'],
  appChecks: 'The app picks the questions, keeps everyone’s answer secret until all are in, and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    questions: { name: 'Questions', purpose: 'Questions still to come.' },
    used: { name: 'Used', purpose: 'Questions already asked.' },
    prompt: { name: 'This question', purpose: 'The question everyone answers.' },
  },
};

const drawGuess: HowToPlay = {
  summary: 'Take turns drawing a secret word on your phone. It appears live on everyone else’s, and they type guesses.',
  goal: 'Score the most: guess drawings first, and draw so others guess yours.',
  onScreen: ['Drawer: the word, the canvas, and everyone’s guesses as they come in.', 'Everyone else: the drawing, live, and a box to type guesses.'],
  onYourTurn: [
    'When it’s your turn to draw, tap Start. The clock starts. Draw your word: no letters or numbers!',
    'Everyone else types guesses. They show up for everyone.',
    'When someone gets it, tap their guess: a point for them and a point for you. Too hard? Tap New word.',
    'If time runs out, nobody scores and the word shows. The next player draws.',
  ],
  winning: ['After everyone has drawn, the most points wins. Ties share the win.'],
  variations: ['Turns each: how many times everyone draws.', 'Turn length: 60, 80 or 120 seconds.'],
  appChecks: 'The app picks the words, shows each only to its drawer, sends the drawing to every phone, runs the clock and keeps score.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    words: { name: 'Words', purpose: 'Words still to come.' },
    current: { name: 'This word', purpose: 'The word being drawn. Only the drawer sees it.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every word has been up.' },
  },
};

const nameplace: HowToPlay = {
  summary: 'A letter goes up. Everyone types a Name, Place, Animal and Thing starting with it before time runs out.',
  goal: 'Score the most points: original answers score more.',
  onScreen: ['The letter and the categories, with a box for each answer.', 'After the round: everyone’s answers and points.'],
  onYourTurn: [
    'Type one answer per category, starting with the letter. Your answers save as you type, and nobody sees them yet.',
    'Tap Done when you’re finished. The round ends when everyone is done, or when time runs out.',
    'All answers show. 10 points for an answer nobody else wrote, 5 if someone wrote the same, 0 for a blank or the wrong letter.',
    'Think an answer doesn’t count? Tap it to flag it. If most of the others flag it, it scores 0. The host taps Next round.',
  ],
  winning: ['After the last round, the most points wins. Ties share the win.'],
  variations: ['Classic: Name, Place, Animal, Thing.', 'Categories: 6 different categories every round.', 'Choose the number of rounds and the writing time.'],
  appChecks: 'The app picks the letters (no repeats until they run out), keeps answers hidden until the round ends, checks the letter, spots matching answers and adds up the points.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    letters: { name: 'Letters', purpose: 'Letters still to come.' },
    usedLetters: { name: 'Used letters', purpose: 'Shuffled back in once every letter has been up.' },
    letter: { name: 'Letter', purpose: 'This round’s letter.' },
    cats: { name: 'Categories', purpose: 'Categories still to come.' },
    usedCats: { name: 'Used categories', purpose: 'Shuffled back in when they run low.' },
    round: { name: 'This round', purpose: 'The categories to answer this round.' },
  },
};

const hotSeat: HowToPlay = {
  summary: 'Take turns in the hot seat. You pick an answer in secret; everyone else guesses what you picked.',
  goal: 'Know your friends best: guess the most picks right.',
  onScreen: ['The question and its two choices.', 'Who is in the hot seat, and who has answered (never what).', 'After the reveal: the pick, and who guessed right.'],
  onYourTurn: [
    'In the hot seat: tap your honest answer. Nobody sees it yet.',
    'Everyone else: tap what you think the hot seat picked.',
    'Once everyone is in (or time runs out), the pick shows. Each right guess scores a point.',
    'The hot seat explains their pick, then taps Next. The next player round the circle takes the seat.',
  ],
  winning: ['After everyone has had their turns, the most right guesses wins. Ties share the win.'],
  variations: ['Turns each: how many times everyone takes the hot seat.'],
  appChecks: 'The app picks the questions, keeps every answer secret until all are in, and counts the right guesses.',
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    questions: { name: 'Questions', purpose: 'Questions still to come.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every question has been asked.' },
    prompt: { name: 'This question', purpose: 'The question everyone answers.' },
  },
};

const mostLikelyTo: HowToPlay = {
  summary: 'A “Who is most likely to…” goes up. Everyone secretly votes for another player, then all votes show.',
  goal: 'Get the most votes in the most rounds.',
  onScreen: ['The prompt, and how many have voted.', 'After the vote: who voted for whom, and who won the round.', 'Everyone’s rounds won, next to their name.'],
  onYourTurn: [
    'Read the prompt, then tap the player who fits it best. Not yourself. You get one vote.',
    'Nobody sees the votes until everyone has voted (or time runs out).',
    'The most votes wins the round (a tie: they all win it). The host taps Next prompt.',
  ],
  winning: ['After the last round, the player who won the most rounds wins. Ties share the win.'],
  appChecks: 'The app picks the prompts (no repeats until the pack runs out), keeps votes secret, counts them and keeps score.',
  variations: ['Rounds: choose how many prompts to play.'],
  zones: {
    box: { name: 'Box', purpose: 'Unused.' },
    questions: { name: 'Prompts', purpose: 'Prompts still to come.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every prompt has been played.' },
    prompt: { name: 'This round', purpose: 'The prompt everyone votes on.' },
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

const imposter: HowToPlay = {
  summary: 'Most players share a secret word. A few don’t. Give clues, argue, and vote out the fakers.',
  goal: 'Civilians: vote out every Imposter and Mr. White. They: stay in until only one civilian is left.',
  onScreen: ['A card over your role and word. It covers them again when you let go.', 'A clock for the clues and the argument.'],
  onYourTurn: [
    'Swipe your card up to look. Civilians see the secret word. An Imposter is told so and sees only a hint. Mr. White gets no word and no hint.',
    'One at a time, starting with the player named, say a word or short phrase about the secret word. Don’t say the word itself. Got no word? Bluff.',
    'Argue about who sounded off. The group agrees on one person and the host enters that name.',
    'The player voted out shows their role. A caught Mr. White gets one guess at the civilians’ word.',
    'Nobody has won yet? Those still in give new clues about the same word.',
  ],
  winning: ['Civilians win when no Imposter or Mr. White is left: 5 points each.', 'Mr. White wins at once by guessing the word: 10 points.', 'Imposters and Mr. White still in when one civilian is left: 10 points each.', 'Most points after the last round wins.'],
  appChecks: 'The app picks the words and roles, keeps them secret, runs the clock, counts the points and says who won.',
  variations: ['Classic: Imposters among the civilians. You can switch their hint off.', 'Mr. White: one player has nothing to go on. Add Imposters too if the group is big enough.', 'Choose the rounds, the clock and the word pack. Too many hidden players for the group? The app lowers them.'],
  zones: { box: { name: 'Box', purpose: 'Shuffled to deal roles.' }, words: { name: 'Words', purpose: 'Words to come.' }, used: { name: 'Used', purpose: 'Words played.' } },
};

const theLobbyist: HowToPlay = {
  summary: 'Everyone secretly answers a yes/no question. One random player, the Lobbyist, must argue for the side they did not pick. Find them.',
  goal: 'Spot the Lobbyist. If it’s you, don’t get caught.',
  onScreen: ['The question, and who has answered (never what).', 'The side you argue for, only on your phone. Keep it hidden.', 'A clock for the debate.'],
  onYourTurn: [
    'Answer the question Yes or No. Nobody sees your answer.',
    'Your phone tells you which side to argue for. Most players argue for their own answer. The Lobbyist argues for the other one.',
    'Debate out loud until the clock runs out, or the host ends it. Listen for someone who doesn’t mean it.',
    'Everyone, the Lobbyist too, secretly votes for who they think it is. Not yourself.',
    'The Lobbyist, all answers and all votes are shown. The host taps Next question.',
  ],
  winning: [
    'You voted for the Lobbyist: 1 point.',
    'The Lobbyist wasn’t caught: 2 points for them. Caught means more votes than anyone else; a tie means they got away.',
    'Most points after the last round wins. Ties share the win.',
  ],
  appChecks: 'The app picks the questions and the Lobbyist, keeps answers and votes secret, runs the clock and keeps score. If everyone gives the same answer, it asks a new question and the round doesn’t count.',
  variations: ['Choose how many rounds, and how long each debate lasts.'],
  zones: {
    box: { name: 'Box', purpose: 'Shuffled to pick the Lobbyist.' },
    questions: { name: 'Questions', purpose: 'Questions still to come.' },
    used: { name: 'Used', purpose: 'Shuffled back in once every question has been asked.' },
    prompt: { name: 'This question', purpose: 'The question everyone answers.' },
  },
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
  variations: ['The host can play too (they get a ticket), or just run the game.', 'Bingo (75-ball): 5×5 cards with a free centre. Prizes: 1st and 2nd Bingo (any full row, column or diagonal), then a full house.'],
  zones: { bag: { name: 'Bag', purpose: 'Numbers not yet drawn.' }, called: { name: 'Called', purpose: 'Numbers drawn.' }, spare: { name: 'Spare', purpose: 'Unused.' } },
};

const cabo: HowToPlay = {
  summary: 'A memory card game. Everyone has face-down cards and has only seen some of them. Swap high cards for low ones, spy and swap, and call Cabo when you think your hand is the lowest.',
  goal: 'Have the fewest points in your hand at the end of each round. The game ends when someone passes 100 points: the lowest total wins.',
  onScreen: [
    'Your cards are at the bottom, face down. Other players are around the table.',
    'In the middle: the draw pile and the discard pile (top card face up).',
    'Card points: A = 1, 2 to 10 as shown, J = 11, Q = 12, red K = 0, black K = 13. Each card shows its points.',
  ],
  onYourTurn: [
    'Start of each round: tap two of your cards (three with 6 cards) to look at them. Remember them, then tap Ready. You can’t look again.',
    'Take the top discard: put it in place of one of your cards, or in place of two or more matching cards (same points). The cards you gave up go on the discard pile.',
    'Or draw from the draw pile and look at it. Keep it (in place of one card, or matching cards), or discard it.',
    'Discarding a 7 or 8 lets you peek at one of your cards. A 9 or 10: spy on another player’s card. A J or Q: swap one of your cards with another player’s, without looking. Only for cards you just drew; you can skip it.',
    'A failed match: the cards are shown to everyone and stay where they are, the drawn card is discarded and your turn ends.',
    'Or call Cabo instead of drawing, when you think you are lowest. Everyone else gets one more turn, then all cards turn up.',
  ],
  winning: [
    'Lowest hand scores 0. Everyone else scores their hand. A tie for lowest: the caller wins it if tied, otherwise all tied players score 0.',
    'Called Cabo and not lowest? Your hand plus 5 penalty points.',
    'Kamikaze: end a round with exactly two queens and both black kings, and you score 0 while everyone else scores 50.',
    'Land on exactly 100 and you drop to 50. Once someone passes 100, the lowest total wins.',
    'The round winner starts the next round.',
  ],
  appChecks: 'The app deals, keeps every card secret, shows you only what you are allowed to see, checks matches and actions, reshuffles the discard pile when the draw pile runs out, and keeps score.',
  tips: ['Watch where swaps go: if you knew a card, you still know it after it moves.', 'A failed match shows your cards to everyone. Be sure before you try.'],
  variations: ['6 cards each: you look at 3. More to remember, great with 2 players.', 'Easy mode: the app keeps showing every card you have seen. Good for learning.'],
  zones: { deck: { name: 'Deck', purpose: 'Shuffled to deal.' } },
};

/** Every game's instructions. Each one is registered by exactly one game (registry.ts); the registry test checks none is orphaned. */
export const HELP = {
  scat,
  bluff,
  cabo,
  kaaliTeeri,
  elevens,
  judgement,
  hearts,
  spades,
  goBoom,
  germanWhist,
  speed,
  golf,
  tenRush,
  four,
  goose,
  baghChal,
  reversi,
  mansion,
  latrunculi,
  seaBattle,
  kriegsspiel,
  whoIsIt,
  sameSame,
  landGrab,
  landGrabCutThroat,
  solitaire,
  lastCard,
  lastCardStack,
  lastCardDraw,
  colourClassic,
  colourStack,
  colourDraw,
  colourSevenZero,
  colourLiar,
  fillBlank,
  truthOrDare,
  neverHaveIEver,
  wouldYouRather,
  forehead,
  nameplace,
  charades,
  secretWord,
  twoTruths,
  fishbowl,
  trivia,
  drawGuess,
  hotSeat,
  mostLikelyTo,
  mafia,
  imposter,
  theLobbyist,
  housie,
} as const;
