import {
  type CardId,
  type CardPick,
  type GameDef,
  type PermWho,
  type RedactedEvent,
  type SeatId,
  type Snapshot,
  type TakeWho,
  type ViewCard,
  type ZoneDef,
  type ZoneRef,
  parseCardId,
  zoneKey,
} from '@cardtable/schema';

export const isVisible = (c: ViewCard): c is Exclude<ViewCard, { hidden: true }> => !('hidden' in c);

export const zoneDef = (def: GameDef, ref: ZoneRef): ZoneDef => {
  const z = def.zones.find((z) => z.id === ref.zone);
  if (!z) throw new Error(`unknown zone ${ref.zone}`);
  return z;
};

/**
 * Mirror of the schema's permission rules, for showing/hiding buttons only (the engine is the authority).
 * GM passes every check; an omitted perm means `gm`; `owner` = the seat owning an `each` zone; take `top` = any seat, top card only.
 * shortcut: flip/reveal are gated on `take` and peek on `look`, sort on `reorder` — the schema doesn't say which perm governs flip/reveal; confirm with Lane A.
 */
export function can(
  snap: Snapshot,
  viewer: SeatId,
  ref: ZoneRef,
  action: 'take' | 'put' | 'look' | 'shuffle' | 'reorder',
  positions?: number[],
): boolean {
  if (snap.seats.find((s) => s.id === viewer)?.role === 'gm') return true;
  const who: PermWho | TakeWho = zoneDef(snap.def, ref).perms[action] ?? 'gm';
  if (who === 'any') return true;
  if (who === 'owner') return ref.seat === viewer;
  if (who === 'top') {
    const n = snap.zones[zoneKey(ref)]?.cards.length ?? 0;
    return !positions || (positions.length === 1 && positions[0] === n - 1);
  }
  return false;
}

/** Best pick for cards at `positions`: ids when all visible, `top` when they are the top N, else positions. */
export function toPick(cards: ViewCard[], positions: number[]): CardPick {
  const picked = positions.map((p) => cards[p]!);
  if (picked.every(isVisible)) return { ids: picked.map((c) => c.id) };
  const sorted = [...positions].sort((a, b) => a - b);
  if (sorted.every((p, i) => p === cards.length - sorted.length + i)) return { top: positions.length };
  return { at: positions };
}

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** Card ids sorted bottom-first by suit then rank (`by: 'suit'`) or rank then suit; jokers last. */
export function sortedOrder(ids: CardId[], by: 'suit' | 'rank'): CardId[] {
  const key = (id: CardId) => {
    const c = parseCardId(id);
    if (!c.suit) return [99, 99];
    const s = SUIT_ORDER[c.suit];
    const r = RANKS.indexOf(c.rank);
    return by === 'suit' ? [s, r] : [r, s];
  };
  return [...ids].sort((a, b) => {
    const [a1, a2] = key(a), [b1, b2] = key(b);
    return a1! - b1! || a2! - b2!;
  });
}

const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' } as const;
export const suitSymbol = (s: keyof typeof SUIT_SYM) => SUIT_SYM[s];
export const cardText = (id: CardId) => {
  const c = parseCardId(id);
  return c.suit ? `${c.rank}${SUIT_SYM[c.suit]}` : 'Joker';
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Display name for a seat from `viewer`'s point of view. */
export const seatName = (snap: Snapshot, viewer: SeatId, seat: SeatId | null | undefined) =>
  seat == null ? 'Dealer' : seat === viewer ? 'You' : (snap.seats.find((s) => s.id === seat)?.name ?? seat);

const possessive = (name: string) => (name === 'You' ? 'your' : `${name}'s`);

/** "Draw pile", "Discard pile", "your hand", "Asha's melds". */
export function zoneLabel(snap: Snapshot, viewer: SeatId, ref: ZoneRef): string {
  const z = snap.def.zones.find((z) => z.id === ref.zone);
  if (ref.seat) return `${possessive(seatName(snap, viewer, ref.seat))} ${ref.zone}`;
  return z?.layout === 'stack' ? `${cap(ref.zone)} pile` : cap(ref.zone);
}

/** "7♥, 8♥ and 2 hidden cards" / "1 card". */
function cardsText(cards: ViewCard[]): string {
  const shown = cards.filter(isVisible).map((c) => cardText(c.id));
  const hidden = cards.length - shown.length;
  if (hidden) shown.push(shown.length ? `${hidden} hidden card${hidden > 1 ? 's' : ''}` : `${hidden} card${hidden > 1 ? 's' : ''}`);
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : (shown[0] ?? 'no cards');
}

/** One human sentence per event, from `viewer`'s point of view; hidden cards stay hidden. `snap` gives names/zones. */
export function describe(ev: RedactedEvent, snap: Snapshot, viewer: SeatId): string {
  const who = seatName(snap, viewer, ev.actor);
  const zl = (r: ZoneRef) => zoneLabel(snap, viewer, r);
  switch (ev.kind) {
    case 'started':
      return 'Game started';
    case 'moved': {
      const verb = !ev.from.seat && ev.to.seat ? (ev.actor ? 'drew' : 'dealt') : ev.from.seat && !ev.to.seat ? 'played' : 'moved';
      const what = cardsText(ev.cards);
      if (verb === 'drew') return `${who} drew ${what} from ${zl(ev.from)}${ev.to.seat === ev.actor ? '' : ` to ${zl(ev.to)}`}`;
      if (verb === 'dealt') return `${who} dealt ${what} to ${zl(ev.to)}`;
      return `${who} ${verb} ${what} from ${zl(ev.from)} to ${zl(ev.to)}`;
    }
    case 'flipped':
      return `${who} flipped ${cardsText(ev.cards)} in ${zl(ev.zone)}`;
    case 'shuffled':
      return `${who} shuffled ${zl(ev.zone)}`;
    case 'peeked':
      return ev.cards.some(isVisible)
        ? `${who} peeked at ${cardsText(ev.cards)} in ${zl(ev.zone)}`
        : `${who} peeked at ${ev.positions.length} card${ev.positions.length > 1 ? 's' : ''} in ${zl(ev.zone)}`;
    case 'sorted':
      return `${who} sorted ${zl(ev.zone)}`;
    case 'counter':
      return `${who} changed ${ev.counter.seat ? `${possessive(seatName(snap, viewer, ev.counter.seat))} ` : ''}${ev.counter.counter} by ${ev.delta > 0 ? '+' : ''}${ev.delta} (now ${ev.value})`;
    case 'turn':
      return ev.seat ? (ev.seat === viewer ? 'Your turn' : `${seatName(snap, viewer, ev.seat)}'s turn`) : 'No one’s turn';
    case 'phase':
      return ev.phase === 'paused' ? `${who} paused the game` : `${who} resumed the game`;
    case 'ended':
      return 'Game over';
    case 'seatRemoved':
      return `${seatName(snap, viewer, ev.seat)} left the table`;
    case 'gmChanged':
      return `${seatName(snap, viewer, ev.seat)} ${ev.seat === viewer ? 'are' : 'is'} now the GM`;
    case 'undoRequested':
      return `${who} asked to undo move #${ev.target}`;
    case 'undone':
      return `${who} undid move #${ev.target}`;
    // shortcut: placeholder text so the schema's new rules events compile; the web lane owns their real UI.
    case 'ruleFlag':
      return `${ev.verdict === 'warn' ? 'Rule broken: ' : ''}${ev.messages.join('; ')}`;
    case 'rules':
      return ev.action ? `${who}: ${ev.action.type}` : 'Rules updated';
  }
}
