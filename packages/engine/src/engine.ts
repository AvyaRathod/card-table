import {
  type ApplyResult,
  type CardPick,
  type CardSlot,
  type Engine,
  type Event,
  type EventBody,
  type GameDef,
  type GameIntent,
  type GameState,
  type RedactedEvent,
  type Rng,
  type Seat,
  type SeatId,
  type Snapshot,
  type ViewCard,
  type ZonePerms,
  type ZoneRef,
  counterKey,
  zoneKey,
} from '@cardtable/schema';
import { buildDeck, deckHash, makeSalt, shuffle } from './deck';

class Refusal extends Error {}
function fail(reason: string): never {
  throw new Refusal(reason);
}

// shortcut: assumes zone ids contain no "@" (GameDef doesn't forbid it), tighten the schema if a template ever needs one.
const refOf = (key: string): ZoneRef => {
  const i = key.indexOf('@');
  return i < 0 ? { zone: key } : { zone: key.slice(0, i), seat: key.slice(i + 1) };
};

/**
 * Whether `viewer` sees `card` in zone `ref`. Face-up cards are public; the GM gets no extra sight.
 * `top` zones count only face-up cards: `apply` lands cards face up there, so the top card is public
 * and no card's visibility ever changes without an event carrying it (keeps redacted replay exact).
 */
function canSee(def: GameDef, ref: ZoneRef, card: CardSlot, viewer: SeatId | null): boolean {
  const vis = def.zones.find((z) => z.id === ref.zone)?.visibility;
  return card.faceUp || vis === 'all' || (vis === 'owner' && ref.seat === viewer);
}

const view = (def: GameDef, ref: ZoneRef, c: CardSlot, viewer: SeatId): ViewCard =>
  canSee(def, ref, c, viewer) ? c : { hidden: true };

const playing = (s: { seats: Seat[] }) => s.seats.filter((x) => x.plays && x.role !== 'spectator');

/** Applies an event body to full or redacted state; does not touch `seq`. */
function step(s: Snapshot, e: EventBody | RedactedEvent): Snapshot {
  const cardsOf = (r: ZoneRef) => s.zones[zoneKey(r)]!.cards;
  const setZones = (patch: Record<string, ViewCard[]>): Snapshot => ({
    ...s,
    zones: { ...s.zones, ...Object.fromEntries(Object.entries(patch).map(([k, cards]) => [k, { cards }])) },
  });
  switch (e.kind) {
    case 'moved': {
      const drop = new Set(e.positions);
      return setZones({
        [zoneKey(e.from)]: cardsOf(e.from).filter((_, i) => !drop.has(i)),
        [zoneKey(e.to)]: [...cardsOf(e.to), ...e.cards],
      });
    }
    case 'flipped': {
      const cards = [...cardsOf(e.zone)];
      e.positions.forEach((p, i) => (cards[p] = e.cards[i]!));
      return setZones({ [zoneKey(e.zone)]: cards });
    }
    case 'shuffled':
      return setZones({ [zoneKey(e.zone)]: e.cards });
    case 'sorted': {
      const old = cardsOf(e.zone);
      return setZones({ [zoneKey(e.zone)]: e.perm.map((i) => old[i]!) });
    }
    case 'counter':
      return { ...s, counters: { ...s.counters, [counterKey(e.counter)]: e.value } };
    case 'turn':
      return { ...s, turn: e.seat };
    case 'phase':
      return { ...s, phase: e.phase };
    case 'ended':
      return { ...s, phase: 'ended' };
    case 'seatRemoved':
      return { ...s, seats: s.seats.filter((x) => x.id !== e.seat) };
    case 'gmChanged':
      return {
        ...s,
        seats: s.seats.map((x) => ({ ...x, role: x.id === e.seat ? 'gm' : x.role === 'gm' ? 'player' : x.role })),
      };
    case 'undone':
      return { ...s, undone: [...s.undone, e.target] };
    case 'rules':
      return { ...s, rules: e.view };
    case 'started':
      return { ...s, deckHash: e.deckHash };
    case 'peeked':
    case 'undoRequested':
    case 'ruleFlag':
      return s;
  }
}

const stepFull = (s: GameState, e: EventBody) => step(s, e) as GameState;

function reduce(state: GameState, event: Event): GameState;
function reduce(state: Snapshot, event: RedactedEvent): Snapshot;
function reduce(state: Snapshot, event: RedactedEvent): Snapshot {
  return { ...step(state, event), seq: event.seq };
}

/** Rules view as `viewer` may see it: of the per-seat secrets, only their own. */
const ownSecret = <V extends GameState['rules']>(v: V, viewer: SeatId): V => {
  if (!v) return v;
  const out = { ...v };
  for (const k of ['secret', 'tickets'] as const) {
    const all = v[k] as Record<SeatId, unknown> | undefined;
    if (all) (out as Record<string, unknown>)[k] = all[viewer] ? { [viewer]: all[viewer] } : {};
  }
  return out;
};

function redactState(state: GameState, viewer: SeatId): Snapshot {
  const zones: Snapshot['zones'] = {};
  for (const [key, z] of Object.entries(state.zones))
    zones[key] = { cards: z.cards.map((c) => view(state.def, refOf(key), c, viewer)) };
  const { commit: _secret, ...pub } = state; // the deck commitment is revealed only by `ended`
  return { ...pub, zones, rules: ownSecret(state.rules, viewer) };
}

function redactEvent(event: Event, viewer: SeatId, before: GameState): RedactedEvent {
  const hide = (ref: ZoneRef) => (c: CardSlot) => view(before.def, ref, c, viewer);
  switch (event.kind) {
    case 'moved':
      return { ...event, cards: event.cards.map(hide(event.to)) };
    case 'flipped':
    case 'shuffled':
      return { ...event, cards: event.cards.map(hide(event.zone)) };
    case 'peeked':
      return viewer === event.actor ? event : { ...event, cards: event.cards.map(hide(event.zone)) };
    case 'rules':
      return { ...event, view: ownSecret(event.view, viewer) };
    default:
      return event;
  }
}

/** Zone instance plus its definition; refuses unknown or mis-addressed zones. */
function zone(s: GameState, ref: ZoneRef) {
  const z = s.zones[zoneKey(ref)];
  const def = s.def.zones.find((d) => d.id === ref.zone);
  if (!z || !def) fail(`no zone ${zoneKey(ref)}`);
  return { cards: z.cards, def };
}

const topPositions = (n: number, len: number) => Array.from({ length: n }, (_, i) => len - 1 - i);

/** A `moved` event for `positions` of `cards`; `faceUp` undefined keeps each card's faceUp. */
const moved = (cards: CardSlot[], from: ZoneRef, to: ZoneRef, positions: number[], faceUp?: boolean): EventBody => ({
  kind: 'moved',
  from,
  to,
  positions,
  cards: positions.map((i) => (faceUp === undefined ? cards[i]! : { id: cards[i]!.id, faceUp })),
});

/** Round-robin deal, one `moved` event per seat; stops early if `from` runs out. */
function deal(s: GameState, from: ZoneRef, to: string, count: number, faceUp?: boolean): EventBody[] {
  if (zone(s, from).def.owner !== 'table') fail('deal from a table zone');
  const players = playing(s);
  const src = zone(s, from).cards;
  const n = Math.min(count * players.length, src.length);
  const out: EventBody[] = [];
  let cur = s;
  players.forEach((p, j) => {
    const dest = { zone: to, seat: p.id };
    if (zone(cur, dest).def.owner !== 'each') fail(`${to} is not a per-player zone`);
    const ids: string[] = [];
    for (let k = j; k < n; k += players.length) ids.push(src[src.length - 1 - k]!.id);
    if (!ids.length) return;
    const now = zone(cur, from).cards;
    const e = moved(now, from, dest, ids.map((id) => now.findIndex((c) => c.id === id)), faceUp);
    out.push(e);
    cur = stepFull(cur, e);
  });
  return out;
}

/** Next playing seat after the current turn holder in turn order, skipping `skip`; null if none. */
function nextTurn(s: GameState, skip?: SeatId): SeatId | null {
  const order = s.def.turns.order === 'clockwise' ? playing(s) : playing(s).reverse();
  const i = order.findIndex((x) => x.id === s.turn);
  for (let k = 1; k <= order.length; k++) {
    const c = order[(i + k + order.length) % order.length]!;
    if (c.id !== skip) return c.id;
  }
  return null;
}

/** Team of a playing seat with `teams: 'opposite'`: "team1" for the 1st, 3rd, … playing seat in seat order. */
const teamOf = (s: { seats: Seat[] }, seat: SeatId | null) => {
  const i = playing(s).findIndex((x) => x.id === seat);
  return i < 0 ? undefined : `team${(i % 2) + 1}`;
};

function init(def: GameDef, seats: Seat[], rng: Rng, round = 1): { state: GameState; events: EventBody[] } {
  const zones: GameState['zones'] = {};
  const counters: GameState['counters'] = {};
  const each = playing({ seats }).map((x) => x.id);
  const owners = { table: [undefined], each, team: ['team1', 'team2'] };
  for (const z of def.zones) for (const seat of z.owner === 'each' ? each : [undefined]) zones[zoneKey({ zone: z.id, seat })] = { cards: [] };
  for (const c of def.counters) for (const seat of owners[c.owner]) counters[counterKey({ counter: c.id, seat })] = c.initial;
  const deckZone = def.zones.find((z) => z.owner === 'table')!.id;
  zones[deckZone] = { cards: buildDeck(def.deck, each.length).map((id) => ({ id, faceUp: false })) };
  const state: GameState = { def, seats, zones, counters, turn: null, phase: 'playing', seq: 0, undone: [] };

  const events: EventBody[] = [];
  let s = state;
  const push = (e: EventBody) => {
    events.push(e);
    s = stepFull(s, e);
  };
  for (const st of def.setup) {
    if ('shuffle' in st) push({ kind: 'shuffled', zone: { zone: st.shuffle }, cards: shuffle(s.zones[st.shuffle]!.cards, rng) });
    else if ('deal' in st) {
      const count = st.deal.byRound ? st.deal.byRound[(round - 1) % st.deal.byRound.length]! : st.deal.count;
      deal(s, { zone: st.deal.from }, st.deal.to, count, st.deal.faceUp ?? false).forEach(push);
    }
    else {
      const cards = s.zones[st.move.from]!.cards;
      push(moved(cards, { zone: st.move.from }, { zone: st.move.to }, topPositions(Math.min(st.move.count, cards.length), cards.length), st.move.faceUp ?? false));
    }
  }
  const first = nextTurn(s);
  if (first) push({ kind: 'turn', seat: first });
  // Commitment to the post-setup order of every card, zone by zone (state.zones key order), bottom first.
  const commit = { deckOrder: Object.values(s.zones).flatMap((z) => z.cards.map((c) => c.id)), salt: makeSalt(rng) };
  return { state: { ...state, commit }, events: [{ kind: 'started', deckHash: deckHash(commit.deckOrder, commit.salt) }, ...events] };
}

const GM_ONLY = new Set<GameIntent['type']>(['deal', 'pause', 'resume', 'end', 'skip', 'setTurn', 'remove', 'handover', 'undoApprove']);
const TURN_BOUND = new Set<GameIntent['type']>(['move', 'flip', 'shuffle', 'reveal', 'peek', 'sort', 'counter']);

/** `actor` null = the system (rules, timer): GM rights without a seat. */
function decide(s: GameState, actor: SeatId | null, intent: GameIntent, rng: Rng): EventBody[] {
  const seat = s.seats.find((x) => x.id === actor);
  if (actor !== null && (!seat || seat.role === 'spectator')) fail('not seated');
  const gm = actor === null || seat!.role === 'gm';
  if (s.phase === 'ended') fail('game over');
  if (GM_ONLY.has(intent.type) && !gm) fail('GM only');
  if (s.phase === 'paused' && !gm) fail('game is paused');
  if (s.def.turns.enforce && TURN_BOUND.has(intent.type) && !gm && s.turn !== actor) fail('not your turn');

  // An omitted perm means gm; `owner` matches only the seat owning an `each` zone; the GM passes every check.
  const need = (perm: keyof ZonePerms, ref: ZoneRef) => {
    const who = zone(s, ref).def.perms[perm];
    if (!(gm || who === 'any' || who === 'top' || (who === 'owner' && ref.seat === actor))) fail(`no ${perm} permission on ${zoneKey(ref)}`);
  };
  const take = (ref: ZoneRef, pos: number[]) => {
    need('take', ref);
    const len = zone(s, ref).cards.length;
    if (!gm && zone(s, ref).def.perms.take === 'top' && !(pos.length === 1 && pos[0] === len - 1)) fail('only the top card may be taken');
  };
  // `ids` must be cards the actor can see, so a refusal never reveals where a hidden card is.
  const pick = (ref: ZoneRef, p: CardPick): number[] => {
    const cards = zone(s, ref).cards;
    const pos =
      'top' in p ? (p.top > cards.length ? [-1] : topPositions(p.top, cards.length))
      : 'at' in p ? p.at
      : p.ids.map((id) => cards.findIndex((c) => c.id === id && canSee(s.def, ref, c, actor)));
    if (pos.some((i) => i < 0 || i >= cards.length) || new Set(pos).size !== pos.length) fail('bad card pick');
    return pos;
  };
  const isSeat = (id: SeatId) => s.seats.some((x) => x.id === id);

  switch (intent.type) {
    case 'move': {
      if (zoneKey(intent.from) === zoneKey(intent.to)) fail('same zone');
      const pos = pick(intent.from, intent.cards);
      take(intent.from, pos);
      need('put', intent.to);
      const landUp = intent.faceUp ?? (zone(s, intent.to).def.visibility === 'top' ? true : undefined);
      return [moved(zone(s, intent.from).cards, intent.from, intent.to, pos, landUp)];
    }
    case 'flip': {
      const pos = pick(intent.zone, intent.cards);
      take(intent.zone, pos);
      const cards = zone(s, intent.zone).cards;
      return [{ kind: 'flipped', zone: intent.zone, positions: pos, cards: pos.map((i) => ({ id: cards[i]!.id, faceUp: !cards[i]!.faceUp })) }];
    }
    case 'reveal': {
      const cards = zone(s, intent.zone).cards;
      const pos = cards.flatMap((c, i) => (c.faceUp ? [] : [i]));
      if (!pos.length) fail('nothing to reveal');
      take(intent.zone, pos);
      return [{ kind: 'flipped', zone: intent.zone, positions: pos, cards: pos.map((i) => ({ id: cards[i]!.id, faceUp: true })) }];
    }
    case 'shuffle':
      need('shuffle', intent.zone);
      return [{ kind: 'shuffled', zone: intent.zone, cards: shuffle(zone(s, intent.zone).cards, rng) }];
    case 'deal':
      return deal(s, intent.from, intent.to, intent.count, intent.faceUp);
    case 'peek': {
      need('look', intent.zone);
      const pos = pick(intent.zone, intent.cards);
      const cards = zone(s, intent.zone).cards;
      return [{ kind: 'peeked', zone: intent.zone, positions: pos, cards: pos.map((i) => cards[i]!) }];
    }
    case 'sort': {
      need('reorder', intent.zone);
      const cards = zone(s, intent.zone).cards;
      const perm = intent.order.map((id) => cards.findIndex((c) => c.id === id && canSee(s.def, intent.zone, c, actor)));
      if (perm.length !== cards.length || perm.includes(-1) || new Set(perm).size !== perm.length) fail('order must list every card in the zone');
      return [{ kind: 'sorted', zone: intent.zone, perm }];
    }
    case 'counter': {
      const key = counterKey(intent.counter);
      const value = s.counters[key];
      if (value === undefined) fail(`no counter ${key}`);
      const own = intent.counter.seat === undefined || intent.counter.seat === actor || intent.counter.seat === teamOf(s, actor);
      if (!gm && !own) fail('not your counter');
      return [{ kind: 'counter', counter: intent.counter, delta: intent.delta, value: value + intent.delta }];
    }
    case 'endTurn':
      if (s.turn !== actor && !gm) fail('not your turn');
      return [{ kind: 'turn', seat: nextTurn(s) }];
    case 'skip':
      return [{ kind: 'turn', seat: nextTurn(s) }];
    case 'setTurn':
      if (!playing(s).some((x) => x.id === intent.seat)) fail('not a playing seat');
      return [{ kind: 'turn', seat: intent.seat }];
    case 'undoRequest':
      if (intent.target > s.seq || s.undone.includes(intent.target)) fail('nothing to undo');
      return [{ kind: 'undoRequested', target: intent.target }];
    case 'pause':
      if (s.phase !== 'playing') fail('not playing');
      return [{ kind: 'phase', phase: 'paused' }];
    case 'resume':
      if (s.phase !== 'paused') fail('not paused');
      return [{ kind: 'phase', phase: 'playing' }];
    case 'end':
      return [{ kind: 'ended', deckOrder: s.commit?.deckOrder ?? [], salt: s.commit?.salt ?? '' }];
    case 'remove': {
      if (!isSeat(intent.seat) || intent.seat === actor) fail('cannot remove that seat');
      const out: EventBody[] = [{ kind: 'seatRemoved', seat: intent.seat }];
      if (s.turn === intent.seat) out.push({ kind: 'turn', seat: nextTurn(s, intent.seat) });
      return out;
    }
    case 'handover':
      if (!isSeat(intent.seat) || intent.seat === actor) fail('cannot hand over to that seat');
      return [{ kind: 'gmChanged', seat: intent.seat }];
    case 'undoApprove':
      // shortcut: compensating events need the target event, which apply can't see (no log access); contract change requested for I3.
      return fail('undo is not supported yet');
  }
}

function apply(state: GameState, actor: SeatId | null, intent: GameIntent, rng: Rng): ApplyResult {
  try {
    return { ok: true, events: decide(state, actor, intent, rng) };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, reason: e.message };
    throw e;
  }
}

/** The pure table engine: zones, permissions, visibility, turn marker, setup, redaction and replay. */
export const engine: Engine = { init, apply, reduce, redactState, redactEvent };
