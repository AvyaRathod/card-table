/** The Land Grab decks (our own streets, names and words; rules and counts in docs/board-and-property-games.md). */

export type LandEdition = 'classic' | 'cutthroat';
export const LAND_COLOURS = {
  clay: { set: 'Old Town', value: 1, rents: [1, 2], streets: ['Cobbler Lane', 'Lantern Row'] },
  sky: { set: 'Harbour', value: 1, rents: [1, 2, 3], streets: ['Gull Wharf', 'Rope Walk', 'Tide Street'] },
  pink: { set: 'Garden Quarter', value: 2, rents: [1, 2, 4], streets: ['Peony Walk', 'Orchard Close', 'Rosewater Lane'] },
  orange: { set: 'Market', value: 2, rents: [1, 3, 5], streets: ['Saffron Street', 'Spice Yard', 'Tangerine Court'] },
  red: { set: 'Theatre Row', value: 3, rents: [2, 3, 6], streets: ['Curtain Road', 'Encore Street', 'Velvet Row'] },
  yellow: { set: 'Sunside', value: 3, rents: [2, 4, 6], streets: ['Marigold Avenue', 'Honey Hill', 'Daybreak Drive'] },
  green: { set: 'Parkside', value: 4, rents: [2, 4, 7], streets: ['Fern Hill', 'Willow Crescent', 'Banyan Avenue'] },
  blue: { set: 'Skyline', value: 4, rents: [3, 8], streets: ['Cloud Plaza', 'Summit Tower'] },
  tram: { set: 'Tram Lines', value: 2, rents: [1, 2, 3, 4], streets: ['North Line', 'South Line', 'East Line', 'West Line'] },
  works: { set: 'City Works', value: 2, rents: [1, 2], streets: ['Wind Farm', 'Reservoir'] },
} as const;
export type LandColour = keyof typeof LAND_COLOURS;
export const LAND_COLOUR_IDS = Object.keys(LAND_COLOURS) as [LandColour, ...LandColour[]];

const ACTIONS = {
  no: { name: 'No Way!', value: 4, text: 'Cancel an action aimed at you. Keep it until you need it.' },
  takeover: { name: 'Takeover', value: 5, text: 'Take a full set from one player, buildings too.' },
  snatch: { name: 'Snatch', value: 3, text: 'Take one street that is not in a full set.' },
  swap: { name: 'Swap', value: 3, text: 'Trade one street each. Not from full sets.' },
  payup: { name: 'Pay Up', value: 3, text: 'One player pays you 5.' },
  treat: { name: 'My Treat Day', value: 2, text: 'Every other player pays you 2.' },
  double: { name: 'Double Up', value: 1, text: 'Play it with a rent card to double the rent.' },
  floor: { name: 'Floor', value: 3, text: 'Build on a full set: rent +3.' },
  tower: { name: 'Tower', value: 4, text: 'Build on a full set with a Floor: rent +4.' },
  fresh: { name: 'Fresh Cards', value: 1, text: 'Draw 2 cards.' },
  callin: { name: 'Call It In', value: 3, text: 'Take an IOU from one player.' },
  encore: { name: 'Encore', value: 1, text: 'Ends your turn, then you take another.' },
  bankraid: { name: 'Bank Raid', value: 4, text: 'Take one card from every player’s bank.' },
  streetraid: { name: 'Street Raid', value: 5, text: 'Take one street from every player.' },
  fullhand: { name: 'Full Hand', value: 1, text: 'Draw until you hold 7 cards.' },
  eviction: { name: 'Eviction', value: 5, text: 'One player keeps one street and gives the rest to others.' },
  kiosk: { name: 'Kiosk', value: 3, text: 'Build on any of your colours: rent +5.' },
  sweep: { name: 'Clean Sweep', value: 5, text: 'Take every street of one colour from everyone.' },
  audit: { name: 'Audit', value: 4, text: 'One player keeps one bank card and gives the rest to others.' },
  shakedown: { name: 'Shakedown', value: 3, text: 'Take all the money, streets or actions in one hand.' },
  bankswap: { name: 'Bank Swap', value: 3, text: 'Trade banks with one player.' },
  bigbill: { name: 'Big Bill', value: 4, text: 'One player pays you 10.' },
} as const;
export type LandAct = keyof typeof ACTIONS;

/** `text` = what the card does. A rent card with `one` charges one player, else everyone else; `mult` 2 = double rent. */
export type LandFace = { name: string; value: number; text: string } & (
  | { kind: 'money' }
  | { kind: 'street'; colours: readonly [LandColour] }
  | { kind: 'wild'; colours: readonly LandColour[] }
  | { kind: 'rent'; colours: readonly LandColour[]; mult: 1 | 2; one: boolean }
  | { kind: 'action'; act: LandAct }
);

const FACES = new Map<string, LandFace>();
/** Adds a face and gives back its deck entry. */
const card = (code: string, n: number, face: LandFace): [string, number] => {
  FACES.set(code, face);
  return [code, n];
};
const setsOf = (cs: readonly LandColour[]) => cs.map((c) => LAND_COLOURS[c].set).join(' or ');
const money = (counts: Record<number, number>) => Object.entries(counts).map(([v, n]) => card(`Lm${v}`, n, { kind: 'money', name: `Money ${v}`, value: Number(v), text: 'Goes in your bank.' }));
const wild = (value: number, n: number, ...colours: LandColour[]) => card(`Lw${colours.join('')}`, n, { kind: 'wild', name: 'Wild street', value, colours, text: `Counts as ${setsOf(colours)}. Move it on your turn.` });
const rent = (code: string, n: number, value: number, colours: readonly LandColour[], mult: 1 | 2, one = false) =>
  card(code, n, { kind: 'rent', name: mult === 2 ? 'Double Rent' : 'Rent', value, colours, mult, one, text: `${one ? 'One player pays' : 'Everyone pays'} you ${mult === 2 ? 'double ' : ''}rent for ${colours.length > 2 ? 'any colour' : setsOf(colours)}.` });
const act = (id: LandAct, n: number) => card(`L${id}`, n, { kind: 'action', act: id, ...ACTIONS[id] });

const STREETS = LAND_COLOUR_IDS.flatMap((c) => LAND_COLOURS[c].streets.map((name, i) => card(`L${c}${i + 1}`, 1, { kind: 'street', name, value: LAND_COLOURS[c].value, colours: [c], text: LAND_COLOURS[c].set })));
const WILDS = [
  wild(1, 1, 'clay', 'sky'),
  wild(4, 1, 'sky', 'tram'),
  wild(2, 2, 'pink', 'orange'),
  wild(3, 2, 'red', 'yellow'),
  wild(4, 1, 'green', 'blue'),
  wild(4, 1, 'green', 'tram'),
  wild(2, 1, 'tram', 'works'),
  card('Lwany', 2, { kind: 'wild', name: 'Any-colour wild', value: 0, colours: LAND_COLOUR_IDS, text: 'Counts as any colour. Can’t be used to pay.' }),
];
const PAIRS: readonly (readonly [LandColour, LandColour])[] = [['clay', 'sky'], ['pink', 'orange'], ['red', 'yellow'], ['green', 'blue'], ['tram', 'works']];

/** Each edition's deck: card code → copies. A card's id is `<code>#<copy>`. */
export const LAND_DECKS: Record<LandEdition, readonly (readonly [string, number])[]> = {
  classic: [
    ...money({ 1: 6, 2: 5, 3: 3, 4: 3, 5: 2, 10: 1 }),
    ...STREETS,
    ...WILDS,
    ...PAIRS.map((p) => rent(`Lr${p.join('')}`, 2, 1, p, 1)),
    rent('Lrone', 3, 3, LAND_COLOUR_IDS, 1, true),
    ...([['fresh', 10], ['takeover', 2], ['snatch', 3], ['swap', 3], ['no', 3], ['payup', 3], ['treat', 3], ['double', 2], ['floor', 3], ['tower', 2]] as const).map(([a, n]) => act(a, n)),
  ],
  cutthroat: [
    ...money({ 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 10: 2, 15: 1 }),
    ...STREETS,
    ...WILDS,
    ...PAIRS.flatMap((p) => [rent(`Lr${p.join('')}`, 1, 1, p, 1), rent(`Ld${p.join('')}`, 1, 2, p, 2)]),
    rent('Lrall', 3, 3, LAND_COLOUR_IDS, 1),
    rent('Ldall', 3, 4, LAND_COLOUR_IDS, 2),
    ...([['takeover', 3], ['callin', 3], ['encore', 3], ['bankraid', 3], ['no', 5], ['streetraid', 3], ['fullhand', 4], ['eviction', 2], ['kiosk', 3], ['sweep', 3], ['audit', 2], ['shakedown', 3], ['bankswap', 2], ['bigbill', 3]] as const).map(([a, n]) => act(a, n)),
  ],
};

/** A Land Grab card's face; throws on any other card. */
export function landFace(id: string): LandFace {
  const f = FACES.get(id.split('#')[0]!);
  if (!f) throw new Error(`not a Land Grab card: ${id}`);
  return f;
}
/** The wild that can be any colour: worth nothing, and no set or rent on its own. */
export const isAnyWild = (id: string) => id.startsWith('Lwany#');
