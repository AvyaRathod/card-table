import type { Pack } from './packs';

// Forehead words: everyday things, places, animals, foods and actions anyone can give clues for. `answers` is unused
// (the text deck needs one card).

const mixed: Pack = {
  name: 'Forehead: Mixed',
  prompts: [
    // Animals
    'elephant', 'penguin', 'giraffe', 'octopus', 'kangaroo', 'peacock', 'crocodile', 'butterfly', 'camel', 'dolphin',
    'tortoise', 'parrot', 'monkey', 'shark', 'owl', 'zebra', 'spider', 'goat', 'squirrel', 'jellyfish',
    // Food and drink
    'pizza', 'samosa', 'ice cream', 'mango', 'popcorn', 'biryani', 'chocolate', 'pani puri', 'sandwich', 'watermelon',
    'masala chai', 'noodles', 'pancake', 'coconut', 'birthday cake', 'french fries', 'lemonade', 'dosa', 'honey', 'cheese',
    // Things
    'umbrella', 'toothbrush', 'mirror', 'ladder', 'pillow', 'scissors', 'balloon', 'headphones', 'candle', 'backpack',
    'remote control', 'sunglasses', 'alarm clock', 'kite', 'wallet', 'paintbrush', 'suitcase', 'helmet', 'calculator', 'key',
    // Places
    'beach', 'airport', 'hospital', 'library', 'cinema', 'zoo', 'railway station', 'kitchen', 'desert', 'volcano',
    'swimming pool', 'school', 'temple', 'market', 'mountain', 'island', 'museum', 'gym', 'farm', 'space station',
    // Jobs and people
    'doctor', 'pilot', 'chef', 'teacher', 'firefighter', 'magician', 'astronaut', 'detective', 'farmer', 'dentist',
    'police officer', 'photographer', 'pirate', 'king', 'clown', 'cricketer', 'superhero', 'ghost', 'robot', 'wizard',
    // Actions
    'sneezing', 'dancing', 'swimming', 'snoring', 'juggling', 'brushing teeth', 'taking a selfie', 'cooking', 'skipping', 'yawning',
    'fishing', 'knitting', 'surfing', 'whistling', 'climbing', 'bowling', 'painting', 'texting', 'sleepwalking', 'clapping',
    // Everyday life
    'traffic jam', 'power cut', 'birthday party', 'wedding', 'rainbow', 'thunderstorm', 'homework', 'holiday', 'picnic', 'sunrise',
    'treasure', 'fireworks', 'snowman', 'roller coaster', 'hide and seek', 'campfire', 'haircut', 'tattoo', 'puzzle', 'magnet',
    'rocket', 'bicycle', 'submarine', 'helicopter', 'auto rickshaw', 'tractor', 'hot air balloon', 'skateboard', 'train', 'canoe',
  ],
  answers: [''],
};

/** Forehead packs, by GameDef deck.pack. */
export const FOREHEAD_PACKS: Record<string, Pack> = { 'forehead-mixed': mixed };
