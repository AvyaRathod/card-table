import { memo } from 'react';

/** Our own 57 pictures for Same Same, each drawn inside a circle of radius 46 round (50, 50) so it can be turned any way. */

const PAINT = {
  k: '#22303c', // ink
  w: '#ffffff',
  s: '#a9bcc9', // steel
  r: '#d63b2f',
  o: '#f08a1d',
  y: '#f9c632',
  g: '#2e8b57',
  b: '#2f74c0',
  p: '#7a47a8',
  n: '#ec5f9b', // pink
  t: '#8f5a2c', // wood
  c: '#1b9aa0', // teal
};
/** Paint and path; with a number, a line that wide instead of a filled shape; then degrees to turn it about the middle. */
type Part = [paint: keyof typeof PAINT, d: string, line?: number, turn?: number];

const o = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

export const SAME_ART: readonly (readonly [name: string, parts: readonly Part[]])[] = [
  ['auto-rickshaw', [['k', o(24, 76, 10) + o(80, 77, 9)], ['w', o(24, 76, 4) + o(80, 77, 3.5)], ['g', 'M10 50H70L88 58Q93 64 90 72H68L62 66H40L34 72H12Q8 62 10 50z'], ['y', 'M10 34Q12 14 34 14H58Q70 16 76 34L70 36H16z'], ['k', 'M12 36V52M46 36V52M72 34L82 56', 5], ['r', 'M18 50Q18 42 26 42H40V50z']]],
  ['glass of chai', [['w', 'M24 30H76L68 90H32z'], ['t', 'M28 44H72L66 84H34z'], ['w', 'M42 48L43 80M58 48L57 80', 3], ['k', 'M42 22Q34 16 42 9M58 22Q50 16 58 9', 4]]],
  ['kite', [['r', 'M50 6L82 38L50 72L18 38z'], ['y', 'M50 6L82 38H50zM50 38V72L18 38z'], ['k', 'M50 72Q62 78 52 84Q42 89 50 95', 4], ['b', 'M50 78L38 74V84zM52 78L64 74V84z']]],
  ['mango', [['y', 'M34 24Q56 10 72 28Q82 40 92 44Q96 54 84 66Q66 90 40 86Q12 80 10 54Q12 34 34 24z'], ['r', 'M34 24Q56 10 72 28Q60 26 46 38Q32 52 14 66Q4 42 34 24z'], ['t', 'M36 24L32 12', 5], ['g', 'M34 16Q44 0 68 8Q58 24 34 16z']]],
  ['tiffin box', [['k', 'M33 30V20Q33 9 50 9T67 20V30', 6], ['s', 'M24 36Q26 25 50 25T76 36z'], ['s', 'M22 37H78V50H73V54H78V67H73V71H78V87H22V71H27V67H22V54H27V50H22z'], ['r', 'M22 54H78V67H22z'], ['k', 'M50 47V57M50 65V75', 6]]],
  ['cricket bat', [['r', 'M66 6L77 12L61 40L50 34z'], ['y', 'M41 29L69 44Q71 48 69 53L48 91Q42 96 32 92T22 80L41 36z'], ['t', 'M53 47L35 82', 5]]],
  ['umbrella', [['k', 'M50 46V82Q50 91 41 91T32 82', 6], ['p', 'M6 52Q10 13 50 11Q90 13 94 52Q86 44 78 52Q70 44 64 52Q57 44 50 52Q43 44 36 52Q30 44 22 52Q14 44 6 52z'], ['n', 'M50 11Q35 26 36 52Q43 44 50 52Q57 44 64 52Q65 26 50 11z']]],
  ['elephant', [['s', 'M12 56Q12 28 40 28H56Q62 16 76 18Q93 22 92 46Q92 62 88 78H78Q82 64 76 60L70 62V84H56V68H34V84H20V66Q12 64 12 56z'], ['b', 'M48 30Q46 54 62 54Q74 48 68 30Q58 22 48 30z'], ['k', o(79, 34, 3.5)], ['w', 'M74 56L84 66L82 54z'], ['k', 'M13 46L8 62', 4]]],
  ['peacock feather', [['g', 'M50 56V94M50 76L34 64M50 76L66 64M50 88L37 79M50 88L63 79', 5], ['g', 'M50 5Q80 18 78 42Q74 64 50 70Q26 64 22 42Q20 18 50 5z'], ['y', o(50, 42, 19)], ['c', o(50, 44, 13)], ['k', 'M50 54Q38 46 42 38Q47 34 50 39Q53 34 58 38Q62 46 50 54z']]],
  ['oil lamp', [['t', 'M36 76H64L70 88H30z'], ['r', 'M8 52H92Q86 80 50 80T8 52z'], ['y', 'M14 57H86', 4], ['o', 'M50 7Q70 30 61 44Q56 50 50 50T39 44Q30 30 50 7z'], ['y', 'M50 24Q58 36 54 43Q50 47 46 43Q42 36 50 24z']]],
  ['bananas', [['o', 'M32 10Q40 40 60 48Q78 54 92 42Q90 62 68 64Q36 60 28 14z'], ['y', 'M20 14Q14 58 44 76Q66 88 84 74Q58 70 44 50Q32 32 34 10z'], ['k', 'M18 18L20 7H36L35 16z']]],
  ['bicycle', [['k', o(25, 65, 18) + o(75, 65, 18), 6], ['r', 'M25 65L40 40H66L50 65zM40 40L50 65M75 65L63 27H75', 6], ['k', 'M31 34H47', 7]]],
  ['ladder', [['o', 'M35 11L27 88M65 11L73 88M33 28H67M31 50H69M29 72H71', 8]]],
  ['pressure cooker', [['k', 'M66 44H94V56H66zM6 48H26V58H6z'], ['s', 'M18 42H72V74Q72 84 62 84H28Q18 84 18 74z'], ['s', 'M26 34Q28 24 45 24T64 34z'], ['k', 'M15 33H75V43H15z'], ['r', 'M39 9H51V26H39z'], ['r', 'M18 58H72V68H18z']]],
  ['ceiling fan', [['b', 'M44 44L37 9Q50 2 63 9L56 44z'], ['b', 'M44 44L37 9Q50 2 63 9L56 44z', undefined, 120], ['b', 'M44 44L37 9Q50 2 63 9L56 44z', undefined, 240], ['y', o(50, 50, 13)], ['k', o(50, 50, 5)]]],
  ['slipper', [['b', 'M50 5Q74 5 73 32Q72 48 67 60Q70 94 50 94T33 60Q28 48 27 32Q26 5 50 5z'], ['y', 'M50 22Q34 34 32 56M50 22Q66 34 68 56', 8]]],
  ['water pot', [['o', 'M36 22H64V32Q88 40 88 62Q86 90 50 90T12 62Q12 40 36 32z'], ['o', 'M28 11H72V24H28z'], ['w', 'M17 62L28 52L39 62L50 52L61 62L72 52L83 62', 5]]],
  ['drum', [['t', 'M40 40L16 14M60 40L84 14', 7], ['r', 'M14 46V72Q14 88 50 88T86 72V46z'], ['y', 'M17 58L32 82L50 60L68 82L83 58', 4], ['w', 'M14 46a36 13 0 1 0 72 0a36 13 0 1 0 -72 0z']]],
  ['sitar', [['k', 'M34 14H66M36 27H64', 5], ['t', 'M43 6H57V56H43z'], ['o', o(50, 71, 22)], ['k', o(50, 66, 7)], ['w', 'M50 10V84', 2.5]]],
  ['comb', [['p', 'M10 30Q50 18 90 30V50H86V74H77V50H70V74H61V50H54.5V74H45.5V50H39V74H30V50H23V74H14V50H10z']]],
  ['fish', [['b', 'M6 50Q26 20 56 28Q70 32 76 44L91 29Q86 50 91 71L76 56Q70 68 56 72Q26 80 6 50z'], ['y', 'M44 28Q54 50 44 72M60 31Q68 50 60 69', 5], ['w', o(25, 45, 7)], ['k', o(25, 45, 3.5)]]],
  ['butterfly', [['k', 'M48 34L38 17M52 34L62 17', 4], ['n', 'M50 46Q34 10 13 20Q4 42 22 55Q36 60 50 50Q64 60 78 55Q96 42 87 20Q66 10 50 46z'], ['o', 'M49 52Q18 54 22 76Q34 92 50 62Q66 92 78 76Q82 54 51 52z'], ['w', o(25, 34, 6) + o(75, 34, 6)], ['k', 'M46 32Q50 26 54 32V76Q50 82 46 76z']]],
  ['snail', [['k', 'M76 46L70 30M84 46L90 31', 4], ['y', 'M12 82Q12 72 26 72H66Q74 62 70 48Q76 40 88 46Q92 60 88 72Q84 82 72 82z'], ['p', o(42, 48, 29)], ['w', 'M42 48Q50 42 51 51Q50 60 40 60Q29 58 30 46Q34 32 48 34Q62 38 61 52', 5]]],
  ['owl', [['t', 'M18 14L36 24H64L82 14V62Q82 91 50 91T18 62z'], ['w', o(35, 42, 14) + o(65, 42, 14)], ['k', o(37, 42, 7) + o(63, 42, 7)], ['o', 'M42 52H58L50 66z'], ['y', 'M36 74Q43 82 50 74Q57 82 64 74', 4]]],
  ['mushroom', [['w', 'M36 52H64Q62 72 70 88H30Q38 72 36 52z'], ['r', 'M7 52Q10 11 50 11T93 52Q72 62 50 62T7 52z'], ['w', o(32, 36, 8) + o(60, 28, 7) + o(72, 46, 6)]]],
  ['coconut palm', [['t', 'M45 40Q52 66 40 92H58Q62 66 56 38z'], ['g', 'M50 42Q30 6 7 34Q28 28 50 42zM50 42Q70 6 93 34Q72 28 50 42zM50 42Q14 32 12 68Q24 48 50 42zM50 42Q86 32 88 68Q76 48 50 42zM50 42Q32 16 50 5Q68 16 50 42z'], ['k', o(43, 47, 6) + o(58, 47, 6)]]],
  ['lotus', [['g', 'M18 74Q50 94 82 74Q66 66 50 70T18 74z'], ['n', 'M50 78Q14 78 6 44Q36 42 50 78zM50 78Q86 78 94 44Q64 42 50 78z'], ['w', 'M50 78Q16 58 24 24Q50 40 50 78zM50 78Q84 58 76 24Q50 40 50 78z'], ['n', 'M50 12Q74 44 50 78Q26 44 50 12z']]],
  ['ice lolly', [['y', 'M43 62H57V90Q50 97 43 90z'], ['n', 'M28 28Q28 6 50 6T72 28V68H28z'], ['t', 'M28 28Q28 6 50 6T72 28V38Q64 48 57 38Q50 30 43 40Q36 50 28 38z']]],
  ['samosa', [['o', 'M50 8Q56 8 60 16L88 68Q90 76 82 78Q50 90 18 78Q10 76 12 68L40 16Q44 8 50 8z'], ['y', 'M12 68Q50 82 88 68Q90 76 82 78Q50 90 18 78Q10 76 12 68z'], ['t', 'M24 74L25 80M37 77V83M50 78V84M63 77V83M76 74L75 80', 4], ['t', 'M54 18Q52 42 34 58', 4]]],
  ['chilli', [['r', 'M26 32Q48 22 52 40Q58 66 92 64Q82 86 54 80Q22 68 22 42z'], ['g', 'M20 42Q14 22 30 8L38 13Q32 20 44 26Q52 34 46 40Q38 30 34 42Q28 34 20 42z']]],
  ['pineapple', [['o', 'M50 34Q78 36 76 64T50 93T24 64T50 34z'], ['t', 'M30 48L64 86M44 38L74 72M70 48L36 86M56 38L26 72', 3.5], ['g', 'M50 42L24 30L38 24L30 8L46 15L50 4L54 15L70 8L62 24L76 30z']]],
  ['grapes', [['t', 'M50 32V12', 6], ['g', 'M52 22Q58 4 82 13Q76 32 52 22z'], ['p', o(26, 40, 13) + o(74, 40, 13) + o(38, 60, 13) + o(50, 80, 13)], ['n', o(50, 40, 13) + o(62, 60, 13)]]],
  ['rocket', [['o', 'M38 64H62L50 95z'], ['r', 'M34 42L13 66V80L36 70zM66 42L87 66V80L64 70z'], ['w', 'M50 5Q74 28 68 70H32Q26 28 50 5z'], ['r', 'M50 5Q63 17 68 32H32Q37 17 50 5z'], ['b', o(50, 48, 9)]]],
  ['sailing boat', [['k', 'M50 6V68', 5], ['w', 'M46 12V60H12z'], ['r', 'M54 20V60H84z'], ['b', 'M8 65H92L76 87H24z']]],
  ['aeroplane', [['r', 'M46 74L28 85V92L50 88L72 92V85L54 74z'], ['b', 'M44 34L6 58V70L44 60H56L94 70V58L56 34z'], ['w', 'M50 5Q60 14 60 32V74Q55 92 50 94Q45 92 40 74V32Q40 14 50 5z'], ['k', 'M43 24Q50 16 57 24V30H43z']]],
  ['camera', [['c', 'M12 30H32L38 18H62L68 30H88V76H12z'], ['w', o(50, 53, 19)], ['k', o(50, 53, 12)], ['y', 'M72 37H82V45H72z']]],
  ['letter', [['w', 'M8 28H92V72H8z'], ['k', 'M8 28L50 58L92 28', 5], ['r', o(50, 57, 9)]]],
  ['bell', [['k', o(50, 12, 7), 5], ['r', o(50, 82, 10)], ['y', 'M50 17Q74 19 74 48Q74 62 88 76H12Q26 62 26 48Q26 19 50 17z'], ['o', 'M22 64H78', 6]]],
  ['crown', [['y', 'M15 78L7 34L29 50L50 14L71 50L93 34L85 78z'], ['r', o(50, 58, 7)], ['b', o(28, 63, 5) + o(72, 63, 5)], ['r', o(50, 12, 5) + o(8, 33, 5) + o(92, 33, 5)]]],
  ['spinning top', [['s', 'M45 76H55L50 95z'], ['t', 'M44 6H56V28H44z'], ['r', 'M8 42Q10 24 50 24T92 42Q84 64 56 82H44Q16 64 8 42z'], ['y', 'M12 50H88L80 60H20z']]],
  ['dice', [['w', 'M50 6L87 26L50 47L13 26z'], ['r', 'M13 26L50 47V94L13 73z'], ['b', 'M87 26L50 47V94L87 73z'], ['k', o(50, 26, 6)], ['w', o(24, 46, 5) + o(38, 72, 5) + o(62, 58, 5) + o(69, 67, 5) + o(76, 76, 5)]]],
  ['open book', [['g', 'M8 32L50 40L92 32V78L54 80L50 86L46 80L8 78z'], ['w', 'M12 24Q34 18 50 30Q66 18 88 24V70Q66 64 50 76Q34 64 12 70z'], ['k', 'M50 30V74', 4], ['b', 'M20 36Q32 33 42 40M20 50Q32 47 42 54M80 36Q68 33 58 40M80 50Q68 47 58 54', 4]]],
  ['snake', [['r', 'M70 24L88 22M80 23L87 30', 4], ['g', 'M24 82H64Q80 82 80 68T64 54H38Q22 54 22 40T38 26H56', 13], ['g', 'M50 14Q74 10 76 24Q74 38 50 36z'], ['y', o(63, 22, 4)], ['y', 'M34 82H36M50 82H52M64 82H66M58 54H60M42 54H44', 6]]],
  ['crab', [['k', 'M26 62L8 66M28 72L14 82M74 62L92 66M72 72L86 82M42 44V28M58 44V28', 6], ['r', 'M30 50Q8 44 8 28Q10 16 22 12L23 26L36 18Q40 34 30 50zM70 50Q92 44 92 28Q90 16 78 12L77 26L64 18Q60 34 70 50z'], ['r', 'M16 60Q18 40 50 40T84 60Q82 82 50 82T16 60z'], ['w', o(42, 28, 6) + o(58, 28, 6)], ['k', 'M38 64Q50 74 62 64', 4]]],
  ['kurta', [['c', 'M36 12Q50 22 64 12L93 36L80 54L70 46V90H30V46L20 54L7 36z'], ['y', 'M50 20V50M33 82H67', 6]]],
  ['magnet', [['r', 'M18 20H40V52Q40 62 50 62T60 52V20H82V52Q82 90 50 90T18 52z'], ['s', 'M18 16H40V34H18zM60 16H82V34H60z']]],
  ['present', [['r', 'M50 34Q24 34 24 20Q32 4 50 30Q68 4 76 20Q76 34 50 34z'], ['p', 'M18 46H82V84H18z'], ['n', 'M12 33H88V49H12z'], ['y', 'M43 33H57V84H43z']]],
  ['cricket ball', [['r', o(50, 50, 43)], ['w', 'M34 14Q52 50 34 86M52 10Q72 50 52 90', 4], ['w', 'M40 28L56 24M44 42L62 40M44 58L62 60M40 72L56 76', 4]]],
  ['broom', [['t', 'M44 5H56V44H44z'], ['y', 'M36 50H64Q72 70 78 86Q50 94 22 86Q28 70 36 50z'], ['r', 'M34 38H66V52H34z'], ['t', 'M41 60L36 82M50 60V84M59 60L64 82', 4]]],
  ['trophy', [['o', 'M30 20H12Q10 44 34 48M70 20H88Q90 44 66 48', 7], ['y', 'M44 54H56V76H44z'], ['y', 'M26 10H74Q78 58 50 62Q22 58 26 10z'], ['t', 'M28 74H72V89H28z'], ['w', 'M38 20Q36 38 44 48', 5]]],
  ['hut', [['w', 'M20 46H80V83H20z'], ['t', 'M50 9L94 50H6z'], ['y', 'M50 22V44M34 36V46M66 36V46', 4], ['b', 'M40 58H60V83H40z']]],
  ['watermelon', [['g', 'M5 40H95Q92 86 50 86T5 40z'], ['w', 'M13 40H87Q82 78 50 78T13 40z'], ['r', 'M18 40H82Q77 72 50 72T18 40z'], ['k', o(34, 51, 4) + o(50, 59, 4) + o(66, 51, 4)]]],
  ['teapot', [['k', 'M28 40Q26 10 52 10T78 40', 6], ['c', 'M34 66Q12 62 7 34L21 31Q24 46 40 46z'], ['c', 'M30 42Q34 32 53 32T76 42Q90 62 74 84H32Q18 62 30 42z'], ['o', o(53, 29, 6)], ['w', 'M66 48Q74 60 68 72', 5]]],
  ['steam engine', [['k', 'M14 18H34L29 44H19z'], ['g', 'M9 40H58V70H9z'], ['r', 'M52 26H84V70H52z'], ['k', 'M47 18H87V28H47z'], ['w', 'M61 36H76V50H61z'], ['k', o(22, 74, 10) + o(45, 74, 10) + o(71, 72, 13)], ['y', o(22, 74, 4) + o(45, 74, 4) + o(71, 72, 5)]]],
  ['moustache', [['t', 'M50 42Q38 26 24 40Q16 54 5 42Q8 74 32 72Q46 70 50 56Q54 70 68 72Q92 74 95 42Q84 54 76 40Q62 26 50 42z']]],
  ['fried egg', [['w', 'M48 9Q72 4 80 26Q98 44 82 62Q82 90 56 86Q34 98 22 76Q2 60 14 40Q20 12 48 9z'], ['y', o(48, 48, 19)], ['w', 'M38 46Q40 38 48 37', 5]]],
  ['robot', [['k', 'M50 24V12', 5], ['r', o(50, 10, 6)], ['r', 'M16 34H84V50H16z'], ['b', 'M30 62H70V90H30z'], ['s', 'M24 22H76V64H24z'], ['y', o(39, 38, 8) + o(61, 38, 8)], ['k', 'M38 54H62', 5]]],
];

/** Where a picture lies on its round card, in hundredths of the card's width: middle, width, and how far it is turned. */
export type Spot = { x: number; y: number; w: number; turn: number };
/** One picture of each size; the smallest is still a thumb wide (44 px) on the smallest phone. */
const SIZES = [36, 33, 30, 28, 27, 26, 26, 26];
const spots = new Map<number, readonly Spot[]>();

/**
 * The places of a card's 8 pictures, the same on every phone: only the card's number and + - * / sqrt go in. They start
 * scattered, then push each other apart and off the edge until none touch.
 */
export function sameSpots(card: number): readonly Spot[] {
  const known = spots.get(card);
  if (known) return known;
  let seed = card * 7919 + 1;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  rand();
  for (;;) {
    const at = SIZES.map((w) => ({ x: 20 + rand() * 60, y: 20 + rand() * 60, w, turn: Math.floor(rand() * 360), by: rand() })).sort((a, b) => a.by - b.by);
    for (let round = 0; round < 600; round++) {
      let calm = true;
      const push = (s: Spot, dx: number, dy: number, far: number, by: number) => {
        if (by <= 0.01) return;
        calm = false;
        s.x += (dx / far) * by;
        s.y += (dy / far) * by;
      };
      for (const [i, a] of at.entries()) {
        for (const b of at.slice(i + 1)) {
          const [dx, dy] = [a.x - b.x || 0.1, a.y - b.y];
          const far = Math.sqrt(dx * dx + dy * dy);
          const by = ((a.w + b.w) / 2 + 0.8 - far) / 2;
          push(a, dx, dy, far, by);
          push(b, -dx, -dy, far, by);
        }
        const [dx, dy] = [50 - a.x, 50 - a.y];
        const far = Math.sqrt(dx * dx + dy * dy);
        push(a, dx, dy, far || 1, far - (48.6 - a.w / 2));
      }
      if (calm) {
        const done = at.map(({ by: _, ...s }) => s);
        spots.set(card, done);
        return done;
      }
    }
  }
}

/** One picture: every part first in ink, a little bigger (the outline), then in its paint. */
export const SameSymbol = memo(function SameSymbol({ n }: { n: number }) {
  const parts = SAME_ART[n]![1];
  const draw = ([paint, d, line, turn]: Part, i: number, ink: boolean) => {
    const wide = ink ? (line ?? 0) + 6 : line;
    return <path key={`${ink}${i}`} d={d} fill={line ? 'none' : PAINT[ink ? 'k' : paint]} {...(wide && { stroke: PAINT[ink ? 'k' : paint], strokeWidth: wide })} {...(turn && { transform: `rotate(${turn} 50 50)` })} />;
  };
  return (
    <svg viewBox="0 0 100 100" className="ss-art" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      {parts.map((p, i) => draw(p, i, true))}
      {parts.map((p, i) => draw(p, i, false))}
    </svg>
  );
});
