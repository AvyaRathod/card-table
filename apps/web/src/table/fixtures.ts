import type { CardId, GameDef, RedactedEvent, Seat, SeatId, Snapshot, ViewCard, ZoneDef } from '@cardtable/schema';

// shortcut: local copies of the four built-in games until @cardtable/templates (Lane F) lands; switch /play to that package at merge.
const hand: ZoneDef = { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: { take: 'owner', put: 'owner', reorder: 'owner' } };
const base: Pick<GameDef, 'schema' | 'setup' | 'turns' | 'counters'> = { schema: 1, setup: [], turns: { order: 'clockwise', enforce: false }, counters: [] };

export type TemplateKey = 'rummy' | 'teenpatti' | 'bluff' | 'solitaire';

export const templates: Record<TemplateKey, GameDef> = {
  rummy: {
    ...base,
    id: 'rummy-13',
    name: '13-card Rummy',
    players: { min: 2, max: 6 },
    deck: { base: 'standard52', copies: 2, jokers: 2 },
    zones: [
      { id: 'draw', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'top', put: 'gm', shuffle: 'gm' } },
      { id: 'discard', owner: 'table', layout: 'stack', visibility: 'top', perms: { take: 'top', put: 'any' } },
      hand,
      { id: 'melds', owner: 'each', layout: 'spread', visibility: 'all', perms: { put: 'owner' } },
    ],
    setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }, { move: { from: 'draw', to: 'discard', count: 1, faceUp: true } }],
    counters: [{ id: 'points', owner: 'each', initial: 0 }],
  },
  teenpatti: {
    ...base,
    id: 'teen-patti',
    name: 'Teen Patti',
    players: { min: 3, max: 6 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      { id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
      { id: 'hand', owner: 'each', layout: 'fan', visibility: 'none', perms: { take: 'owner', look: 'owner' } },
    ],
    setup: [{ shuffle: 'deck' }, { deal: { from: 'deck', to: 'hand', count: 3 } }],
    counters: [{ id: 'pot', owner: 'table', initial: 0 }, { id: 'chips', owner: 'each', initial: 100 }],
  },
  bluff: {
    ...base,
    id: 'bluff',
    name: 'Bluff',
    players: { min: 3, max: 8 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      { id: 'centre', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'any', put: 'any' } },
      hand,
    ],
    setup: [{ shuffle: 'centre' }, { deal: { from: 'centre', to: 'hand', count: 7 } }],
  },
  solitaire: {
    ...base,
    id: 'solitaire',
    name: 'Solitaire',
    players: { min: 1, max: 1 },
    deck: { base: 'standard52', copies: 1, jokers: 0 },
    zones: [
      { id: 'stock', owner: 'table', layout: 'stack', visibility: 'none', perms: { take: 'any', put: 'any', shuffle: 'any' } },
      { id: 'waste', owner: 'table', layout: 'stack', visibility: 'top', perms: { take: 'top', put: 'any' } },
      ...[1, 2, 3, 4].map((i): ZoneDef => ({ id: `f${i}`, owner: 'table', layout: 'stack', visibility: 'top', perms: { take: 'top', put: 'any' } })),
      ...[1, 2, 3, 4, 5, 6, 7].map((i): ZoneDef => ({ id: `t${i}`, owner: 'table', layout: 'spread', visibility: 'none', perms: { take: 'any', put: 'any' } })),
    ],
    setup: [{ shuffle: 'stock' }],
  },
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

export interface Fixture {
  name: string;
  def: GameDef;
  snapshot: Snapshot;
  viewer: SeatId;
  log: RedactedEvent[];
}

const rummySeats = seats('Ravi', 'Asha', 'Meera', 'Dev');
const rummyHand = ['AS#0', '5S#0', '9S#1', 'KH#0', '2H#0', '7H#1', '10D#0', 'JD#0', 'QD#1', '3C#0', '4C#0', '8C#0', 'JK#0'];

export const fixtures: Fixture[] = [
  {
    name: 'Rummy',
    def: templates.rummy,
    viewer: 's1',
    snapshot: snap(
      templates.rummy,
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
    def: templates.teenpatti,
    viewer: 's1',
    snapshot: snap(templates.teenpatti, seats('Ravi', 'Asha', 'Meera'), { deck: hidden(43), 'hand@s1': hidden(3), 'hand@s2': hidden(3), 'hand@s3': hidden(3) }, 's1'),
    log: [],
  },
  {
    name: 'Bluff',
    def: templates.bluff,
    viewer: 's1',
    snapshot: snap(
      templates.bluff,
      seats('Ravi', 'Asha', 'Meera', 'Dev', 'Kabir'),
      {
        centre: hidden(9),
        'hand@s1': ['2S#0', '2D#0', '6C#0', '9H#0', 'QS#0', 'QC#0', 'KD#0'].map(own),
        'hand@s2': hidden(8),
        'hand@s3': hidden(10),
        'hand@s4': hidden(9),
        'hand@s5': hidden(9),
      },
      's1',
      1,
    ),
    log: [{ seq: 1, at: 0, actor: 's5', kind: 'moved', from: { zone: 'hand', seat: 's5' }, to: { zone: 'centre' }, positions: [0, 1], cards: hidden(2) }],
  },
  {
    name: 'Solitaire',
    def: templates.solitaire,
    viewer: 's1',
    snapshot: snap(
      templates.solitaire,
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
];
