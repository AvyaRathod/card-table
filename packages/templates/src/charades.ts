import type { Pack } from './packs';

// Charades: things anyone can act out without words (actions, jobs, animals, sports, everyday scenes). Generic phrases
// only, no film or song titles. `answers` is unused (the text deck needs one card).

const mixed: Pack = {
  name: 'Charades: Mixed',
  prompts: [
    // Actions
    'brushing teeth', 'riding a bicycle', 'flying a kite', 'climbing a ladder', 'swimming', 'taking a selfie', 'washing clothes',
    'cooking pasta', 'sneezing', 'yawning', 'skipping rope', 'tying shoelaces', 'blowing up a balloon', 'walking a dog',
    'changing a light bulb', 'ironing a shirt', 'painting a wall', 'reading a newspaper', 'eating spaghetti', 'driving a car',
    'catching a bus', 'carrying a heavy box', 'planting a tree', 'putting on make-up', 'texting while walking', 'opening a jar',
    'making chapati', 'getting a haircut', 'stepping on a lego', 'walking on ice',
    // Jobs
    'doctor', 'firefighter', 'pilot', 'chef', 'magician', 'dentist', 'photographer', 'traffic police', 'waiter', 'teacher',
    'astronaut', 'farmer', 'tailor', 'lifeguard', 'barber', 'auto driver', 'news reader', 'orchestra conductor', 'mime artist', 'plumber',
    // Animals
    'monkey', 'elephant', 'penguin', 'kangaroo', 'snake', 'chicken', 'cat', 'frog', 'crab', 'gorilla',
    'peacock', 'bee', 'horse', 'giraffe', 'shark', 'owl', 'rabbit', 'crocodile', 'butterfly', 'dog chasing its tail',
    // Sports and games
    'cricket', 'football', 'tennis', 'boxing', 'yoga', 'weightlifting', 'bowling', 'golf', 'kabaddi', 'surfing',
    'skiing', 'archery', 'table tennis', 'basketball', 'fishing', 'carrom', 'hide and seek', 'musical chairs', 'tug of war', 'karate',
    // Scenes and feelings
    'stuck in traffic', 'first day at school', 'birthday party', 'wedding dance', 'scary movie', 'job interview', 'rainy day',
    'lost luggage', 'power cut', 'roller coaster', 'haunted house', 'falling asleep in class', 'winning the lottery',
    'missing the train', 'blind date', 'surprise party', 'stage fright', 'sunburn', 'brain freeze', 'running late',
  ],
  answers: [''],
};

/** Charades packs, by GameDef deck.pack. */
export const CHARADES_PACKS: Record<string, Pack> = { 'charades-mixed': mixed };
