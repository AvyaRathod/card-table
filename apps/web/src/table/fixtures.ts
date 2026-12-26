import type { CardId, GameDef, RedactedEvent, RulesView, Seat, SeatId, SetupStep, Snapshot, ViewCard, ZoneDef } from '@cardtable/schema';
import { bluff, kaaliTeeri, lastCardDef } from '@cardtable/templates';
import { rummy } from '../../../../packages/templates/test/sampleGame';

/** Teen Patti played blind: hands dealt face down even to their owner, who may only peek. Exercises hidden own cards + `look`. */
export const blindTeenPatti: GameDef = {
  schema: 1,
  id: 'teen-patti-blind',
  name: 'Teen Patti (blind)',
  players: { min: 3, max: 6 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'none', perms: { take: 'owner', look: 'owner' } },
  ],
  setup: [{ shuffle: 'deck' }, { deal: { from: 'deck', to: 'hand', count: 3 } }],
  turns: { order: 'clockwise', enforce: false },
  counters: [{ id: 'pot', owner: 'table', initial: 0 }, { id: 'chips', owner: 'each', initial: 100 }],
};

const up = (id: CardId): ViewCard => ({ id, faceUp: true });
const own = (id: CardId): ViewCard => ({ id, faceUp: false });
const hidden = (n: number): ViewCard[] => Array.from({ length: n }, () => ({ hidden: true }));
const seats = (...names: string[]): Seat[] => names.map((name, i) => ({ id: `s${i + 1}`, name, role: i === 1 ? 'gm' : 'player', plays: true })); // second seat is GM, so fixtures show a plain player's perms
const snap = (def: GameDef, s: Seat[], zones: Record<string, ViewCard[]>, turn: SeatId | null, seq = 0): Snapshot => ({
  def,
  seats: s,
  zones: Object.fromEntries(Object.entries(zones).map(([k, cards]) => [k, { cards }])),
  counters: {},
  turn,
  phase: 'playing',
  seq,
  undone: [],
});

const columns = [1, 2, 3, 4, 5, 6, 7].map((n) => `t${n}`);
/** A Klondike layout in free play (no rules): exercises the generic table's columns, runs and pile actions. The real Solitaire has its own screen. */
export const solitaire: GameDef = {
  schema: 1,
  id: 'klondike',
  name: 'Solitaire',
  players: { min: 1, max: 1 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'stock', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'top', put: 'any' } },
    { id: 'waste', owner: 'table', layout: 'stack', visibility: 'top', perms: { take: 'top', put: 'any' } },
    ...[1, 2, 3, 4].map((n): ZoneDef => ({ id: `f${n}`, owner: 'table', layout: 'stack', visibility: 'top', perms: { take: 'top', put: 'any' } })),
    ...columns.map((id): ZoneDef => ({ id, owner: 'table', layout: 'spread', visibility: 'none', perms: { take: 'any', put: 'any' } })),
  ],
  setup: [{ shuffle: 'stock' }, ...columns.flatMap((to, i): SetupStep[] => [...(i ? [{ move: { from: 'stock', to, count: i } }] : []), { move: { from: 'stock', to, count: 1, faceUp: true } }])],
  turns: { order: 'clockwise', enforce: false },
  counters: [],
};

export interface Fixture {
  name: string;
  def: GameDef;
  snapshot: Snapshot;
  viewer: SeatId;
  log: RedactedEvent[];
}

const rummySeats = seats('Ravi', 'Asha', 'Meera', 'Dev');
const rummyHand = ['AS#0', '5S#0', '9S#1', 'KH#0', '2H#0', '7H#1', '10D#0', 'JD#0', 'QD#1', '3C#0', '4C#0', '8C#0', 'JK#0'];

const bluffSeats = seats('Ravi', 'Asha', 'Meera', 'Dev', 'Kabir');
const bluffZones = {
  draw: [],
  centre: hidden(9),
  out: hidden(12),
  'hand@s1': ['2S#0', '2D#0', '6C#0', '9H#0', 'QS#0', 'QC#0', 'KD#0'].map(own),
  'hand@s2': hidden(8),
  'hand@s3': hidden(10),
  'hand@s4': hidden(9),
  'hand@s5': hidden(9),
};
const bluffRules = (v: Partial<RulesView>): RulesView => ({ phase: 'play', round: 1, dealer: 's5', dir: 1, trump: null, chosenSuit: null, prompt: null, claim: null, passes: [], winners: [], ...v });
// The claim is stamped at load time so /fixtures shows a running challenge countdown.
const loaded = Date.now();
const bluffLog: RedactedEvent[] = [
  { seq: 1, at: loaded, actor: 's5', kind: 'moved', from: { zone: 'hand', seat: 's5' }, to: { zone: 'centre' }, positions: [0, 1], cards: hidden(2) },
  { seq: 2, at: loaded, actor: 's5', kind: 'rules', view: bluffRules({ phase: 'window', claim: { seat: 's5', rank: 'K', count: 2 } }), action: { type: 'claim', count: 2, rank: 'K' } },
  { seq: 3, at: 0, actor: null, kind: 'turn', seat: 's1' },
];

const ktSeats = seats('Ravi', 'Asha', 'Meera', 'Dev', 'Kabir');
const ktHand = ['AS#0', '3S#0', '10S#0', 'KH#0', '9H#0', '5H#0', 'QD#0', '7D#0', 'JC#0', '4C#0'];
const ktAuction = { opening: 125, step: 5, max: 250, high: 165, bidder: 's2', passed: ['s4'], partnerCount: 2, partnerCards: [] as string[], partners: [] as string[] };
const ktZones = (trick: ViewCard[]) => ({
  draw: [],
  trick,
  'hand@s1': ktHand.map(own),
  ...Object.fromEntries(['s2', 's3', 's4', 's5'].map((s) => [`hand@${s}`, hidden(10 - (trick.length > 0 ? 1 : 0))])),
  ...Object.fromEntries(['s1', 's2', 's3', 's4', 's5'].map((s) => [`won@${s}`, []])),
});

export const fixtures: Fixture[] = [
  {
    name: 'Rummy',
    def: rummy,
    viewer: 's1',
    snapshot: snap(
      rummy,
      rummySeats,
      {
        draw: hidden(52),
        discard: [...hidden(3), up('7S#0')],
        'hand@s1': rummyHand.map(own),
        'hand@s2': hidden(10),
        'hand@s3': hidden(13),
        'hand@s4': hidden(14),
        'melds@s1': [],
        'melds@s2': ['4H#0', '5H#0', '6H#1'].map(up),
        'melds@s3': [],
        'melds@s4': [],
      },
      's4',
      4,
    ),
    log: [
      { seq: 1, at: 0, actor: null, kind: 'started', deckHash: 'x' },
      { seq: 2, at: 0, actor: 's2', kind: 'moved', from: { zone: 'hand', seat: 's2' }, to: { zone: 'melds', seat: 's2' }, positions: [0, 1, 2], cards: ['4H#0', '5H#0', '6H#1'].map(up) },
      { seq: 3, at: 0, actor: 's3', kind: 'moved', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, positions: [53], cards: hidden(1) },
      { seq: 4, at: 0, actor: null, kind: 'turn', seat: 's4' },
    ],
  },
  {
    name: 'Teen Patti',
    def: blindTeenPatti,
    viewer: 's1',
    snapshot: snap(blindTeenPatti, seats('Ravi', 'Asha', 'Meera'), { deck: hidden(43), 'hand@s1': hidden(3), 'hand@s2': hidden(3), 'hand@s3': hidden(3) }, 's1'),
    log: [],
  },
  {
    name: 'Bluff',
    def: bluff,
    viewer: 's1',
    snapshot: {
      ...snap(bluff, bluffSeats, bluffZones, 's1', 3),
      rules: bluffRules({ phase: 'play', claim: { seat: 's5', rank: 'K', count: 2 } }),
    },
    log: bluffLog,
  },
  {
    name: 'Solitaire',
    def: solitaire,
    viewer: 's1',
    snapshot: snap(
      solitaire,
      seats('You'),
      {
        stock: hidden(18),
        waste: [...hidden(3), up('8D#0')],
        f1: [up('AH#0')],
        f2: [],
        f3: [],
        f4: [],
        t1: [up('KS#0')],
        t2: [...hidden(1), up('9C#0')],
        t3: [...hidden(2), up('5H#0')],
        t4: [...hidden(3), up('JD#0'), up('10S#0')],
        t5: [...hidden(4), up('3S#0')],
        t6: [...hidden(5), up('QH#0')],
        t7: [...hidden(6), up('6C#0')],
      },
      null,
    ),
    log: [],
  },
  {
    name: 'Bluff: a claim',
    def: bluff,
    viewer: 's1',
    snapshot: { ...snap(bluff, bluffSeats, bluffZones, 's5', 2), rules: bluffRules({ phase: 'window', claim: { seat: 's5', rank: 'K', count: 2 }, passes: ['s2'] }) },
    log: bluffLog.slice(0, 2),
  },
  {
    // Biggest hand the table must fit: half a deck.
    name: 'Bluff: 26 cards',
    def: bluff,
    viewer: 's1',
    snapshot: {
      ...snap(bluff, seats('Ravi', 'Asha'), { draw: [], centre: [], out: [], 'hand@s1': (['S', 'H'] as const).flatMap((s) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => own(`${r}${s}#0`))), 'hand@s2': hidden(26) }, 's1'),
      rules: bluffRules({ phase: 'play' }),
    },
    log: [],
  },
  {
    // Asha called bluff on Kabir's "2 Kings": K♠ 4♦ were turned over, Kabir took the 11-card pile.
    name: 'Bluff: bluff called',
    def: bluff,
    viewer: 's3',
    snapshot: {
      ...snap(bluff, bluffSeats, { ...bluffZones, centre: [], 'hand@s5': hidden(20) }, 's1', 7),
      rules: bluffRules({ phase: 'play' }),
    },
    log: [
      ...bluffLog.slice(0, 2),
      { seq: 3, at: loaded, actor: null, kind: 'flipped', zone: { zone: 'centre' }, positions: [9, 10], cards: [up('KS#0'), up('4D#0')] },
      { seq: 4, at: loaded, actor: null, kind: 'flipped', zone: { zone: 'centre' }, positions: [9, 10], cards: hidden(2) },
      { seq: 5, at: loaded, actor: null, kind: 'moved', from: { zone: 'centre' }, to: { zone: 'hand', seat: 's5' }, positions: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], cards: hidden(11) },
      { seq: 6, at: loaded, actor: 's2', kind: 'rules', view: bluffRules({ phase: 'play' }), action: { type: 'challenge' } },
      { seq: 7, at: loaded, actor: null, kind: 'turn', seat: 's1' },
    ],
  },
  {
    // Play goes on until one player is left: Meera finished 1st, you (Ravi) 2nd; Kabir is playing now.
    name: 'Bluff: you finished',
    def: bluff,
    viewer: 's1',
    snapshot: {
      ...snap(bluff, bluffSeats, { ...bluffZones, 'hand@s1': [], 'hand@s3': [] }, 's5', 12),
      rules: bluffRules({ phase: 'play', claim: { seat: 's4', rank: '7', count: 1 }, winners: ['s3', 's1'] }),
    },
    log: [
      { seq: 10, at: loaded, actor: null, kind: 'turn', seat: 's2' },
      { seq: 11, at: loaded, actor: null, kind: 'rules', view: bluffRules({ phase: 'play', winners: ['s3', 's1'] }) },
      { seq: 12, at: loaded, actor: null, kind: 'turn', seat: 's5' },
    ],
  },
  {
    // The end: everyone but Dev emptied their hand. Dev is last.
    name: 'Bluff: game over',
    def: bluff,
    viewer: 's1',
    snapshot: {
      ...snap(bluff, bluffSeats, { ...bluffZones, centre: [], 'hand@s1': [], 'hand@s2': [], 'hand@s3': [], 'hand@s5': [], 'hand@s4': hidden(31) }, null, 20),
      phase: 'ended',
      rules: bluffRules({ phase: 'over', winners: ['s3', 's1', 's5', 's2'] }),
    },
    log: [{ seq: 20, at: loaded, actor: null, kind: 'rules', view: bluffRules({ phase: 'over', winners: ['s3', 's1', 's5', 's2'] }) }],
  },
  {
    // Asha holds the high bid (165), Dev passed; your turn to bid.
    name: 'Kaali Teeri: bidding',
    def: kaaliTeeri,
    viewer: 's1',
    snapshot: { ...snap(kaaliTeeri, ktSeats, ktZones([]), 's1', 5), rules: bluffRules({ phase: 'bid', dealer: 's5', auction: ktAuction }) },
    log: [],
  },
  {
    // Asha won at 165, trump ♥, partners A♥ and K♠; Meera revealed. Meera led 2♥; your turn. You took 25 so far.
    name: 'Kaali Teeri: play',
    def: kaaliTeeri,
    viewer: 's1',
    snapshot: {
      ...snap(kaaliTeeri, ktSeats, ktZones([up('2H#0')]), 's1', 30),
      counters: { 'points@s1': 25, 'points@s2': 40, 'points@s3': 30, 'points@s4': 0, 'points@s5': 10 },
      rules: bluffRules({ phase: 'play', trump: 'H', auction: { ...ktAuction, partnerCards: ['AH', 'KS'], partners: ['s3'] } }),
    },
    log: [],
  },
  ...lastCardFixtures(),
];

/** Last Card (colour deck): the moments with their own controls. */
function lastCardFixtures(): Fixture[] {
  const lcSeats = seats('Ravi', 'Asha', 'Meera');
  const mine = ['t3', 'r7', 'oS', 'p0', 'W', 'tD', 'o9'].map((c) => own(`${c}#0`));
  const zones = (top: string, extra: Record<string, ViewCard[]> = {}) => ({ draw: hidden(80), discard: [up('r2#1'), up(`${top}#1`)], 'hand@s1': mine, 'hand@s2': hidden(5), 'hand@s3': hidden(3), ...extra });
  const lc = (v: Parameters<typeof lastCardDef>[0], name: string, top: string, rules: Partial<RulesView>, turn: SeatId, log: RedactedEvent[] = [], extra?: Record<string, ViewCard[]>): Fixture => {
    const def = lastCardDef(v);
    return { name, def, viewer: 's1', snapshot: { ...snap(def, lcSeats, zones(top, extra), turn, 12), rules: bluffRules({ dealer: 's3', ...rules }) }, log };
  };
  const liarView = bluffRules({ phase: 'window', dealer: 's3', claim: { seat: 's2', rank: null, count: 1 } });
  return [
    lc('classic', 'Last Card: your turn', 't5', {}, 's1'),
    lc('classic', 'Last Card: pick a colour', 'W', { prompt: { kind: 'chooseSuit', seat: 's1' } }, 's1'),
    lc('classic', 'Last Card: Wild +4 on you', 'W4', { chosenSuit: 'C', drawStack: 4, stackChallenge: true }, 's1'),
    lc('seven-zero', 'Last Card: swap hands', 'r7', { prompt: { kind: 'swapHands', seat: 's1' } }, 's1'),
    lc('liar', 'Last Card: Liar?', 't5', { phase: 'window', claim: { seat: 's2', rank: null, count: 1 } }, 's2', [
      { seq: 12, at: loaded, actor: 's2', kind: 'rules', view: liarView, action: { type: 'claim', count: 1 } },
    ], { discard: [up('r2#1'), up('t5#1'), { hidden: true }] }),
  ];
}
