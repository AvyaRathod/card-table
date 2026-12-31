import type { GameId } from '@cardtable/templates';

/**
 * The words on each game's public page (/games/ID) that search engines and AI assistants read: other names people search
 * for, what the game is, questions people ask, and where the history comes from. Keyed by every GameId, so a new game
 * needs its page to compile. Rules here must match howToPlay.ts. No brand names of other makers' games (gamePages.test.tsx).
 */
export type GamePage = {
  /** Other names people know the same game by. */
  also: readonly string[];
  /** The first one answers "What is it?" on its own. */
  about: readonly string[];
  faq: readonly (readonly [question: string, answer: string])[];
  sources?: readonly (readonly [title: string, url: string])[];
};

/** The day these words last changed: the pages' date in the sitemap. */
export const UPDATED = '2027-01-01';

export const GAME_PAGES: Record<GameId, GamePage> = {
  scat: {
    also: ['31', 'Thirty-One', 'Blitz', 'Ride the Bus'],
    about: [
      'Scat is a card game for 2 to 9 players in which everyone holds three cards and tries to get as close to 31 as possible in one suit. An ace is worth 11, face cards 10, and the rest their number. When a player knocks, everyone else gets one last turn, and the lowest hand loses a life. The last player with a life left wins.',
      'It is quick to learn because each turn is one decision: take a card you can see, or gamble on the stock. It is a different game from Skat, the German trick-taking game with a similar name.',
    ],
    faq: [
      ['What is a good hand to knock with in Scat?', 'You only have to beat the lowest hand, not the best one. Knocking early with 21 or more often catches somebody.'],
      ['How much is three of a kind worth in Scat?', 'Three of a kind counts as 30½ points, so only a perfect 31 beats it.'],
      ['What happens if two players tie for lowest?', 'Each of them loses a life. If everyone at the table is tied, nobody does.'],
    ],
    sources: [['Pagat: 31, Scat and its other names', 'https://www.pagat.com/draw/scat.html']],
  },
  bluff: {
    also: ['Cheat', 'I Doubt It', 'BS'],
    about: [
      'Bluff is a card game for 3 to 8 players in which you play cards face down, say what they are, and may be lying. Anyone can call your bluff. If you lied, you pick up the whole pile. If you told the truth, the caller does. The aim is to get rid of your cards, and the last player still holding any loses.',
      'The whole 52-card deck is dealt out, so your own hand is evidence: if somebody claims four kings and you are holding one, you know they are lying.',
    ],
    faq: [
      ['Is Bluff the same as Cheat?', 'Yes, they are names for the same family of game. In this version players keep adding to one rank until everyone passes. In some versions of Cheat the rank goes up by one every turn.'],
      ['How many cards can you play at once in Bluff?', 'One to four cards a turn, all claimed as the same rank.'],
      ['How long do you have to call a bluff?', 'After every play the others get 20 seconds to call bluff or pass. If nobody calls, the claim stands.'],
    ],
  },
  cabo: {
    also: ['Cambio'],
    about: [
      'Cabo is a memory card game for 2 to 5 players. Everyone has face-down cards, and you see only half of your own at the start. On your turn you draw, swap high cards for low ones, and use special cards to peek, spy or trade. When you think you have the lowest hand, you call Cabo and everyone else gets one more turn.',
      'It is played with an ordinary deck. Low cards are good, a red king is worth nothing and a black king costs 13. The hard part is remembering where everything went after a few swaps.',
    ],
    faq: [
      ['What do the special cards do in Cabo?', 'A 7 or 8 lets you peek at one of your own cards. A 9 or 10 lets you spy on somebody else’s. A jack or queen lets you swap a card with another player without looking. They work only when you have just drawn them and discard them.'],
      ['What happens if you call Cabo and are not the lowest?', 'You score the points in your hand plus a penalty of 5.'],
      ['When does a game of Cabo end?', 'When somebody passes 100 points. The lowest total wins. Landing on exactly 100 drops you back to 50.'],
    ],
  },
  'kaali-teeri': {
    also: ['Kali Teeri', '3 of Spades', 'Kali Ni Tidi'],
    about: [
      'Kaali Teeri is an Indian trick-taking card game for 4 to 8 players, named after the black three: the 3 of spades, worth 30 points on its own. Players bid for how many of the 250 points they can take. The winner of the bidding picks the trump suit and calls partner cards. Whoever holds a called card is secretly on their side.',
      'The secret partners make the game. Only the partners themselves know who they are until a called card is played, so the rest of the table is guessing who to help. Families know it by many names and spellings, including Kali Teeri, Kali Ni Tidi and 3 of Spades.',
    ],
    faq: [
      ['How are points counted in Kaali Teeri?', 'The 3 of spades is worth 30. Every ace, king, queen, jack and 10 is worth 10, and every 5 is worth 5. That makes 250 with one deck.'],
      ['How many partners do you call?', 'One with 4 players, two with 5 to 7, and three with 8. With 5 or more players the host can change it before the game.'],
      ['Can you play Kaali Teeri with two decks?', 'Yes. With 6 to 8 players the host can choose two decks. There are then 500 points to play for and the bidding opens at 250.'],
    ],
  },
  elevens: {
    also: [],
    about: [
      'Elevens is a card game for 2 to 4 players about making 11. You play a card from your hand, and it takes any face-up cards in the centre that add up to 11 with it, such as 8 and 3 or 2, 4 and 5. Whoever has collected the most cards when the cards run out wins.',
      'It is a fishing game, the same family as Pasur, a favourite in Iran where cards are also captured by making 11. This version keeps the scoring simple: you count cards, not special points.',
    ],
    faq: [
      ['What do jacks, queens and kings do in Elevens?', 'A queen takes a queen and a king takes a king. A jack sweeps every card in the centre.'],
      ['Can one card take more than one card in Elevens?', 'Yes. Your card can take several centre cards at once, as long as all of them together make 11.'],
      ['Is this the solitaire game called Elevens?', 'No. That one is for a single player who removes pairs from a layout. This is a game against other people, each with their own hand.'],
    ],
    sources: [['Pagat: Pasur', 'https://www.pagat.com/fishing/pasur.html']],
  },
  judgement: {
    also: ['Kachuful', 'Oh Hell', 'Forecasting', 'Judgment'],
    about: [
      'Judgement is a trick-taking card game for 3 to 7 players in which you say exactly how many tricks you will win, and score only if you are right. Winning too many is as bad as winning too few. The hands usually get smaller every round, and the trump suit changes each time.',
      'In India it is widely known as Kachuful, and elsewhere as Oh Hell. The dealer bids last and may not make the bids add up to the number of tricks, so somebody at the table always has to miss.',
    ],
    faq: [
      ['Is Judgement the same as Kachuful and Oh Hell?', 'Yes, they are names for the same game with small local differences in the scoring and the number of rounds.'],
      ['What is the order of trumps in Judgement?', 'Spades, diamonds, clubs, hearts, and then it repeats.'],
      ['How is Judgement scored?', 'An exact bid of 2 or more scores 10 times the bid, so a bid of 4 is worth 40. Bids of 0 or 1 score 10. Missing costs you points. The host can choose “10 plus your bid” scoring instead.'],
    ],
    sources: [['Pagat: Oh Hell and its other names', 'https://www.pagat.com/exact/ohhell.html']],
  },
  hearts: {
    also: ['Black Lady'],
    about: [
      'Hearts is a trick-taking card game for four players in which you try not to win certain cards. Every heart you take costs a point, and the queen of spades costs 13. There is no trump and there are no partners. When somebody reaches the limit, the player who has lost the fewest points wins.',
      'Before most rounds everyone passes three cards to another player, which is your chance to get rid of trouble. There is one famous way out of a terrible hand: take every heart and the queen of spades, and the other three pay instead.',
    ],
    faq: [
      ['What does “shoot the moon” mean in Hearts?', 'Taking all 13 hearts and the queen of spades in one round. You lose nothing, and everyone else loses 26 points.'],
      ['When can you lead a heart?', 'Only after somebody has taken one, or when you have nothing but hearts left.'],
      ['Who goes first in Hearts?', 'The player holding the 2 of clubs leads it to the first trick.'],
    ],
  },
  spades: {
    also: [],
    about: [
      'Spades is a trick-taking card game for four players in two teams, with partners sitting opposite each other. Each player bids how many tricks they expect to win, and partners add their bids together. Spades are always trump. The first team to the target score, 500 unless you change it, wins.',
      'The skill is in bidding honestly. Fall short and the team loses 10 points for every trick it bid. Win too many and the extras, called bags, pile up until they cost 100 points.',
    ],
    faq: [
      ['What is a nil bid in Spades?', 'A promise to win no tricks at all. It earns 100 points if you manage it and costs 100 if you take even one.'],
      ['What are bags in Spades?', 'Tricks won beyond your team’s bid. Each is worth 1 point, but every 10 of them cost 100.'],
      ['When can you lead spades?', 'Only after somebody has played one on another suit, or when you have only spades left.'],
    ],
  },
  'go-boom': {
    also: [],
    about: [
      'Go Boom is a simple card game for 2 to 6 players. One player starts with any card, and everyone else must play a card of the same suit or the same number. If you have nothing that fits, you draw until you do. The first player to empty their hand wins, even halfway through a round of play.',
      'It is a good first card game for children, and an easy way into trick-taking: the highest card of the starting suit wins the hand and chooses what comes next.',
    ],
    faq: [
      ['How many cards do you get in Go Boom?', 'Ten each with two players, and seven each with three or more.'],
      ['Is Go Boom the same as Crazy Eights?', 'They are close, but not the same. In Go Boom you match the card that started the hand, not the last card played, and there are no wild cards.'],
      ['Does winning a hand score points?', 'No. It only lets you start the next hand, which helps you play the suit you hold most of.'],
    ],
  },
  'german-whist': {
    also: [],
    about: [
      'German Whist is a trick-taking card game for two players, played in two halves. In the first 13 tricks you compete for the card turned up on the stock, building the strongest hand you can. In the last 13 tricks you play that hand out. Only the second half counts.',
      'It turns whist, a game that normally needs four, into a duel. Half the fun is losing on purpose: when a poor card is turned up, the loser takes an unseen card that may be better.',
    ],
    faq: [
      ['Do you have to follow suit in German Whist?', 'In this version, not in the first half: you may play any card. In the second half you must follow the suit led if you can.'],
      ['How do you win German Whist?', 'Win more of the last 13 tricks than the other player. Seven is enough.'],
      ['Can you play German Whist against the computer?', 'Yes. There are three levels: Easy, Medium and Hard.'],
    ],
  },
  speed: {
    also: [],
    about: [
      'Speed is a two-player card game with no turns. Both players race to put cards onto two piles in the middle, always one higher or one lower than the card showing. Suits do not matter. You hold five cards and refill from your own pile, and the first to play all 20 wins.',
      'A round takes a couple of minutes and it is all about seeing runs: with a 6, 7 and 8 in hand you can drop all three before the other player has looked up.',
    ],
    faq: [
      ['What goes on an ace in Speed?', 'A king or a 2. The ranks go round in a circle.'],
      ['What happens when nobody can play?', 'The app counts 3, 2, 1 and turns up a new card on each middle pile.'],
      ['Who gets the pile when both players go for it?', 'Whoever’s card gets there first. The other card goes back to its owner’s hand.'],
    ],
  },
  golf: {
    also: ['Six-Card Golf'],
    about: [
      'Golf is a card game for 2 to 4 players in which the lowest score wins, as in the sport. Everyone has six face-down cards in two rows of three. On your turn you take a card and swap it for one of yours, hoping to end up with less. When somebody has turned up all six, the others get one last turn.',
      'You do not need to remember anything or bluff anyone, so it is an easy game to chat over. The best trick in it is the pair: two cards of the same rank, one above the other, cancel out.',
    ],
    faq: [
      ['How much is each card worth in Golf?', 'A king is 0, a 2 is minus 2, an ace is 1, cards from 3 to 10 are their number, and jacks and queens are 10.'],
      ['Do two 2s in a column score minus 4?', 'No. In this version any matching column is worth 0, so keep your 2s in different columns.'],
      ['Can you look at your face-down cards?', 'No. Nobody knows a face-down card until it is turned up, not even its owner.'],
    ],
  },
  'ten-rush': {
    also: [],
    about: [
      'Ten Rush is a fast two-player card game with no turns. Each player has half the deck. You look for two face-up cards that match, or that add up to 10, and cover them with your next two cards before the other player does. The first to run out of cards wins.',
      'There are eight open piles and all of them belong to both players, so the pair you need may be lying in front of your opponent. It is quick mental arithmetic with a race on top.',
    ],
    faq: [
      ['Which cards make a pair in Ten Rush?', 'Two cards of the same value, such as king and king, or two that add up to 10, such as 7 and 3. An ace counts as 1. A 10, jack, queen or king only matches its own kind.'],
      ['Do you lose anything for a wrong pair?', 'No. Just tap another.'],
      ['Is Ten Rush good for children learning to add?', 'Yes. The only sums are the pairs that make 10, and there is no penalty for a mistake.'],
    ],
  },
  'land-grab': {
    also: [],
    about: [
      'Land Grab is a property card game for 2 to 5 players. You collect streets, charge rent and use action cards to take what you need from the others. The first player with three full sets of streets, each a different colour, on their own turn wins.',
      'It has the deals and grudges of a long evening of property trading without the long evening. You play up to three cards a turn, so every turn is a choice between building, banking money and robbing the person beside you.',
    ],
    faq: [
      ['How do you win Land Grab?', 'Have three full sets of different colours on your own turn. Each street shows how many cards its set needs.'],
      ['How many cards can you play in a turn?', 'Up to three. You draw two first, or five if your hand is empty, and keep at most seven at the end.'],
      ['What happens if you cannot pay the rent?', 'You pay with what is on your table, streets included, so it is wise to keep some money in the bank.'],
    ],
  },
  'land-grab-cut-throat': {
    also: [],
    about: [
      'Land Grab: Cut Throat is the meaner edition of the property card game Land Grab, for 2 to 5 players. You still need three full sets of streets, but the action cards hit harder: whole banks and whole colours can change hands, and a player who cannot pay owes an IOU.',
      'You can also win at any moment, even on somebody else’s turn. Play the ordinary Land Grab first if the group is new to it, and this one when they have started holding grudges.',
    ],
    faq: [
      ['How is Cut Throat different from Land Grab?', 'The cards are harsher, debts carry on as IOUs, and three full sets win at once instead of only on your own turn.'],
      ['Is a big bank safe in Cut Throat?', 'No, it makes you a target. Spread your cards about.'],
      ['How do you pay off an IOU?', 'With a card from your hand at the start of your next turn, which also uses one of your three plays. Pay with one that is no use to the player you owe.'],
    ],
  },
  'four-in-a-row': {
    also: ['4 in a Row'],
    about: [
      'Four in a Row is a two-player board game. You take turns dropping discs into a board 7 columns wide and 6 high, and each disc falls to the lowest free space. The first to line up four of their own, across, up and down or diagonally, wins the round.',
      'It takes a minute to learn and is deeper than it looks. In 1988 James Dow Allen and Victor Allis separately proved that whoever starts can always win with perfect play, beginning in the middle column.',
    ],
    faq: [
      ['Does the first player always win Four in a Row?', 'Only with perfect play from the middle column, which almost nobody manages. In this version whoever did not start the last round starts the next one.'],
      ['What is the best first move?', 'The middle column. It is part of more possible lines than any other.'],
      ['Can you play Four in a Row against the computer?', 'Yes, on Easy, Medium or Hard. You can also play online or pass one phone between you.'],
    ],
    sources: [['John Tromp: the solved four-in-a-row game', 'https://tromp.github.io/c4/c4.html']],
  },
  goose: {
    also: ['Game of the Goose', 'Royal Game of the Goose', 'Ganzenbord'],
    about: [
      'The Game of the Goose is an old European race game for 2 to 6 players. You throw two dice and hop along a spiral of 63 squares. Landing on a goose carries you on by the same number again, while the well, the prison and Death hold you up or send you back. You must land on 63 exactly to win.',
      'It is one of the oldest printed board games. A copy was registered in London by the printer John Wolfe in 1597, and tradition says Francesco de’ Medici had sent one to Philip II of Spain before that. There are no decisions to make, so young children play it as well as anyone.',
    ],
    faq: [
      ['What happens if you overshoot 63 in Goose?', 'You count up to 63 and step back for the rest. That can drop you onto Death on 58, which returns you to square 1.'],
      ['How do you get out of the well or the prison?', 'You wait until another player lands there and takes your place. If nobody at the table could move, the app lets everyone out.'],
      ['Why is a first throw of 9 special?', 'Nine would carry you from goose to goose all the way to the end. So a 6 and a 3 take you to 26, and a 4 and a 5 to 53.'],
    ],
    sources: [
      ['Wikipedia: Game of the Goose', 'https://en.wikipedia.org/wiki/Game_of_the_Goose'],
      ['Magdalene College Library: the Game of Goose', 'https://www.magd.cam.ac.uk/library-news/game-goose'],
    ],
  },
  'bagh-chal': {
    also: ['Tigers and Goats', 'Baghchal'],
    about: [
      'Bagh Chal is a board game from Nepal for two players with unequal sides. One player has 4 tigers and tries to eat 5 goats by jumping over them. The other has 20 goats and tries to surround the tigers until none can move. It is played on 25 points joined by lines.',
      'The name means roughly “moving tiger”. The two sides feel like different games, so here a match is usually two games and you swap sides in between. In 2009 Lim Yew Jin and Jurg Nievergelt showed by computer that perfect play by both sides ends in a draw.',
    ],
    faq: [
      ['Who wins more often, tigers or goats?', 'With perfect play neither does. Beginners usually find the tigers easier, because one careless goat is enough to be eaten.'],
      ['Can goats move at the start?', 'No. All 20 goats must be on the board before any of them can move.'],
      ['Can you play Bagh Chal against the computer?', 'Yes, at three levels. You can also play online or on one phone.'],
    ],
    sources: [
      ['Wikipedia: Bagh-chal', 'https://en.wikipedia.org/wiki/Bagh-chal'],
      ['Lim and Nievergelt: Tigers and Goats is a draw', 'https://library2.msri.org/books/Book56/files/22jin.pdf'],
      ['Kathmandu Post: Bagh Chal', 'https://kathmandupost.com/art-culture/2021/09/09/bagh-chal-a-native-board-game-on-the-brink-of-extinction'],
    ],
  },
  reversi: {
    also: [],
    about: [
      'Reversi is a two-player board game played with black and white discs on an 8 by 8 board. You place a disc so that it traps a line of the other player’s discs between two of yours, and every trapped disc turns over to your colour. When nobody can move, the player with the most discs wins.',
      'It went on sale in London in 1883. Lewis Waterman and John Mollett both claimed to have invented it, and each called the other a fraud. You can play today’s usual opening here, or the old London way, which starts on an empty board.',
    ],
    faq: [
      ['Why are corners so important in Reversi?', 'A disc in a corner can never be turned over. Be careful with the squares beside one, because playing there often gives the corner away.'],
      ['Do you have to move if you can?', 'Yes. You pass only when you cannot catch anything, and the app does that for you.'],
      ['Is it good to have the most discs early on?', 'Not much. The last ten moves can turn the whole board round.'],
    ],
    sources: [
      ['Wikipedia: Reversi', 'https://en.wikipedia.org/wiki/Reversi'],
    ],
  },
  latrunculi: {
    also: ['Ludus Latrunculorum', 'Game of Brigands'],
    about: [
      'Latrunculi, in full Ludus Latrunculorum, is a war game the Romans played on a squared board. Two players place 20 soldiers each and then march them about, trapping an enemy between two of their own. A trapped soldier becomes a prisoner, and is lost unless a friend frees him in time. Leave the enemy with one soldier and you win.',
      'The writer Varro mentioned the game in the first century BC, but nobody wrote down its full rules. Every version played today is a careful guess. This one follows the reconstruction by the historian Ulrich Schädler, with a simpler version for a first game.',
    ],
    faq: [
      ['Do we know the real rules of Latrunculi?', 'No. Only hints in Roman writing and some boards and pieces survive. Modern rules are reconstructions, and they differ.'],
      ['Can you walk between two enemy soldiers?', 'Yes, that is safe. Only the player who moves can trap somebody.'],
      ['How does a game end if nobody can win?', 'After 100 moves in a row with no capture, whoever has taken more soldiers wins. We added that limit so that games always finish.'],
    ],
    sources: [['Wikipedia: Ludus latrunculorum', 'https://en.wikipedia.org/wiki/Ludus_latrunculorum']],
  },
  'sea-battle': {
    also: [],
    about: [
      'Sea Battle is a two-player guessing game. Each player hides five ships on a grid of 10 by 10 squares, then takes shots at squares on the other player’s sea. The app answers hit or miss. A hit earns another shot, and the first to sink all five ships wins.',
      'It began as a pencil-and-paper game, and phones suit it well: your fleet stays on your own screen and nobody can peek. For something faster, choose Salvo, where you fire one shot for every ship you still have afloat.',
    ],
    faq: [
      ['Which ships do you get in Sea Battle?', 'Five, with lengths of 5, 4, 3, 3 and 2 squares.'],
      ['Can ships touch each other?', 'No, not even at a corner. So when a ship sinks, the squares round it are cleared for you.'],
      ['What is the best way to search?', 'The smallest ship is 2 squares long, so you never need to try two squares side by side. After a hit, try the squares next to it.'],
    ],
  },
  kriegsspiel: {
    also: [],
    about: [
      'Kriegsspiel is the war game that Prussian officers trained with in the 1820s. Two players each command an army they can see and an enemy they mostly cannot. You write orders in secret, both sides move at once, and an umpire tells each side only what its own troops would know. Here the app is the umpire.',
      'Georg von Reisswitz presented his version in 1824, building on his father’s, and the king had sets sent to the army’s regiments. Ours is a short game in that spirit, with our own map: up to 12 turns, a secret mission for each side and dice for the fighting. It is not Kriegspiel, the chess variant with hidden pieces.',
    ],
    faq: [
      ['How long does a game of Kriegsspiel take here?', 'Up to 12 turns, with up to three orders each turn. It is one of the longer and more demanding games on Card Table.'],
      ['Can both players win Kriegsspiel?', 'Yes. Each side has its own secret mission. You can both carry yours out, or neither of you.'],
      ['Can you play Kriegsspiel alone?', 'Yes, against the computer on Easy, Medium or Hard. Afterwards you can watch the whole battle again with both armies visible.'],
    ],
    sources: [['Wikipedia: Kriegsspiel', 'https://en.wikipedia.org/wiki/Kriegsspiel']],
  },
  'who-is-it': {
    also: [],
    about: [
      'Who Is It? is a two-player guessing game with 24 faces. Each player has one secret face, and you take turns asking yes or no questions: glasses, a hat, curly hair? Turn down every face the answer rules out, and name the other player’s face before they name yours.',
      'It is easy enough for young children and still fun for adults who play it properly, because a good question splits the remaining faces in half. The 24 characters are drawn for this game.',
    ],
    faq: [
      ['What is the best question to ask first?', 'One that about half of the faces would answer yes to. That halves your list whatever the answer is.'],
      ['What happens if you name the wrong face?', 'The other player wins the round. Guess early only when they are about to get yours.'],
      ['Can we ask our own questions?', 'Yes. Tap one from the list, type your own, or just ask out loud.'],
    ],
  },
  'mansion-of-happiness': {
    also: [],
    about: [
      'The Mansion of Happiness is a race game of 67 squares for 2 to 6 players, in which virtues carry you forward and vices send you back. Land on Piety and you move on. Land on Cheat and you are locked in the House of Correction. The first to land exactly on the Mansion of Happiness wins.',
      'W. & S.B. Ives published it in Salem, Massachusetts, in November 1843, after an earlier English edition. The Library of Congress says it may be the first board game published in the United States. You play on the old printed board, and any marked square explains itself when you tap it.',
    ],
    faq: [
      ['Was The Mansion of Happiness the first American board game?', 'It was long believed to be. Some American games are now known to be about 20 years older, so historians are more careful today.'],
      ['How is it different from the Game of the Goose?', 'It uses one die instead of two, and its squares are virtues and vices instead of geese and hazards. You can also push another player off a square by landing on it.'],
      ['What happens if you overshoot 67?', 'You go back to the Seat of Expectation on 60. Do it a second time and you start again.'],
    ],
    sources: [
      ['Library of Congress: early board game', 'https://webarchive.library.unt.edu/eot2008/20090114202906/http:/www.loc.gov/exhibits/treasures/trr171.html'],
      ['Wikipedia: The Mansion of Happiness', 'https://en.wikipedia.org/wiki/The_Mansion_of_Happiness'],
    ],
  },
  'same-same': {
    also: [],
    about: [
      'Same Same is a quick game of sharp eyes for 2 to 8 players, all playing at once. Your card and the card in the centre always share exactly one picture. Tap it before anyone else and the centre card is yours. Whoever has the most cards at the end wins.',
      'There is neat mathematics behind it. The pack has 57 cards with 8 pictures each, arranged so that any two cards in it have one picture in common, never none and never two.',
    ],
    faq: [
      ['Is there always a match?', 'Yes, always exactly one. It may be a different size and turned another way.'],
      ['What happens if you tap the wrong picture?', 'You have to wait 2 seconds before you can tap again.'],
      ['How long does a game take?', 'The short game plays for 20 centre cards and takes a few minutes. The full game uses all 57.'],
    ],
  },
  'last-card-colour': {
    also: [],
    about: [
      'Last Card is a card game for 2 to 8 players in which you match the top card by colour or by symbol and try to empty your hand first. Skip, reverse and draw cards upset the order of play, and wild cards let you choose the colour. It belongs to the same family as Crazy Eights.',
      'Groups argue about the house rules, so you can pick yours before you start: Classic, Stacking, Draw till you play, Seven-Zero or Liar’s. The app then keeps everyone to them.',
    ],
    faq: [
      ['Can you play a Wild +4 at any time?', 'In the Classic game, only if you have no card of the colour in play. The next player may challenge you: if you broke the rule you draw 4, and if you did not they draw 6.'],
      ['Can you stack draw cards?', 'Yes, if you choose the Stacking variation before the game.'],
      ['Do you have to say “Last card”?', 'That is up to your group. The app does not check it.'],
    ],
  },
  'fill-blank': {
    also: [],
    about: [
      'Fill the Blank is a party card game for 3 to 10 players. A prompt with a gap in it goes up, and everyone secretly plays the answer card they think is funniest. The judge picks a favourite without knowing whose it is, and its owner scores a point. Then the next player judges.',
      'There is nothing to print or shuffle, because every player’s cards are on their own phone. Choose Family cards for a mixed group or Spicy ones for adults.',
    ],
    faq: [
      ['Is Fill the Blank suitable for families?', 'Yes, with the Family cards. The Spicy cards are for adults only.'],
      ['Can we play without a judge?', 'Yes. In “Everyone votes” all of you vote for any card but your own.'],
      ['What is Rando?', 'A pretend player who plays random cards. Now and then Rando wins.'],
    ],
  },
  'truth-or-dare': {
    also: [],
    about: [
      'Truth or Dare is a party game in which players choose between answering an awkward question and doing a dare. Here a bottle spins to pick who asks and who answers, for 2 to 12 players. The one asking chooses from five secret options, so there is never a long silence while somebody thinks.',
      'This version is for adults. There is one set for couples and one for singles. Anybody can pass on anything, and nobody has to do something they are not comfortable with.',
    ],
    faq: [
      ['Is this Truth or Dare suitable for children?', 'No. The questions and dares are written for adults.'],
      ['Do we have to think up our own questions?', 'No. The asker gets five options each time and can shuffle twice for new ones.'],
      ['Can we play on one phone?', 'Yes. Pass one phone round, or give everybody their own by sharing the room code.'],
    ],
  },
  'never-have-i-ever': {
    also: ['Ten Fingers', 'I’ve Never'],
    about: [
      'Never Have I Ever is a party game for 2 to 20 players in which somebody reads out a thing they claim never to have done, and everyone admits whether they have. Here all the answers are given in secret and shown together, so nobody can wait to see what the others say.',
      'There is no winner. The point is the story behind each surprising “I have”. The app offers five statements to choose from on every turn, and counts how often each player has confessed.',
    ],
    faq: [
      ['Do you have to drink to play Never Have I Ever?', 'No. Some groups take a sip for every “I have”, but the app simply counts them, and any drink or none will do.'],
      ['Are there clean questions?', 'The Party set is fine for most groups. The Spicy set is about sex and dating and is for adults only.'],
      ['How many people can play?', 'From 2 to 20, each on their own phone or all sharing one.'],
    ],
  },
  'would-you-rather': {
    also: [],
    about: [
      'Would You Rather is a conversation game for 2 to 20 players. Somebody asks everyone to choose between two things, both tempting or both terrible. Each player picks in secret, then all the picks appear at once and the arguing starts.',
      'Nobody scores and nobody loses, so it works with people who have only just met, on a long journey or while you wait for food. The app gives you five questions to choose from each time.',
    ],
    faq: [
      ['Is there a winner in Would You Rather?', 'No. You find out who thinks like you, and why the others are wrong.'],
      ['Is Would You Rather a good icebreaker?', 'Yes. Everyone answers every question, so quiet people take part without being put on the spot.'],
      ['Do I have to come up with the questions?', 'No. You get five to choose from on your turn.'],
    ],
  },
  forehead: {
    also: [],
    about: [
      'Forehead is a word-guessing party game for 3 to 20 players. Everyone can see the word except the person who has to guess it. The others describe it as fast as they can, and the guesser gets as many words as possible before the clock runs out.',
      'Usually somebody has to hold a phone or a card against their head. Here nobody does: the word appears on every phone but the guesser’s. That also means you can play on a video call.',
    ],
    faq: [
      ['Do you have to hold the phone on your forehead?', 'No. Your own screen shows only the clock while everyone else sees the word.'],
      ['How long is a turn?', '30, 60 or 90 seconds. You choose before the game.'],
      ['What are you not allowed to say?', 'The word itself or any part of it. Any other clue is fine.'],
    ],
  },
  charades: {
    also: ['Dumb Charades'],
    about: [
      'Charades is a party game for two teams in which one player acts out a word without speaking and their team tries to guess it before time runs out. Here the app picks the words, shows them only to the actor and the other team, runs the clock and keeps score, for 4 to 20 players.',
      'In India it is often called Dumb Charades. The other team can see the word as well, so they are the referees: if the actor talks or mouths it, they tap Buzz and take the point.',
    ],
    faq: [
      ['What are the rules for the actor in Charades?', 'No speaking, no mouthing the word and no pointing at objects in the room.'],
      ['Do we need to write words on paper?', 'No. The app picks every word and shows it to the right people.'],
      ['How long is each turn?', '45, 60 or 90 seconds, as you prefer.'],
    ],
  },
  'secret-word': {
    also: [],
    about: [
      'Secret Word is a party game for two teams in which you describe a word without using the most obvious words for it. Each card lists what you are forbidden to say. Slip up and the other team, who can see the card too, taps Buzz and takes the point.',
      'It plays with 4 to 20 people. Getting your team to say a simple word is surprisingly hard once the first words that come to mind are banned.',
    ],
    faq: [
      ['Can you use gestures in Secret Word?', 'No, only words. For acting, try Charades or Fishbowl.'],
      ['Can you say part of the word?', 'No. The word, any part of it and all the forbidden words are off limits.'],
      ['Who checks for forbidden words?', 'The other team. They see the same card and tap Buzz when they hear one.'],
    ],
  },
  fishbowl: {
    also: ['Salad Bowl', 'The Hat Game', 'Celebrity'],
    about: [
      'Fishbowl is a team party game played in three rounds with the same words each time. First you describe them, then you may say only one word, and in the last round you act them out in silence. The team with the most points across all three rounds wins. It is for 4 to 20 players.',
      'By the third round everyone knows what is in the bowl, so a raised eyebrow can be enough. You may know it as Salad Bowl, the Hat Game or Celebrity. The app fills the bowl for you, so there are no slips of paper to write.',
    ],
    faq: [
      ['What are the three rounds of Fishbowl?', 'Describe the word, give a one-word clue, then act it out without talking.'],
      ['Do we have to write the words ourselves?', 'No. The app picks them. You choose how many there are per player.'],
      ['What happens to a word you pass on?', 'It goes back in the bowl and will come up again in the same round.'],
    ],
    sources: [['Wikipedia: Celebrity (game)', 'https://en.wikipedia.org/wiki/Celebrity_(game)']],
  },
  'draw-guess': {
    also: [],
    about: [
      'Draw & Guess is a drawing game for 3 to 20 players. One person draws a secret word on their phone, and the picture appears line by line on everyone else’s while they type their guesses. The first right guess scores, and so does the artist.',
      'You do not need paper, and you do not need to be able to draw. Bad drawings make the better evening. It works round one table and equally well when everyone is somewhere else.',
    ],
    faq: [
      ['Can you write letters in Draw & Guess?', 'No letters and no numbers. It has to be a drawing.'],
      ['What if my word is too hard to draw?', 'Tap New word and you get another.'],
      ['How long do you have to draw?', '60, 80 or 120 seconds, chosen before the game.'],
    ],
  },
  'name-place-animal-thing': {
    also: ['NPAT', 'Categories', 'Stop'],
    about: [
      'Name Place Animal Thing is a word game for 2 to 20 players. A letter goes up and everyone races to write a name, a place, an animal and a thing that begin with it. An answer nobody else thought of scores 10 points, and one you share scores 5.',
      'Generations of Indian schoolchildren have played it on the back page of a notebook. The app does the tedious part: it picks the letters, hides the answers until time is up, spots the matches and adds up the points.',
    ],
    faq: [
      ['How is Name Place Animal Thing scored?', '10 points for an answer nobody else wrote, 5 if somebody wrote the same, and 0 for a blank or a wrong letter.'],
      ['Who decides if an answer counts?', 'The players. Tap an answer to flag it, and if most of the others flag it too it scores nothing.'],
      ['Can we use other categories?', 'Yes. The Categories version has 6 different ones in every round.'],
    ],
  },
  'hot-seat': {
    also: [],
    about: [
      'Hot Seat is a game for 3 to 20 players about how well you know each other. One player answers a question with two choices in secret, and everyone else guesses which one they picked. Each right guess scores a point, and then the next player takes the seat.',
      'It suits old friends, who find out they were wrong about each other, and new colleagues, who get an easy way in. The explanations afterwards are usually better than the questions.',
    ],
    faq: [
      ['Is Hot Seat a good game for a team at work?', 'Yes. Nobody has to perform, everyone answers on every turn, and it takes little time to explain.'],
      ['Who wins Hot Seat?', 'The player with the most right guesses after everyone has had their turns.'],
      ['Can the person in the seat change their answer?', 'It is locked in secret before the guesses are shown, so nobody can adjust it afterwards.'],
    ],
  },
  'two-truths': {
    also: ['2 Truths 1 Lie'],
    about: [
      'Two Truths and a Lie is an icebreaker for 3 to 20 players. Everyone writes three statements about themselves, two true and one made up. The others vote for the one they think is the lie. You score for spotting lies, and for every person your own lie fools.',
      'Writing first and voting in secret makes a difference: nobody has to invent something on the spot, and nobody can copy the loudest voice in the room.',
    ],
    faq: [
      ['What makes a good lie?', 'Something ordinary, next to a truth that sounds unlikely. People tend to vote for the most surprising statement.'],
      ['How is it scored?', 'One point for each lie you spot, and one point for every player your own lie fools.'],
      ['How long do we get to write?', '2, 3 or 5 minutes, as you choose.'],
    ],
  },
  trivia: {
    also: ['Pub quiz', 'Quiz night'],
    about: [
      'Team Trivia is a quiz for 2 to 20 players on their own phones. A question goes up with four answers, and everyone taps one before the clock runs out. Nobody sees what the others chose until all the answers are in. The most right answers wins.',
      'It gives you a pub quiz without a quizmaster, pens or marking. The host decides how many questions there are and whether you get 10, 20 or 30 seconds for each.',
    ],
    faq: [
      ['Do faster answers score more?', 'No. Every right answer is worth one point, as long as it arrives before time runs out.'],
      ['Can you change your answer?', 'Yes, until everyone has answered or the time runs out. After that it is final.'],
      ['Can a team share one phone?', 'Yes. Join once for each team, with the team’s name as the player name.'],
    ],
  },
  'most-likely-to': {
    also: [],
    about: [
      'Most Likely To is a party game for 3 to 20 players. A prompt goes up, such as who is most likely to fall asleep at a party, and everybody secretly votes for the player it suits best. Then all the votes are shown, and whoever got the most wins the round, whether they like it or not.',
      'It is at its best with people who know each other well. Because the votes are secret until the end, you get honest opinions and not just the first name somebody shouts.',
    ],
    faq: [
      ['Can you vote for yourself in Most Likely To?', 'No. You have to choose one of the other players.'],
      ['Can we see who voted for whom?', 'Yes, once everyone has voted.'],
      ['What happens in a tie?', 'All the tied players win the round.'],
    ],
  },
  imposter: {
    also: ['Impostor', 'Word Imposter'],
    about: [
      'Imposter is a word game for 3 to 20 players in which everyone gets the same secret word except the Imposters. Players take turns giving a short clue about the word. The Imposters have to bluff along without knowing it, and the group argues and votes out whoever sounds wrong.',
      'A good clue proves you know the word without giving it away. You can play with one phone passed round, or with a phone each. For a nastier game add Mr. White, who gets no word and no hint, and wins at once if he guesses the word.',
    ],
    faq: [
      ['How many Imposters should there be?', 'One is enough for a small group. You choose the number, and the app lowers it if it is too many for your table.'],
      ['What is the difference between an Imposter and Mr. White?', 'An Imposter knows they are one and can be given a hint. Mr. White gets nothing at all, but can win by guessing the word when caught.'],
      ['Can we play Imposter on one phone?', 'Yes. Pass it round, and each player swipes the card up to see their role in private.'],
    ],
  },
  'the-lobbyist': {
    also: [],
    about: [
      'The Lobbyist is a debate and bluffing game for 3 to 20 players. Everyone secretly answers a yes or no question, and then argues for their answer out loud. One player, the Lobbyist, has to argue for the side they did not pick. The others listen for the person who does not mean it, and vote.',
      'It is a game for people who enjoy an argument. The questions have no right answer, and a Lobbyist who gets away with it scores twice as much as a player who catches one.',
    ],
    faq: [
      ['Does the Lobbyist know who they are?', 'Yes. Their phone tells them to argue for the other side. Nobody else knows.'],
      ['How is The Lobbyist scored?', 'You get 1 point for voting for the Lobbyist. The Lobbyist gets 2 points for not being caught.'],
      ['What if everybody gives the same answer?', 'The app asks a new question, and that round does not count.'],
    ],
  },
  mafia: {
    also: ['Werewolf'],
    about: [
      'Mafia is a game of secret roles for 4 to 20 players. A few are mafia, and the rest are the town. Every night the mafia choose somebody to kill, while the police investigate and the doctors try to save. Every day the whole group argues and votes one player out. The town wins when the last mafia member is gone.',
      'Dimitry Davidoff created it as a psychology student at Moscow State University in the 1980s, and it is also played as Werewolf. It normally needs a narrator who sits out. Here the app does that job, so everyone can play.',
    ],
    faq: [
      ['Do you need a narrator to play Mafia?', 'No. The app deals the roles, runs the nights, counts the votes and announces what happened.'],
      ['How many mafia should there be?', 'You choose how many mafia, police and doctors there are before starting. If there are too many for the group, the app lowers them.'],
      ['When do the mafia win?', 'When only one player who is not mafia is left.'],
    ],
    sources: [['Wikipedia: Mafia (party game)', 'https://en.wikipedia.org/wiki/Mafia_(party_game)']],
  },
  housie: {
    also: ['Tambola', 'Indian Bingo'],
    about: [
      'Housie, also called Tambola, is the Indian form of bingo. The host calls out numbers, and everyone marks them on their own ticket. The first to complete a pattern, such as a line, the four corners or a full house, shouts and wins that prize. The app takes up to 40 players.',
      'It replaces the paper tickets, the bag of numbers and the arguments. Every phone gets its own random ticket, and a claim is checked against the numbers really called. If you prefer 75-ball bingo on a 5 by 5 card, that is here too.',
    ],
    faq: [
      ['What are the prizes in Housie?', 'First, second and third line, four corners, and three full houses. What you play for is up to you.'],
      ['Does the app call the numbers out loud?', 'No, the host reads them out. The players’ phones do not show them, so you have to listen.'],
      ['What is a bogey?', 'A false claim: the ticket does not match the numbers called. The app catches it when the host taps Check.'],
    ],
  },
  klondike: {
    also: ['Klondike', 'Patience'],
    about: [
      'Solitaire, in its best-known form called Klondike or Patience, is a card game for one. You deal seven columns, build them down in alternating colours, and move all 52 cards onto four piles, one for each suit, from ace to king.',
      'Choose Easy and every deal can be won. Medium turns one card at a time from a random deal, and Hard turns three. Your game is saved on your phone, so you can leave it and come back. You can also send a friend the same deal and compare.',
    ],
    faq: [
      ['Can every game of Solitaire be won?', 'Not with random deals. On Easy every deal can be, because the app only gives you ones that work out.'],
      ['What can go in an empty column?', 'Only a king, or a run of cards that starts with one.'],
      ['Can I play Solitaire against a friend?', 'Yes. In Solitaire versus you both play the same deal, each when it suits you, and then compare.'],
    ],
  },
};
