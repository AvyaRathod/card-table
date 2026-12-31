import { GEESE } from '@cardtable/rules';
import type { RaceArt, SquareInfo, Spot } from './RaceBoard';

/** The printed board: "Speelbord voor ganzenbord met een familie", 1850-1899, Rijksmuseum, CC0. */
export const GOOSE_ART: RaceArt = { src: '/goose/board.webp', wide: '/goose/board-wide.webp', w: 742, h: 964, turn: -90 };

/** Where each square is on the picture, 0 = before the start. */
export const GOOSE_SPOTS: Record<number, Spot> = {
  0: [62, 200, 62, 200], 1: [104, 352, 13, 352], 2: [104, 412, 13, 412], 3: [104, 473, 13, 473], 4: [106, 536, 13, 539], 5: [106, 596, 16, 604],
  6: [110, 651, 24, 672], 7: [126, 703, 53, 745], 8: [159, 752, 89, 804], 9: [194, 793, 134, 858], 10: [237, 823, 196, 903], 11: [286, 847, 259, 932],
  12: [335, 862, 328, 949], 13: [388, 862, 400, 952], 14: [443, 855, 468, 938], 15: [491, 834, 533, 916], 16: [535, 806, 593, 879], 17: [578, 769, 645, 826],
  18: [608, 727, 685, 771], 19: [629, 678, 713, 704], 20: [639, 625, 729, 634], 21: [640, 567, 731, 568], 22: [642, 507, 731, 511], 23: [644, 446, 730, 446],
  24: [642, 387, 730, 387], 25: [641, 327, 731, 323], 26: [638, 275, 724, 254], 27: [621, 223, 700, 186], 28: [591, 180, 658, 124], 29: [551, 145, 601, 76],
  30: [505, 120, 535, 41], 31: [456, 111, 468, 22], 32: [403, 112, 390, 22], 33: [352, 124, 319, 44], 34: [307, 150, 255, 81], 35: [274, 187, 203, 134],
  36: [245, 233, 162, 198], 37: [229, 286, 137, 271], 38: [224, 338, 134, 338], 39: [224, 398, 134, 398], 40: [224, 460, 134, 460], 41: [224, 522, 135, 522],
  42: [225, 580, 135, 582], 43: [231, 634, 146, 658], 44: [249, 677, 178, 729], 45: [287, 712, 234, 781], 46: [329, 736, 309, 823], 47: [375, 743, 385, 833],
  48: [427, 732, 456, 817], 49: [468, 708, 526, 777], 50: [504, 671, 576, 712], 51: [521, 625, 608, 641], 52: [520, 571, 611, 573], 53: [521, 513, 610, 513],
  54: [522, 451, 610, 449], 55: [521, 390, 611, 388], 56: [521, 332, 611, 327], 57: [515, 283, 595, 257], 58: [489, 251, 544, 185], 59: [451, 231, 469, 147],
  60: [410, 231, 385, 149], 61: [373, 254, 311, 194], 62: [351, 291, 267, 271], 63: [468, 515, 255, 515, 390],
};

const goose: SquareInfo = { title: 'A goose', text: 'Fly on by the same number you just threw. Land on another goose and you keep going.' };
/** What the squares with a picture do. */
export const GOOSE_INFO: Record<number, SquareInfo> = {
  ...Object.fromEntries(GEESE.map((n) => [n, goose])),
  6: { title: 'The bridge', text: 'Cross over to 12.' },
  19: { title: 'The inn', text: 'You stop for a rest. Miss your next turn.' },
  26: { title: 'A 6 and a 3', text: 'Throw a 6 and a 3 on your first throw and you come straight here. Any other time, nothing happens on this square.' },
  31: { title: 'The well', text: 'You fall in. You stay here until another player lands in the well. Then you climb out and they are stuck.' },
  42: { title: 'The maze', text: 'You lose your way. Go back to 30.' },
  52: { title: 'The prison', text: 'You are locked in until another player lands here and takes your place.' },
  53: { title: 'A 4 and a 5', text: 'Throw a 4 and a 5 on your first throw and you come straight here. Any other time, nothing happens on this square.' },
  58: { title: 'Death', text: 'Go back to square 1.' },
  63: { title: 'The end', text: 'Land here exactly and you win. Throw too much and you count up to 63, then step back for the rest.' },
};
