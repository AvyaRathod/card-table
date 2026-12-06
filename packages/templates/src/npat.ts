import type { Pack } from './packs';

// Name Place Animal Thing: prompts = the letters a round can start with (hard ones left out), answers = categories.

/** Letters a round can use: Q, V, X, Y and Z are too hard for most categories. Prompt card n is letter n. */
export const NPAT_LETTERS = 'ABCDEFGHIJKLMNOPRSTUW';
const letters = [...NPAT_LETTERS];

const classic: Pack = { name: 'Name Place Animal Thing', prompts: letters, answers: ['Name', 'Place', 'Animal', 'Thing'] };

const categories: Pack = {
  name: 'Categories',
  prompts: letters,
  answers: [
    'A fruit or vegetable', 'Something in a kitchen', 'A film', 'A song', 'A country', 'A city', 'A sport', 'A job',
    'Something you wear', 'A famous person', 'A TV show', 'Something cold', 'Something in a school bag', 'A colour',
    'A body part', 'A drink', 'A dessert', 'A hobby', 'Something at a wedding', 'An excuse for being late',
    'Something in the sky', 'A boy’s name', 'A girl’s name', 'A vehicle', 'An insect', 'A cartoon character',
    'Something soft', 'A superpower', 'Something at the beach', 'A breakfast food', 'Something in a bathroom',
    'A musical instrument', 'A river, lake or sea', 'Something people are afraid of', 'A street food', 'A game',
  ],
};

/** Name Place Animal Thing packs, by GameDef deck.pack. */
export const NPAT_PACKS: Record<string, Pack> = { 'npat-classic': classic, 'npat-categories': categories };
