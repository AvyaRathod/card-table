/** The 24 faces of Who Is It? (our own people) and the questions the app can answer about them. The web app draws each face from these fields. */
export interface WhoFace {
  name: string;
  hair: 'black' | 'brown' | 'blond' | 'red' | 'grey';
  cut: 'short' | 'long' | 'curly' | 'bun' | 'bald';
  skin: 1 | 2 | 3 | 4;
  glasses?: true;
  hat?: true;
  beard?: true;
  moustache?: true;
  earrings?: true;
  scarf?: true;
  smile?: true;
}

export const WHO_FACES: readonly WhoFace[] = [
  { name: 'Asha', hair: 'black', cut: 'long', skin: 3, earrings: true, smile: true },
  { name: 'Bruno', hair: 'brown', cut: 'curly', skin: 2, beard: true, glasses: true },
  { name: 'Chen', hair: 'black', cut: 'short', skin: 1, glasses: true, smile: true },
  { name: 'Dara', hair: 'red', cut: 'long', skin: 1, hat: true },
  { name: 'Emeka', hair: 'black', cut: 'bald', skin: 4, beard: true, smile: true },
  { name: 'Freya', hair: 'blond', cut: 'bun', skin: 1, glasses: true, scarf: true },
  { name: 'Gopal', hair: 'grey', cut: 'short', skin: 3, moustache: true, glasses: true },
  { name: 'Hana', hair: 'black', cut: 'bun', skin: 1, earrings: true, scarf: true },
  { name: 'Igor', hair: 'blond', cut: 'short', skin: 1, moustache: true, hat: true },
  { name: 'Jaya', hair: 'brown', cut: 'curly', skin: 3, earrings: true, hat: true, smile: true },
  { name: 'Kofi', hair: 'black', cut: 'curly', skin: 4, scarf: true },
  { name: 'Lena', hair: 'red', cut: 'curly', skin: 1, glasses: true, earrings: true },
  { name: 'Mateo', hair: 'brown', cut: 'short', skin: 2, moustache: true, smile: true },
  { name: 'Nadia', hair: 'brown', cut: 'long', skin: 2, scarf: true, smile: true },
  { name: 'Otto', hair: 'grey', cut: 'bald', skin: 1, beard: true, moustache: true },
  { name: 'Priya', hair: 'black', cut: 'long', skin: 3, glasses: true, hat: true },
  { name: 'Quinn', hair: 'red', cut: 'short', skin: 1, beard: true, scarf: true },
  { name: 'Rosa', hair: 'grey', cut: 'bun', skin: 2, earrings: true, smile: true },
  { name: 'Sven', hair: 'blond', cut: 'long', skin: 1, beard: true, smile: true },
  { name: 'Tara', hair: 'blond', cut: 'curly', skin: 2, earrings: true, scarf: true },
  { name: 'Umar', hair: 'brown', cut: 'bald', skin: 3, moustache: true, scarf: true },
  { name: 'Vera', hair: 'grey', cut: 'curly', skin: 4, hat: true, smile: true },
  { name: 'Wanjiru', hair: 'black', cut: 'bald', skin: 4, earrings: true, glasses: true },
  { name: 'Yusuf', hair: 'red', cut: 'short', skin: 2, moustache: true, beard: true, hat: true },
];

const has = (k: 'glasses' | 'hat' | 'beard' | 'moustache' | 'earrings' | 'scarf' | 'smile') => (f: WhoFace) => !!f[k];
const hair = (c: WhoFace['hair']) => (f: WhoFace) => f.cut !== 'bald' && f.hair === c;

/** The listed questions, by number: `is` says whether the answer is yes. A bald face has no hair colour. */
export const WHO_TRAITS: readonly { ask: string; short: string; is: (f: WhoFace) => boolean }[] = [
  { ask: 'Do they wear glasses?', short: 'Glasses', is: has('glasses') },
  { ask: 'Do they wear a hat?', short: 'Hat', is: has('hat') },
  { ask: 'Do they wear earrings?', short: 'Earrings', is: has('earrings') },
  { ask: 'Do they wear a scarf?', short: 'Scarf', is: has('scarf') },
  { ask: 'Do they have a beard?', short: 'Beard', is: has('beard') },
  { ask: 'Do they have a moustache?', short: 'Moustache', is: has('moustache') },
  { ask: 'Are they smiling?', short: 'Smiling', is: has('smile') },
  { ask: 'Are they bald?', short: 'Bald', is: (f) => f.cut === 'bald' },
  { ask: 'Is their hair long?', short: 'Long hair', is: (f) => f.cut === 'long' },
  { ask: 'Is their hair curly?', short: 'Curly hair', is: (f) => f.cut === 'curly' },
  { ask: 'Is their hair in a bun?', short: 'Bun', is: (f) => f.cut === 'bun' },
  { ask: 'Is their hair black?', short: 'Black hair', is: hair('black') },
  { ask: 'Is their hair brown?', short: 'Brown hair', is: hair('brown') },
  { ask: 'Is their hair blond?', short: 'Blond hair', is: hair('blond') },
  { ask: 'Is their hair red?', short: 'Red hair', is: hair('red') },
  { ask: 'Is their hair grey?', short: 'Grey hair', is: hair('grey') },
];
