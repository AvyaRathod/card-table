import { type CardId, type Event, LAND_COLOURS, LAND_COLOUR_IDS, type LandAct, type LandAsk, type LandColour, type LandFace, type LandSet, type RulesIntent, type RulesView, type SeatId, isAnyWild, landFace } from '@cardtable/schema';
import { type LandPlaced, type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- land (Land Grab): bank money, lay streets, play actions; three full sets of different colours win ----
// Rules and decks: docs/board-and-property-games.md. Every card lives in the rules state; the zone is only shuffled.

const DECK = 'deck';
/** Cards a turn may play, cards a hand may keep at its end, sets to win, IOUs each player has (Cut Throat). */
export const LAND_PLAYS = 3;
export const LAND_HAND = 7;
export const LAND_SETS = 3;
export const IOUS = 3;
const DEAL = 5;
const NEWS_KEEP = 12;
/** What a building adds to its set's rent. */
const BUILDS: Partial<Record<LandAct, number>> = { floor: 3, tower: 4, kiosk: 5 };

type Land = NonNullable<RulesState['land']>;
type Intent = Extract<RulesIntent, { type: 'land' }>;
type News = Land['news'][number];

export const landValue = (id: CardId) => landFace(id).value;
const actOf = (id: CardId): LandAct | null => {
  const f = landFace(id);
  return f.kind === 'action' ? f.act : null;
};
const isStreet = (f: LandFace): f is Extract<LandFace, { kind: 'street' | 'wild' }> => f.kind === 'street' || f.kind === 'wild';
const sum = (ids: readonly CardId[]) => ids.reduce((n, id) => n + landValue(id), 0);

/** A player's streets as sets: each colour fills one set, then starts another. Buildings with no set to stand on come back as `loose`. */
function setsOf(streets: readonly LandPlaced[], builds: readonly LandPlaced[]): { sets: LandSet[]; loose: CardId[] } {
  const sets: LandSet[] = [];
  const loose: CardId[] = [];
  for (const colour of LAND_COLOUR_IDS) {
    const size = LAND_COLOURS[colour].rents.length;
    // Named streets first, so an any-colour wild never keeps them from filling a set.
    const cards = streets.filter((s) => s.colour === colour).map((s) => s.card).sort((a, b) => Number(isAnyWild(a)) - Number(isAnyWild(b)));
    const mine: LandSet[] = [];
    for (let i = 0; i < cards.length; i += size) {
      const part = cards.slice(i, i + size);
      mine.push({ colour, cards: part, builds: [], full: part.length === size && !part.every(isAnyWild) });
    }
    // Floors before Towers: a Tower needs one.
    const waiting = builds.filter((b) => b.colour === colour).map((b) => b.card).sort((a, b) => Number(actOf(a) === 'tower') - Number(actOf(b) === 'tower'));
    for (const b of waiting) {
      const on = mine.find((s) => stands(s, actOf(b)!));
      if (on) on.builds.push(b);
      else loose.push(b);
    }
    sets.push(...mine);
  }
  return { sets, loose };
}

/** Whether this building can go on that set now. */
function stands(s: LandSet, build: LandAct): boolean {
  const on = s.builds.map(actOf);
  if (on.includes(build)) return false;
  if (build === 'kiosk') return true;
  return s.full && s.colour !== 'tram' && s.colour !== 'works' && (build === 'floor' || on.includes('floor'));
}

/** Rent a set earns: by its cards, plus its buildings. Any-colour wilds alone earn nothing. */
const setRent = (s: LandSet) => (s.cards.every(isAnyWild) ? 0 : LAND_COLOURS[s.colour].rents[s.cards.length - 1]! + s.builds.reduce((n, b) => n + BUILDS[actOf(b)!]!, 0));
/** What `colour` earns: the best set of it. */
export const landRent = (sets: readonly LandSet[], colour: LandColour) => Math.max(0, ...sets.filter((s) => s.colour === colour).map(setRent));

/** The smallest total of `cards` that reaches `due` (all of them when they fall short). */
function cheapest(cards: readonly CardId[], due: number): CardId[] {
  if (sum(cards) <= due) return [...cards];
  const best = new Map<number, CardId[]>([[0, []]]);
  for (const c of cards)
    for (const [n, used] of [...best]) {
      const total = n + landValue(c);
      if (n < due && !best.has(total)) best.set(total, [...used, c]);
    }
  return best.get(Math.min(...[...best.keys()].filter((n) => n >= due)))!;
}

/** What to pay `due` with: the bank first, then the cheapest buildings and streets. Any-colour wilds can't pay. */
export function landPayment(table: { bank: readonly CardId[]; sets: readonly LandSet[] }, due: number): CardId[] {
  if (sum(table.bank) >= due) return cheapest(table.bank, due);
  const rest = table.sets.flatMap((s) => [...s.builds, ...s.cards]).filter((c) => landValue(c) > 0);
  return [...table.bank, ...cheapest(rest, due - sum(table.bank))];
}

const tableOf = (g: Land, s: SeatId) => ({ bank: g.banks[s]!, sets: setsOf(g.streets[s]!, g.builds[s]!).sets });
const payable = (g: Land, s: SeatId) => [...g.banks[s]!, ...[...g.streets[s]!, ...g.builds[s]!].map((x) => x.card)].filter((c) => landValue(c) > 0);
const inFull = (g: Land, s: SeatId, id: CardId) => tableOf(g, s).sets.some((x) => x.full && x.cards.includes(id));
const others = (g: Land, s: SeatId) => {
  const i = g.order.indexOf(s);
  return [...g.order.slice(i + 1), ...g.order.slice(0, i)];
};
const iousOut = (g: Land, s: SeatId) => g.owes.filter((o) => o.from === s).length;

function news(g: Land, what: News['what'], seat: SeatId, more: Omit<News, 'n' | 'seat' | 'what'> = {}) {
  g.news = [...g.news, { n: (g.news.at(-1)?.n ?? 0) + 1, seat, what, ...more }].slice(-NEWS_KEEP);
}

const drop = <T,>(list: T[], at: number): T | undefined => (at < 0 ? undefined : list.splice(at, 1)[0]);

/** Moves one card from in front of `from` to in front of `to`: money stays money, a street keeps its colour. */
function hand(g: Land, from: SeatId, to: SeatId, id: CardId) {
  const cash = drop(g.banks[from]!, g.banks[from]!.indexOf(id));
  if (cash) return void g.banks[to]!.push(cash);
  for (const pile of [g.streets, g.builds]) {
    const at = pile[from]!.findIndex((x) => x.card === id);
    if (at < 0) continue;
    pile[to]!.push(drop(pile[from]!, at)!);
    return;
  }
}

/** After streets have moved: a building whose last street went follows it to `to`; one with no set to stand on goes to its owner's bank. */
function tidy(g: Land, from?: SeatId, to?: SeatId) {
  if (from && to)
    for (const b of [...g.builds[from]!])
      if (!g.streets[from]!.some((s) => s.colour === b.colour) && g.streets[to]!.some((s) => s.colour === b.colour)) hand(g, from, to, b.card);
  for (const s of g.order) {
    const { loose } = setsOf(g.streets[s]!, g.builds[s]!);
    g.builds[s] = g.builds[s]!.filter((b) => !loose.includes(b.card));
    g.banks[s]!.push(...loose);
  }
}

// ---- drawing ----

/** Asks for one more shuffle: its order is kept as the next new stock's, so running out never waits for one. */
const askShuffle = (run: Run) => emit(run, { type: 'shuffle', zone: { zone: DECK } });

function draw(run: Run, seat: SeatId, n: number) {
  const g = run.rs.land!;
  for (let i = 0; i < n; i++) {
    if (!g.draw.length && g.pile.length) {
      const back = new Set(g.pile);
      g.draw = g.spare.filter((c) => back.has(c));
      g.pile = [];
      askShuffle(run);
      run.log.push('the stock ran out: the discard pile is shuffled into a new one');
    }
    const card = g.draw.pop();
    if (!card) return;
    g.hands[seat]!.push(card);
  }
}

// ---- turns ----

const fullColours = (g: Land, s: SeatId) => new Set(tableOf(g, s).sets.filter((x) => x.full).map((x) => x.colour)).size;

function finish(run: Run, winner: SeatId) {
  const g = run.rs.land!;
  Object.assign(g, { step: 'over', turn: null, asks: [], gift: null, plays: 0 });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function giveTurn(run: Run, seat: SeatId) {
  const g = run.rs.land!;
  Object.assign(g, { turn: seat, turns: g.turns + 1, plays: LAND_PLAYS, ending: false, again: false });
  draw(run, seat, g.hands[seat]!.length ? 2 : DEAL);
  run.giveTurn(seat);
  proceed(run);
}

/** What happens next, after anything changed: a win, an answer still due, an IOU to settle, the end of the turn, or more plays. */
function proceed(run: Run) {
  const g = run.rs.land!;
  if (g.step === 'over' || !g.turn) return;
  const winner = (g.edition === 'cutthroat' ? [g.turn, ...others(g, g.turn)] : [g.turn]).find((s) => fullColours(g, s) >= LAND_SETS);
  // A win waits for the cards still being fought over.
  if (winner && !g.asks.length) return finish(run, winner);
  const left = g.hands[g.turn]!.length;
  if (g.asks.length) g.step = 'respond';
  else if (g.gift) g.step = 'gift';
  else if (g.ending && left > LAND_HAND) g.step = 'discard';
  else if (g.ending) giveTurn(run, g.again ? g.turn : others(g, g.turn)[0]!);
  else g.step = iousOut(g, g.turn) && left && g.plays ? 'settle' : 'play';
}

// ---- actions ----

/** Opens an answer for each target. Money asked of someone with nothing to pay it (and no IOU to give) is dropped here. */
function ask(g: Land, by: SeatId, card: CardId, asks: ({ seat: SeatId } & Partial<LandAsk> & Pick<LandAsk, 'kind'>)[]) {
  for (const a of asks) {
    if (a.kind === 'pay' && !payable(g, a.seat).length && (g.edition === 'classic' || iousOut(g, a.seat) >= IOUS)) news(g, 'nothing', a.seat, { to: by });
    else g.asks.push({ ...a, by, wait: a.seat, blocked: false, card });
  }
}

/** Plays `card` for `seat` (from the hand, or a gift): null = done, else why not. `used` = plays it cost. */
function play(g: Land, run: Run, seat: SeatId, ri: Intent, card: CardId, gift: boolean): string | { used: number } {
  const f = landFace(card);
  const to = ri.seat;
  const foes = others(g, seat);
  const isFoe = (s: SeatId | undefined): s is SeatId => !!s && foes.includes(s);
  const done = { used: 1 };
  /** Every check passed: the card leaves the hand and, unless it stays in front of someone, goes on the discard pile. */
  const use = (keep = false) => {
    if (gift) g.gift = null;
    else drop(g.hands[seat]!, g.hands[seat]!.indexOf(card));
    if (!keep) g.pile.push(card);
    if (!keep) news(g, 'play', seat, { card, ...(isFoe(to) ? { to } : {}) });
  };

  if (ri.act === 'bank' || f.kind === 'money') {
    if (isStreet(f)) return 'streets can’t go in the bank';
    use(true);
    g.banks[seat]!.push(card);
    news(g, 'bank', seat, { card });
    return done;
  }
  if (isStreet(f)) {
    const colour = f.kind === 'street' ? f.colours[0] : ri.colour;
    if (!colour || !f.colours.includes(colour)) return 'pick its colour';
    use(true);
    g.streets[seat]!.push({ card, colour });
    tidy(g);
    news(g, 'street', seat, { card });
    return done;
  }
  if (f.kind === 'rent') {
    if (!ri.colour || !f.colours.includes(ri.colour)) return 'pick a colour';
    const rent = landRent(tableOf(g, seat).sets, ri.colour);
    if (!rent) return 'you have no streets of that colour';
    if (f.one && !isFoe(to)) return 'pick a player';
    const doubles = [...new Set(ri.cards ?? [])];
    if (doubles.some((c) => actOf(c) !== 'double' || !g.hands[seat]!.includes(c))) return 'only a Double Up goes with a rent card';
    if (doubles.length + 1 > g.plays) return 'not enough plays left';
    use();
    for (const c of doubles) g.pile.push(drop(g.hands[seat]!, g.hands[seat]!.indexOf(c))!);
    const due = rent * f.mult * 2 ** doubles.length;
    ask(g, seat, card, (f.one ? [to!] : foes).map((s) => ({ seat: s, kind: 'pay', due })));
    return { used: 1 + doubles.length };
  }

  const act = f.act;
  /** One action on one player. */
  const at = (kind: LandAsk['kind'], more: Partial<LandAsk> = {}) => {
    use();
    ask(g, seat, card, [{ seat: more.seat ?? to!, kind, ...more }]);
    return done;
  };
  /** Whose street is this? */
  const ownerOf = (id: CardId | undefined) => foes.find((s) => g.streets[s]!.some((x) => x.card === id));
  switch (act) {
    case 'no':
      return 'keep it for when someone plays an action against you';
    case 'double':
      return 'play it together with a rent card';
    case 'fresh':
    case 'fullhand':
      if (act === 'fullhand' && g.hands[seat]!.length - (gift ? 0 : 1) >= LAND_HAND) return 'your hand is already full';
      use();
      draw(run, seat, act === 'fresh' ? 2 : LAND_HAND - g.hands[seat]!.length);
      return done;
    case 'encore':
      if (gift) return 'this one can only go in your bank';
      use();
      Object.assign(g, { ending: true, again: true });
      return done;
    case 'floor':
    case 'tower':
    case 'kiosk':
      if (gift) return 'this one can only go in your bank';
      if (!ri.colour || !tableOf(g, seat).sets.some((s) => s.colour === ri.colour && stands(s, act)))
        return act === 'kiosk' ? 'pick a colour of yours without a Kiosk' : act === 'floor' ? 'pick a full set without a Floor (not trams or works)' : 'pick a full set with a Floor';
      use(true);
      g.builds[seat]!.push({ card, colour: ri.colour });
      news(g, 'street', seat, { card });
      return done;
    case 'takeover': {
      const owner = ownerOf(ri.take);
      const set = owner && tableOf(g, owner).sets.find((s) => s.full && s.cards.includes(ri.take!));
      return set ? at('take', { seat: owner, cards: [...set.cards, ...set.builds] }) : 'pick a full set';
    }
    case 'snatch':
    case 'swap': {
      const owner = ownerOf(ri.take);
      if (!owner || inFull(g, owner, ri.take!)) return 'pick a street that is not in a full set';
      if (act === 'snatch') return at('take', { seat: owner, cards: [ri.take!] });
      if (!g.streets[seat]!.some((x) => x.card === ri.give) || inFull(g, seat, ri.give!)) return 'pick one of your streets to give, not from a full set';
      return at('swap', { seat: owner, cards: [ri.take!], give: ri.give! });
    }
    case 'payup':
    case 'bigbill':
      return isFoe(to) ? at('pay', { due: act === 'payup' ? 5 : 10 }) : 'pick a player';
    case 'treat':
      use();
      ask(g, seat, card, foes.map((s) => ({ seat: s, kind: 'pay', due: 2 })));
      return done;
    case 'callin':
      if (!isFoe(to)) return 'pick a player';
      return iousOut(g, to) < IOUS ? at('iou') : 'all their IOUs are out';
    case 'bankraid':
    case 'streetraid': {
      const pool = (s: SeatId) => (act === 'bankraid' ? g.banks[s]! : g.streets[s]!.map((x) => x.card));
      const from = foes.filter((s) => pool(s).length);
      if (!from.length) return act === 'bankraid' ? 'every bank is empty' : 'nobody has a street';
      if (from.some((s) => !pool(s).includes(ri.picks?.[s] ?? ''))) return 'pick one card from every player';
      use();
      ask(g, seat, card, from.map((s) => ({ seat: s, kind: 'take', cards: [ri.picks![s]!] })));
      return done;
    }
    case 'sweep': {
      const { colour } = ri;
      if (!colour) return 'pick a colour';
      const hits = foes.map((s) => ({ seat: s, kind: 'take' as const, cards: g.streets[s]!.filter((x) => x.colour === colour || (landFace(x.card) as { colours: readonly LandColour[] }).colours.includes(colour)).map((x) => x.card) })).filter((h) => h.cards.length);
      if (!hits.length) return 'nobody has a street of that colour';
      use();
      ask(g, seat, card, hits);
      return done;
    }
    case 'audit':
    case 'eviction':
      if (!isFoe(to)) return 'pick a player';
      if ((act === 'audit' ? g.banks : g.streets)[to]!.length < 2) return 'they have nothing to give away';
      return at(act === 'audit' ? 'shareBank' : 'shareStreets');
    case 'shakedown':
      if (!isFoe(to) || !ri.want) return 'pick a player and what to take';
      return g.hands[to]!.length ? at('hand', { want: ri.want }) : 'their hand is empty';
    case 'bankswap':
      if (!isFoe(to)) return 'pick a player';
      return g.banks[seat]!.length ? at('banks') : 'your own bank is empty';
  }
}

/** The target gives way: the action happens. */
function comply(g: Land, a: LandAsk) {
  const { seat, by } = a;
  switch (a.kind) {
    case 'take':
    case 'swap':
      for (const c of a.cards!) hand(g, seat, by, c);
      if (a.give) hand(g, by, seat, a.give);
      tidy(g, seat, by);
      if (a.give) tidy(g, by, seat);
      news(g, a.give ? 'swapped' : 'took', by, { to: seat, card: a.cards![0]!, amount: a.cards!.length });
      return;
    case 'hand': {
      const wanted = g.hands[seat]!.filter((c) => {
        const f = landFace(c);
        return (f.kind === 'money' ? 'money' : isStreet(f) ? 'streets' : 'actions') === a.want;
      });
      g.hands[seat] = g.hands[seat]!.filter((c) => !wanted.includes(c));
      g.hands[by]!.push(...wanted);
      news(g, 'took', by, { to: seat, amount: wanted.length });
      return;
    }
    case 'banks':
      [g.banks[seat], g.banks[by]] = [g.banks[by]!, g.banks[seat]!];
      news(g, 'swapped', by, { to: seat });
      return;
    case 'iou':
      g.owes.push({ from: seat, to: by });
      news(g, 'iou', seat, { to: by });
  }
}

/** Pays `a` with `cards`: at least what is due, or everything that can pay. */
function pay(g: Land, a: LandAsk, picked: readonly CardId[]): string | null {
  const cards = [...new Set(picked)];
  const all = payable(g, a.seat);
  if (cards.some((c) => !all.includes(c))) return 'pay with your bank, streets or buildings';
  const total = sum(cards);
  if (total < a.due! && cards.length < all.length) return `that is ${total}: you owe ${a.due}`;
  for (const c of cards) hand(g, a.seat, a.by, c);
  tidy(g, a.seat, a.by);
  if (cards.length) news(g, 'paid', a.seat, { to: a.by, amount: total });
  if (total < a.due! && g.edition === 'cutthroat' && iousOut(g, a.seat) < IOUS) {
    g.owes.push({ from: a.seat, to: a.by });
    news(g, 'iou', a.seat, { to: a.by });
  }
  return null;
}

/** Audit or Eviction: keep one card, give each of the others to a player of your choice. */
function share(g: Land, a: LandAsk, keep: CardId | undefined, picks: Record<string, string>): string | null {
  const streets = a.kind === 'shareStreets';
  const pool = streets ? g.streets[a.seat]!.map((x) => x.card) : [...g.banks[a.seat]!];
  if (!keep || !pool.includes(keep)) return 'pick the card you keep';
  const give = pool.filter((c) => c !== keep);
  if (give.some((c) => !others(g, a.seat).includes(picks[c] ?? ''))) return 'give every other card to a player';
  for (const c of give) {
    const colour = g.streets[a.seat]!.find((x) => x.card === c)?.colour;
    hand(g, a.seat, picks[c]!, c);
    // A building goes with the first street given from its set.
    if (streets) for (const b of g.builds[a.seat]!.filter((x) => x.colour === colour)) hand(g, a.seat, picks[c]!, b.card);
  }
  tidy(g);
  news(g, 'shared', a.seat, { amount: give.length });
  return null;
}

/** The answer when nobody gives one: keep the best card, deal the others round. */
function defaultShare(g: Land, a: LandAsk): string | null {
  const pool = a.kind === 'shareStreets' ? g.streets[a.seat]!.map((x) => x.card) : [...g.banks[a.seat]!];
  const keep = [...pool].sort((x, y) => landValue(y) - landValue(x))[0];
  const to = others(g, a.seat);
  return share(g, a, keep, Object.fromEntries(pool.filter((c) => c !== keep).map((c, i) => [c, to[i % to.length]!])));
}

/** `seat` answers the action (or the No Way!) waiting for them. */
function respond(g: Land, seat: SeatId, ri: Intent): string | null {
  const a = g.asks.find((x) => x.wait === seat && (!ri.seat || x.seat === ri.seat));
  if (!a) return 'there is nothing to answer';
  const close = () => (g.asks = g.asks.filter((x) => x !== a));
  if (ri.act === 'no') {
    const at = g.hands[seat]!.findIndex((c) => actOf(c) === 'no');
    if (at < 0) return 'you have no No Way!';
    // Cut Throat: on your own turn it is one of your three plays.
    if (g.edition === 'cutthroat' && seat === g.turn) {
      if (!g.plays) return 'you have no plays left for it';
      g.plays -= 1;
    }
    g.pile.push(drop(g.hands[seat]!, at)!);
    a.blocked = seat === a.seat;
    a.wait = a.blocked ? a.by : a.seat;
    news(g, 'no', seat, { to: a.wait });
    return null;
  }
  if (a.blocked) {
    if (ri.act !== 'ok') return 'play a No Way!, or let it go';
    news(g, 'stands', a.seat, { to: a.by, card: a.card });
    close();
    return null;
  }
  if (a.kind === 'pay') {
    const bad = ri.act === 'pay' ? pay(g, a, ri.cards ?? []) : 'pick what to pay with';
    if (!bad) close();
    return bad;
  }
  if (a.kind === 'shareBank' || a.kind === 'shareStreets') {
    const bad = ri.act === 'share' ? share(g, a, ri.card, ri.picks ?? {}) : 'pick what to keep';
    if (!bad) close();
    return bad;
  }
  if (ri.act !== 'ok') return 'accept it, or play a No Way!';
  comply(g, a);
  close();
  return null;
}

/** Settling an IOU: money, streets and what only a bank can take land at once; an action or a wild waits for its new owner to choose. */
function give(g: Land, seat: SeatId, ri: Intent): string | null {
  const debt = g.owes.findIndex((o) => o.from === seat && (!ri.seat || o.to === ri.seat));
  const at = g.hands[seat]!.indexOf(ri.card ?? '');
  if (debt < 0 || at < 0) return 'pick a card from your hand to give';
  const { to } = g.owes.splice(debt, 1)[0]!;
  const card = drop(g.hands[seat]!, at)!;
  const f = landFace(card);
  g.plays -= 1;
  news(g, 'gave', seat, { to, card });
  if (f.kind === 'street') {
    g.streets[to]!.push({ card, colour: f.colours[0] });
    tidy(g);
  } else if (f.kind === 'money' || (f.kind === 'action' && ['no', 'encore', 'kiosk'].includes(f.act))) g.banks[to]!.push(card);
  else g.gift = { seat: to, from: seat, card };
  return null;
}

function landIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.land!;
  if (ri.type !== 'land') return `you can't ${ri.type} in Land Grab`;
  const bad = move(run, g, seat, ri);
  if (bad) return bad;
  g.tick += 1;
  proceed(run);
  return null;
}

function move(run: Run, g: Land, seat: SeatId, ri: Intent): string | null {
  if (g.step === 'respond') return respond(g, seat, ri);
  if (g.step === 'gift') {
    if (g.gift?.seat !== seat) return 'wait for your turn';
    if (ri.act !== 'bank' && ri.act !== 'play') return 'bank it or play it';
    const r = play(g, run, seat, ri, g.gift.card, true);
    return typeof r === 'string' ? r : null;
  }
  if (g.turn !== seat) return 'wait for your turn';
  if (g.step === 'discard') {
    const cards = [...new Set(ri.cards ?? [])];
    const extra = g.hands[seat]!.length - LAND_HAND;
    if (ri.act !== 'discard' || cards.length !== extra || cards.some((c) => !g.hands[seat]!.includes(c))) return `pick ${extra} to discard`;
    g.hands[seat] = g.hands[seat]!.filter((c) => !cards.includes(c));
    g.pile.push(...cards);
    return null;
  }
  if (ri.act === 'move') {
    const s = g.streets[seat]!.find((x) => x.card === ri.card);
    const f = s && landFace(s.card);
    if (!s || !f || f.kind !== 'wild' || !ri.colour || !f.colours.includes(ri.colour)) return 'pick a wild of yours and a colour it can be';
    s.colour = ri.colour;
    // It goes to the back, so it joins the newest set of that colour.
    g.streets[seat] = [...g.streets[seat]!.filter((x) => x !== s), s];
    tidy(g);
    return null;
  }
  if (g.step === 'settle') return ri.act === 'give' ? give(g, seat, ri) : 'settle your IOUs first: give a card';
  if (ri.act === 'end') {
    g.ending = true;
    return null;
  }
  if (ri.act !== 'bank' && ri.act !== 'play') return 'play a card or end your turn';
  if (!g.plays) return 'you have played 3 cards: end your turn';
  if (!ri.card || !g.hands[seat]!.includes(ri.card)) return 'pick a card from your hand';
  const r = play(g, run, seat, ri, ri.card, false);
  if (typeof r === 'string') return r;
  g.plays -= r.used;
  return null;
}

function landEvent(run: Run, e: Event) {
  const g = run.rs.land!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK) {
    const ids = e.cards.map((c) => c.id);
    if (g.step !== 'deal' || g.draw.length) {
      g.spare = ids;
      if (g.step === 'deal') giveTurn(run, g.order[0]!);
      return;
    }
    g.draw = ids;
    for (const s of g.order) g.hands[s] = g.draw.splice(-DEAL);
  }
  if (e.kind !== 'seatRemoved' || !g.order.includes(e.seat) || g.step === 'over') return;
  const gone = e.seat;
  const after = others(g, gone)[0]!;
  g.pile.unshift(...(g.hands[gone] ?? []), ...g.banks[gone]!, ...[...g.streets[gone]!, ...g.builds[gone]!].map((x) => x.card));
  for (const all of [g.hands, g.banks, g.streets, g.builds]) delete all[gone];
  g.order = g.order.filter((s) => s !== gone);
  g.asks = g.asks.filter((a) => a.seat !== gone && a.by !== gone);
  g.owes = g.owes.filter((o) => o.from !== gone && o.to !== gone);
  g.news = g.news.filter((n) => n.seat !== gone && n.to !== gone);
  if (g.gift?.seat === gone) {
    g.pile.push(g.gift.card);
    g.gift = null;
  }
  g.tick += 1;
  if (g.order.length < 2) return finish(run, g.order[0]!);
  if (g.turn !== gone) return proceed(run);
  // Their turn goes with them, and anything still open in it: a gift not yet used goes to the discard pile.
  if (g.gift) g.pile.push(g.gift.card);
  Object.assign(g, { gift: null, asks: [] });
  giveTurn(run, after);
}

/** Time ran out: whoever is being waited for gives way, pays or shares in the plainest way; a turn ends. */
function landTimeout(run: Run) {
  const g = run.rs.land!;
  if (g.step === 'deal' || g.step === 'over' || !g.turn) return;
  g.tick += 1;
  const cheap = (s: SeatId) => [...g.hands[s]!].sort((a, b) => landValue(a) - landValue(b));
  if (g.step === 'respond') {
    for (const a of [...g.asks]) {
      news(g, 'late', a.wait);
      if (a.blocked) news(g, 'stands', a.seat, { to: a.by, card: a.card });
      else if (a.kind === 'pay') pay(g, a, landPayment(tableOf(g, a.seat), a.due!));
      else if (a.kind === 'shareBank' || a.kind === 'shareStreets') defaultShare(g, a);
      else comply(g, a);
    }
    g.asks = [];
  } else if (g.step === 'gift') {
    const { seat, card } = g.gift!;
    const f = landFace(card);
    news(g, 'late', seat);
    play(g, run, seat, { type: 'land', ...(f.kind === 'wild' ? { act: 'play', colour: f.colours[0]! } : { act: 'bank' }) }, card, true);
  } else {
    news(g, 'late', g.turn);
    if (g.step === 'settle') while (iousOut(g, g.turn) && g.hands[g.turn]!.length && g.plays && !g.gift) give(g, g.turn, { type: 'land', act: 'give', card: cheap(g.turn)[0]! });
    else if (g.step === 'discard') {
      const out = cheap(g.turn).slice(0, g.hands[g.turn]!.length - LAND_HAND);
      g.hands[g.turn] = g.hands[g.turn]!.filter((c) => !out.includes(c));
      g.pile.push(...out);
    } else g.ending = true;
  }
  proceed(run);
}

function landView({ hands, banks, streets, builds, draw: stock, pile, spare: _s, ending: _e, again: _a, tick: _t, ...pub }: Land): Pick<RulesView, 'land' | 'hands'> {
  const tables = Object.fromEntries(pub.order.map((s) => [s, { hand: hands[s]?.length ?? 0, bank: banks[s]!, sets: setsOf(streets[s]!, builds[s]!).sets }]));
  return { land: { ...pub, tables, stock: stock.length, discard: pile.at(-1) ?? null }, hands };
}

export const land: PartyPattern<'land'> = {
  name: 'land',
  zones: [DECK],
  owns: (rs) => !!rs.land,
  moveHint: 'tap a card in your hand',
  start(run) {
    const order = turnOrder(run.state);
    const each = <T,>(make: () => T) => Object.fromEntries(order.map((s) => [s, make()]));
    const { deck } = run.def;
    run.rs.phase = 'play';
    run.rs.land = {
      step: 'deal', edition: deck.base === 'land' ? deck.edition : 'classic', order, turn: null, turns: 0, plays: 0, asks: [], gift: null, owes: [], news: [],
      hands: each(() => []), banks: each(() => []), streets: each(() => []), builds: each(() => []), draw: [], pile: [], spare: [], ending: false, again: false, tick: 0,
    };
    askShuffle(run); // the deal
    askShuffle(run); // the order of the next new stock
  },
  allowed(_state, rs, seat) {
    const g = rs.land!;
    const may = g.step === 'respond' ? g.asks.some((a) => a.wait === seat) : g.step === 'gift' ? g.gift?.seat === seat : g.step !== 'deal' && g.step !== 'over' && g.turn === seat;
    return may ? [{ type: 'land' }] : [];
  },
  event: landEvent,
  intent: landIntent,
  view: (rs) => landView(rs.land!),
  deadline(rs, turnSeconds) {
    const g = rs.land!;
    return turnSeconds && g.step !== 'deal' && g.step !== 'over' ? { key: `land:${g.tick}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout: landTimeout,
};
