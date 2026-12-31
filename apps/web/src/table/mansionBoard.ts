import { MANSION_CRIMES, MANSION_SENDS, MANSION_VICES, MANSION_VIRTUES } from '@cardtable/rules';
import type { RaceArt, SquareInfo, Spot } from './RaceBoard';

/** The printed board of 1843, long out of copyright. Its numbers are at the foot of the squares. */
export const MANSION_ART: RaceArt = { src: '/mansion/board.webp', wide: '/mansion/board-wide.webp', w: 830, h: 1082, turn: -90, foot: true };

/** Where each square is on the picture, 0 = outside, before the start. */
export const MANSION_SPOTS: Record<number, Spot> = {
  0: [612, 116, 612, 116], 1: [654, 141, 755, 93, 80], 2: [679, 204, 785, 170, 80], 3: [695, 272, 803, 253, 80], 4: [700, 338, 808, 335, 80],
  5: [701, 414, 809, 413, 80], 6: [701, 491, 808, 491, 80], 7: [701, 565, 808, 565, 80], 8: [701, 640, 809, 640, 80], 9: [698, 708, 805, 725, 80],
  10: [682, 769, 788, 805, 80], 11: [653, 823, 743, 877, 80], 12: [614, 871, 690, 947, 80], 13: [564, 908, 620, 1002, 80], 14: [509, 935, 540, 1040, 80],
  15: [449, 950, 463, 1057, 80], 16: [390, 950, 378, 1057, 80], 17: [328, 937, 298, 1042, 80], 18: [273, 912, 215, 1005, 80], 19: [222, 874, 150, 955, 80],
  20: [183, 828, 98, 892, 80], 21: [152, 774, 55, 820, 80], 22: [134, 715, 35, 737, 80], 23: [133, 651, 28, 652, 80], 24: [133, 582, 26, 581, 80],
  25: [133, 509, 25, 510, 80], 26: [131, 436, 24, 433, 80], 27: [130, 360, 23, 356, 80], 28: [140, 299, 38, 270, 80], 29: [163, 247, 64, 193, 80],
  30: [198, 204, 125, 125, 80], 31: [245, 169, 188, 75, 80], 32: [296, 150, 268, 40, 80], 33: [352, 144, 350, 30, 80], 34: [406, 149, 433, 43, 80],
  35: [459, 174, 513, 73, 80], 36: [502, 208, 575, 130, 80], 37: [537, 253, 633, 195, 80], 38: [559, 303, 665, 270, 80], 39: [566, 368, 674, 364, 80],
  40: [566, 447, 674, 445, 80], 41: [566, 520, 675, 520, 80], 42: [567, 597, 675, 595, 80], 43: [567, 674, 673, 687, 80], 44: [549, 733, 648, 782, 80],
  45: [510, 781, 575, 862, 80], 46: [460, 806, 488, 910, 80], 47: [404, 812, 390, 917, 80], 48: [344, 795, 303, 895, 80], 49: [299, 756, 215, 825, 80],
  50: [274, 709, 170, 737, 80], 51: [268, 640, 163, 641, 80], 52: [268, 563, 163, 565, 80], 53: [268, 490, 163, 490, 80], 54: [266, 416, 160, 415, 80],
  55: [267, 348, 165, 320, 80], 56: [289, 306, 213, 233, 80], 57: [326, 283, 305, 180, 80], 58: [369, 283, 400, 175, 80], 59: [406, 306, 478, 225, 80],
  60: [429, 349, 533, 328, 80], 61: [432, 410, 538, 410, 80], 62: [435, 667, 523, 727, 80], 63: [416, 676, 418, 780, 80], 64: [398, 667, 310, 725, 80],
  65: [300, 349, 408, 345, 80], 66: [299, 416, 408, 416, 80], 67: [300, 555, 548, 555, 195],
};

/** The names printed on the board and in its rules. */
const SQUARES: Readonly<Record<number, string>> = {
  2: 'Piety', 4: 'Honesty', 6: 'The Water', 7: 'Audacity', 9: 'The Inn', 11: 'Poverty', 13: 'Temperance', 14: 'Passion', 15: 'Gratitude', 17: 'Idleness',
  18: 'Prudence', 20: 'Cruelty', 22: 'The Whipping Post', 23: 'Truth', 25: 'Immodesty', 26: 'Road to Folly', 28: 'Sabbath Breaker', 30: 'House of Correction',
  31: 'Chastity', 33: 'Sincerity', 34: 'Cheat', 36: 'The Pillory', 38: 'Humility', 40: 'The Stocks', 42: 'Industry', 43: 'Perjurer', 45: 'Charity', 47: 'Drunkard',
  50: 'Prison', 52: 'Humanity', 54: 'Generosity', 55: 'Ruin', 57: 'Robber', 60: 'Seat of Expectation', 61: 'Ingratitude', 63: 'Summit of Dissipation', 67: 'The Mansion of Happiness',
};

const OWN: Readonly<Record<number, string>> = {
  6: 'You cross the Water to 10.',
  9: 'No stopping at the Inn: you go on to 12.',
  14: 'Back to the Water, 6, to cool down.',
  30: 'Only the guilty are punished: if the die takes you here, nothing happens. A Cheat is locked up here, misses 1 turn and then starts the game again. While someone is locked up, a throw that lands here sends you back where you were.',
  50: 'Only the guilty are punished: if the die takes you here, nothing happens. A Robber is locked up here, misses 2 turns and then starts the game again. While someone is locked up, a throw that lands here sends you back where you were.',
  60: 'Nothing happens here. Throw too much for the Mansion and you come back to this seat. Throw too much a second time and you start the game again.',
  67: 'The end of the race. Land here exactly and you win.',
};

const textOf = (n: number): string => {
  if (OWN[n]) return OWN[n];
  if (MANSION_VIRTUES.includes(n)) return `A virtue: you go 6 further, to ${n + 6}.`;
  if (MANSION_VICES.includes(n)) return 'A vice: you go back where you were.';
  const crime = MANSION_CRIMES[n];
  if (crime) return `You are locked in ${crime.cell === 50 ? 'Prison' : 'the House of Correction'}, ${crime.cell}: miss ${crime.miss === 1 ? '1 turn' : `${crime.miss} turns`}, then start again. If someone is in there, they go free and start again.`;
  const to = MANSION_SENDS[n];
  if (to) return `Back to ${SQUARES[to]!.replace(/^The/, 'the')}, ${to}.`;
  const guilty = Object.entries(MANSION_SENDS).find(([, at]) => at === n)![0];
  return `Only the guilty are punished: if the die takes you here, nothing happens. The ${SQUARES[Number(guilty)]!.replace(/^The /, '')}, ${guilty}, sends you here.`;
};

/** What each picture does, for the card it opens. */
export const MANSION_INFO: Record<number, SquareInfo> = Object.fromEntries(Object.entries(SQUARES).map(([n, title]) => [n, { title, text: textOf(Number(n)) }]));
