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
  type GameIntent,
  type Rank,
  RULES_ACTIONS,
} from '@cardtable/schema';
import { type ZoneHelp, rulesFor } from '@cardtable/templates';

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
  gmPasses = true,
): boolean {
  if (gmPasses && snap.seats.find((s) => s.id === viewer)?.role === 'gm') return true;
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
// Playing-card ranks, then the colour deck's 0 and action cards.
const RANKS = ['0', 'A', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'skip', 'reverse', 'draw2'];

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

/** The colour deck's colours (on the suit slots, see schema COLOUR_OF_LETTER): name, glyph (never colour alone), CSS class. */
export const COLOURS = {
  S: { name: 'Teal', glyph: '▲', cls: 'teal' },
  H: { name: 'Rose', glyph: '✦', cls: 'rose' },
  D: { name: 'Saffron', glyph: '●', cls: 'saffron' },
  C: { name: 'Plum', glyph: '■', cls: 'plum' },
} as const;
export const isColourDeck = (def: GameDef) => def.deck.base === 'colour';
const SYMBOL_NAME: Record<string, string> = { skip: 'Skip', reverse: 'Reverse', draw2: '+2', wild: 'Wild', wild4: 'Wild +4' };
/** "Teal 7", "Rose +2", "Wild +4"; playing cards "7♥", "Joker". */
export const cardText = (id: CardId) => {
  const c = parseCardId(id);
  const sym = SYMBOL_NAME[c.rank] ?? c.rank;
  if (/^[otprW]/.test(id)) return c.suit ? `${COLOURS[c.suit].name} ${sym}` : sym;
  return c.suit ? `${c.rank}${SUIT_SYM[c.suit]}` : 'Joker';
};
/** A suit as the game says it: "♠", or a colour deck's "Teal". */
export const suitText = (def: GameDef, s: keyof typeof SUIT_SYM) => (isColourDeck(def) ? COLOURS[s].name : SUIT_SYM[s]);

/** "AS" → "A♠" (a card code, no copy suffix). */
export const codeText = (code: string) => cardText(`${code}#0`);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Display name for a seat from `viewer`'s point of view. */
/** A seat's display name: "You", their name, or (seat gone: removed or left) "A player who left", never the raw id. */
export const seatName = (snap: Snapshot, viewer: SeatId, seat: SeatId | null | undefined) =>
  seat == null ? 'Dealer' : seat === viewer ? 'You' : (snap.seats.find((s) => s.id === seat)?.name ?? 'A player who left');

const possessive = (name: string) => (name === 'You' ? 'your' : `${name}'s`);

/** Plain-language help for a zone of this game (name, purpose, button verb), if the template has it. */
export const zoneHelp = (def: GameDef, zone: string): ZoneHelp | undefined => rulesFor(def)?.zones[zone];

/** "Draw pile", "Discard pile", "your hand", "Asha's melds", "Column 3". */
export function zoneLabel(snap: Snapshot, viewer: SeatId, ref: ZoneRef): string {
  const z = snap.def.zones.find((z) => z.id === ref.zone);
  const name = zoneHelp(snap.def, ref.zone)?.name;
  if (ref.seat) return `${possessive(seatName(snap, viewer, ref.seat))} ${name ?? ref.zone}`;
  return name ?? (z?.layout === 'stack' ? `${cap(ref.zone)} pile` : cap(ref.zone));
}

/** "7♥, 8♥ and 2 hidden cards" / "1 card". */
function cardsText(cards: ViewCard[]): string {
  const shown = cards.filter(isVisible).map((c) => cardText(c.id));
  const hidden = cards.length - shown.length;
  if (hidden) shown.push(shown.length ? `${hidden} hidden card${hidden > 1 ? 's' : ''}` : `${hidden} card${hidden > 1 ? 's' : ''}`);
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : (shown[0] ?? 'no cards');
}

/** One human sentence per event, from `viewer`'s point of view; hidden cards stay hidden. `snap` gives names/zones. */
/** `finishedBefore`: rules.winners as of the event before `ev` (play-to-last games log each finish once). */
export function describe(ev: RedactedEvent, snap: Snapshot, viewer: SeatId, finishedBefore: SeatId[] = []): string {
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
    case 'ruleFlag': {
      const text = ev.messages.map((m) => namesIn(m, snap, viewer)).join('; ');
      return ev.verdict === 'warn' ? `⚠ Not allowed by the rules: ${text}. The host can undo it.` : text;
    }
    case 'rules': {
      const a = ev.action;
      const w = ev.view.winners;
      const name = (s: SeatId) => seatName(snap, viewer, s);
      const did = !a || !RULES_ACTIONS[a.type].log // shown on the game screen instead
        ? ''
        : a.type === 'claim'
          ? a.rank
            ? `${who} played ${a.count} card${a.count > 1 ? 's' : ''} face down and ${who === 'You' ? 'say' : 'says'}: ${claimText(a.count, a.rank)}`
            : `${who} played a card face down`
          : a.type === 'swapHands'
            ? `${who} swapped hands with ${seatName(snap, viewer, a.seat)}`
          : a.type === 'challenge'
            ? `${who} called bluff!`
            : a.type === 'pass'
              ? `${who} passed`
              : a.type === 'bid'
                ? `${who} bid ${a.amount}`
                : a.type === 'callPartners'
                  ? `${who} called partner card${a.cards.length > 1 ? 's' : ''} ${a.cards.map(codeText).join(', ')}`
                  : a.type === 'nextRound'
                    ? `${who} dealt the next round`
                    : a.type === 'continueGame'
                      ? `${who} added ${a.extraRounds} round${a.extraRounds > 1 ? 's' : ''}`
                      : a.type === 'submit'
                        ? `${who} played`
                        : a.type === 'endGame'
                        ? `${who} ended the game`
                        : a.type === 'chooseSuit' || a.type === 'chooseTrump'
                        ? `${who} chose ${a.type === 'chooseTrump' ? 'trump ' : ''}${suitText(snap.def, a.suit)}`
                        : '';
      if (!claimPattern(snap.def)) return did || (w.length ? `${w.map(name).join(' and ')} won!` : '');
      // Play-to-last: say each new finish once, and who is left holding cards at the end.
      const news = w.filter((s) => !finishedBefore.includes(s)).map((s) => `${name(s)} finished ${ordinal(w.indexOf(s) + 1)}!`);
      const last = ev.view.phase === 'over' ? stillIn(snap, w) : [];
      if (last.length) news.push(`Game over: ${last.map(name).join(' and ')} ${last.length === 1 && last[0] === viewer ? 'are' : 'is'} last.`);
      return [did, ...news].filter(Boolean).join(' ');
    }
  }
}

/** Rules log lines name seats by id ("s2 chose H"); show names instead. */
const namesIn = (text: string, snap: Snapshot, viewer: SeatId) =>
  text.replace(/\b(s\d+)\b/g, (id) => (snap.seats.some((s) => s.id === id) ? seatName(snap, viewer, id) : id));

const RANK_NAME: Record<Rank, string> = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', '10': '10' };
/** "King" / "Kings", "7" / "7s". */
export const rankName = (rank: Rank, n = 1) => `${RANK_NAME[rank]}${n === 1 ? '' : 's'}`;
/** "3 Kings", "1 Ace"; number ranks as "1 × 4", since "1 4" reads as fourteen. */
export const claimText = (count: number, rank?: Rank | null) =>
  rank ? (/^\d/.test(rankName(rank)) ? `${count} × ${rankName(rank)}` : `${count} ${rankName(rank, count)}`) : `${count} card${count > 1 ? 's' : ''}`;

// ---- actions offered for a selection or a pile (named buttons instead of abstract gestures) ----

export type Selection = { ref: ZoneRef; positions: number[] };
/** One named button: a game intent, or `claim` (Bluff: pick a rank next). */
export interface Action {
  label: string;
  intent?: GameIntent;
  claim?: true;
  /** Host-only or rarely needed: shown less prominently. */
  secondary?: true;
  /** Destination zone, so tap-a-zone can reuse the same action. */
  to?: ZoneRef;
}

export const sameZone = (a: ZoneRef, b: ZoneRef) => a.zone === b.zone && a.seat === b.seat;
/** The viewer's hand: the `each` fan zone (or first `each` zone), if they play. */
export function handRef(snap: Snapshot, viewer: SeatId): ZoneRef | null {
  const each = snap.def.zones.filter((z) => z.owner === 'each');
  const z = each.find((z) => z.layout === 'fan') ?? each[0];
  return z && snap.seats.some((s) => s.id === viewer && s.plays) ? { zone: z.id, seat: viewer } : null;
}
/** The trick turn pattern, if this game uses it. */
export const trickPattern = (def: GameDef) => (typeof def.turn === 'object' && def.turn.pattern === 'trick' ? def.turn : null);
/** The play-and-claim turn pattern (Bluff), if this game uses it. */
/**
 * The cards in your hand a trick game will refuse right now: not the suit that was led while you hold it, or (Hearts)
 * anything but the 2♣ on the very first lead.
 */
export function unplayable(snap: Snapshot, viewer: SeatId): Set<CardId> {
  const r = snap.rules;
  const trick = trickPattern(snap.def);
  const hand = handRef(snap, viewer);
  if (!r || !trick || !hand || snap.turn !== viewer || r.phase === 'bid' || r.phase === 'summary' || r.whist?.stage === 'collect') return new Set();
  const ids = (snap.zones[`${hand.zone}@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id);
  const led = snap.zones[trick.trickZone ?? 'trick']?.cards.find(isVisible);
  const two = !led && r.hearts ? ids.find((id) => cardText(id) === '2♣') : undefined;
  const suit = led && cardText(led.id).slice(-1);
  const ok = (id: CardId) => (two ? id === two : cardText(id).slice(-1) === suit);
  return two || ids.some(ok) ? new Set(ids.filter((id) => !ok(id))) : new Set();
}
export const claimPattern = (def: GameDef) => (typeof def.turn === 'object' && def.turn.pattern === 'play-and-claim' ? def.turn : null);
/** Liar's Last Card (play-or-draw with `liar`): cards go down face down; the pattern, if so. */
export const liarPattern = (def: GameDef) => (typeof def.turn === 'object' && def.turn.pattern === 'play-or-draw' && def.turn.liar ? def.turn : null);
/** 1 → "1st", 2 → "2nd" (tables hold at most 8 players). */
export const ordinal = (n: number) => `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`;
/** Play-to-last games (Bluff): players who have not finished, in seat order. Once the game is over that is the loser. */
export const stillIn = (snap: Snapshot, winners: SeatId[]) => snap.seats.filter((s) => s.plays && !winners.includes(s.id)).map((s) => s.id);
/**
 * Buttons use the player's permissions, not the GM's pass-everything (so the GM isn't offered "put in Asha's hand").
 * Single-player games are the exception: you are the whole table.
 */
const asGm = (def: GameDef) => def.players.max === 1;

/** Every legal thing to do with the selected cards, in game words, from the permission mirror `can`. */
export function cardActions(snap: Snapshot, viewer: SeatId, sel: Selection): Action[] {
  const def = snap.def;
  const cards = snap.zones[zoneKey(sel.ref)]?.cards ?? [];
  const picked = sel.positions.map((p) => cards[p]!).filter(Boolean);
  const gm = asGm(def);
  const pick = toPick(cards, sel.positions);
  const hand = handRef(snap, viewer);
  const claim = claimPattern(def);
  if (claim && hand && sameZone(hand, sel.ref)) {
    const r = snap.rules;
    const to = { zone: claim.playTo ?? 'centre' };
    return r?.phase === 'play' && snap.turn === viewer && picked.length <= (claim.maxCards ?? 4) ? [{ label: 'Play face down', claim: true, to }] : [];
  }
  const liar = liarPattern(def);
  if (liar && hand && sameZone(hand, sel.ref)) {
    const to = { zone: liar.playTo ?? 'discard' };
    return snap.rules?.phase === 'play' && !snap.rules.prompt && snap.turn === viewer && picked.length === 1 ? [{ label: 'Play face down', claim: true, to }] : [];
  }
  const trick = snap.rules && trickPattern(def);
  if (trick && hand && sameZone(hand, sel.ref)) {
    // The rules run the trick: one card, on your turn, once play has started.
    const to = { zone: trick.trickZone ?? 'trick' };
    return snap.rules?.phase === 'play' && snap.turn === viewer && picked.length === 1 ? [{ label: 'Play this card', to, intent: { type: 'move', from: sel.ref, to, cards: pick } }] : [];
  }
  const out: Action[] = [];
  const onlyTo = zoneHelp(def, sel.ref.zone)?.onlyTo;
  if (can(snap, viewer, sel.ref, 'take', sel.positions, gm)) {
    const targets: ZoneRef[] = def.zones.flatMap((z) => (z.owner === 'table' ? [{ zone: z.id }] : hand ? [{ zone: z.id, seat: viewer }] : []));
    for (const to of targets) {
      if (sameZone(to, sel.ref) || (onlyTo && !onlyTo.includes(to.zone)) || !can(snap, viewer, to, 'put', undefined, gm)) continue;
      const label = hand && sameZone(to, hand) ? 'Take into hand' : (zoneHelp(def, to.zone)?.putVerb ?? `Move to ${zoneLabel(snap, viewer, to)}`);
      out.push({ label, to, intent: { type: 'move', from: sel.ref, to, cards: pick } });
    }
    // Per-card flip in your own hand is never a move in these games ("Show my cards" covers it), nor in a pile whose cards have one destination (Stock).
    // Only "Turn face up" is offered: none of these games turns a card back down by hand. A pile whose cards must go
    // elsewhere (the Stock) is not flipped in place.
    const flipsHere = !onlyTo || onlyTo.includes(sel.ref.zone);
    if (!(hand && sameZone(hand, sel.ref)) && flipsHere && !picked.every((c) => isVisible(c) && c.faceUp))
      out.push({ label: 'Turn face up', intent: { type: 'flip', zone: sel.ref, cards: pick } });
  }
  if (picked.some((c) => !isVisible(c)) && can(snap, viewer, sel.ref, 'look', undefined, gm))
    out.push({ label: 'Peek (only you see)', intent: { type: 'peek', zone: sel.ref, cards: pick } });
  return out;
}

/** What tapping a pile offers when nothing is selected: draw / take the top card, pick it all up, turn the waste back over, shuffle. */
export function pileActions(snap: Snapshot, viewer: SeatId, ref: ZoneRef): Action[] {
  const def = snap.def;
  const cards = snap.zones[zoneKey(ref)]?.cards ?? [];
  const top = cards.length - 1;
  const all = [...cards.keys()];
  const gm = asGm(def);
  const hand = handRef(snap, viewer);
  const claim = claimPattern(def);
  const out: Action[] = [];
  // In a claim game the rules move the centre pile; offering it by hand would only be refused.
  const ruled = !!claim && [claim.playTo ?? 'centre', claim.clearTo].includes(ref.zone);
  const toHand = !ruled && !!hand && can(snap, viewer, hand, 'put', undefined, gm);
  if (toHand && top >= 0 && can(snap, viewer, ref, 'take', [top], gm)) {
    const c = cards[top]!;
    out.push({ label: isVisible(c) && c.faceUp ? `Take the top card (${cardText(c.id)})` : 'Draw a card', to: hand!, intent: { type: 'move', from: ref, to: hand!, cards: { top: 1 } } });
  }
  if (toHand && cards.length > 1 && can(snap, viewer, ref, 'take', all, gm))
    out.push({ label: `Pick up all ${cards.length} cards`, intent: { type: 'move', from: ref, to: hand!, cards: toPick(cards, all) } });
  // Solitaire: an empty Stock (whose cards may only go here) is refilled by turning this pile back over.
  for (const z of def.zones) {
    if (z.owner !== 'table' || !zoneHelp(def, z.id)?.onlyTo?.includes(ref.zone) || (snap.zones[z.id]?.cards.length ?? 0) > 0 || !cards.length) continue;
    if (can(snap, viewer, ref, 'take', all, gm) && can(snap, viewer, { zone: z.id }, 'put', undefined, gm))
      out.push({ label: `Turn the ${zoneLabel(snap, viewer, ref)} back over`, intent: { type: 'move', from: ref, to: { zone: z.id }, cards: toPick(cards, [...all].reverse()), faceUp: false } });
  }
  if (cards.length > 1 && can(snap, viewer, ref, 'shuffle')) out.push({ label: 'Shuffle (host)', secondary: true, intent: { type: 'shuffle', zone: ref } });
  return out;
}

/** A refusal from the room, engine or rules, said plainly. */
export function plainReason(reason: string, snap: Snapshot | null, viewer: SeatId | null): string {
  const label = (key: string) => {
    if (!snap || !viewer) return key;
    const [zone, seat] = key.split('@');
    return zoneLabel(snap, viewer, seat ? { zone: zone!, seat } : { zone: zone! });
  };
  const perm = /^no (\w+) permission on (.+)$/.exec(reason);
  if (perm) {
    const where = label(perm[2]!);
    const text: Record<string, string> = {
      take: `You can't take cards from ${where}.`,
      put: `You can't put cards on ${where}.`,
      look: `You can't look at cards in ${where}.`,
      shuffle: `Only the host can shuffle ${where}.`,
      reorder: `You can't rearrange ${where}.`,
    };
    return text[perm[1]!] ?? `You can't do that with ${where}.`;
  }
  const stay = /^the claim must stay (\w+)$/.exec(reason);
  if (stay) return `This round is ${rankName(stay[1] as Rank, 2)}: you must claim ${rankName(stay[1] as Rank, 2)} (or pass).`;
  const turn = snap?.turn && viewer && snap.turn !== viewer ? ` It's ${seatName(snap, viewer, snap.turn)}'s turn.` : '';
  const known: Record<string, string> = {
    'not your turn': `It's not your turn yet.${turn}`,
    'only the top card may be taken': 'You can only take the top card of that pile.',
    'game is paused': 'The game is paused.',
    'game over': 'The game is over.',
    'GM only': 'Only the host can do that.',
    'play with a claim': 'Tap your cards, then drag them onto the Centre pile.',
    'turns pass automatically in this game': 'Turns move on by themselves in this game.',
    'draw first': 'Draw a card first.',
    'discard one card': 'Now discard one card.',
    'nothing to reveal': 'Your cards are already face up.',
    'same zone': 'The cards are already there.',
  };
  if (known[reason]) return known[reason]!;
  if (/^you can't \w+ now$/.test(reason)) return `You can't do that right now.${turn}`;
  return cap(snap && viewer ? namesIn(reason, snap, viewer) : reason);
}

/** Most a fan card may be covered by the next one: its left 45% (the rank/suit corner) always shows. Matches the CSS clamp. */
export const FAN_SHOW = 0.55;

/**
 * Hand fan rows: the fewest rows in which every card still shows FAN_SHOW of its width, balanced (26 → 9, 9, 8).
 * `width` = room for one row in px (0 = not measured yet → one row); `cw` = card width in px.
 */
export function fanRows(n: number, width: number, cw: number): number[] {
  const fit = width > 0 ? Math.max(1, Math.floor((width - cw) / (cw * FAN_SHOW)) + 1) : n;
  const rows = Math.max(1, Math.ceil(n / fit));
  const per = Math.ceil(n / rows);
  return Array.from({ length: rows }, (_, i) => Math.min(per, n - i * per)).filter((k) => k > 0);
}

/** Most a fan card turns at the ends of a hand, and between neighbours (small hands), in degrees. */
const FAN_MAX_DEG = 10;
const FAN_STEP_DEG = 5;
/** Widest gap between fanned cards, as a share of the card width (small hands). */
const FAN_GAP = 0.62;

/**
 * One row of a held hand: cards turned around a pivot below the screen, like cards held in one hand.
 * Returns the gap between card centres (px), each card's angle (deg) and the pivot's distance below the card bottoms (px).
 * The gap never drops under FAN_SHOW of a card, so every corner index shows (fanRows picks the rows).
 */
export function fanArc(k: number, width: number, cw: number): { gap: number; angles: number[]; pivot: number } {
  if (k <= 1) return { gap: 0, angles: k ? [0] : [], pivot: 0 };
  // The end cards lean out a little past their slot: keep a bit of margin for them.
  const gap = Math.max(cw * FAN_SHOW, Math.min(cw * FAN_GAP, (width - cw * 1.4) / (k - 1)));
  const half = ((k - 1) / 2) * gap;
  const rad = (d: number) => (d * Math.PI) / 180;
  // Far enough down that the end cards turn at most FAN_MAX_DEG and neighbours at most FAN_STEP_DEG.
  const pivot = Math.max(half / Math.sin(rad(FAN_MAX_DEG)), gap / Math.sin(rad(FAN_STEP_DEG)));
  const angles = Array.from({ length: k }, (_, i) => (Math.asin(((i - (k - 1) / 2) * gap) / pivot) * 180) / Math.PI);
  return { gap, angles, pivot };
}

/** Where the other players sit, as fractions (0–1) of the space above your hand: left, over the top, right, in turn order. */
export function seatSpots(k: number): { x: number; y: number }[] {
  const at = (t: number) => ({ x: 0.5 - 0.5 * Math.cos(t), y: 0.5 - 0.5 * Math.sin(t) });
  if (k === 1) return [at(Math.PI / 2)];
  if (k === 2) return [at(Math.PI / 4), at((3 * Math.PI) / 4)];
  return Array.from({ length: k }, (_, i) => at((Math.PI * i) / (k - 1)));
}

/**
 * The same seats on an upright phone with 4+ others, where the arc would stack names on top of each other: up to four
 * across the top, the rest down the two sides. x is 0–1 across, row counts down from the top. Same order as seatSpots.
 */
export function crowdSpots(k: number): { x: number; row: number }[] {
  const side = Math.ceil((k - 4) / 2) || 1;
  const top = k - 2 * side;
  const first = top > 2 ? 1 : 0.5;
  return Array.from({ length: k }, (_, i) => {
    if (i < side) return { x: 0, row: first + side - 1 - i };
    if (i >= side + top) return { x: 1, row: first + i - side - top };
    return { x: 0.5 + (i - side - (top - 1) / 2) / 3, row: 0 };
  });
}

/** A small stable hash (FNV-1a), so every phone draws the same card at the same tilt. */
export function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  // Final mix (murmur3 fmix32): seeds that differ only in the last character still land far apart.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A tossed card's look: offset and tilt, each in -0.5…0.5, the same for the same seed on every phone. */
export function tossOf(seed: string): { dx: number; dy: number; rot: number } {
  const h = hashOf(seed);
  const part = (shift: number) => ((h >>> shift) & 255) / 255 - 0.5;
  return { dx: part(0), dy: part(8), rot: part(16) };
}

/** "Asha Rao" → "AR", "Player 2" → "P2"; and a hue from the name for the avatar circle. */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? '')
    .join('') || '?';
export const hueOf = (name: string) => hashOf(name) % 360;

/** The latest finished trick, from the log: the cards played to `zone` between its last two sweeps. */
export function lastTrick(log: readonly RedactedEvent[], zone: string): ViewCard[] {
  let trick: ViewCard[] = [];
  let next: ViewCard[] = [];
  for (const e of log) {
    if (e.kind !== 'moved') continue;
    if (e.to.zone === zone) next.push(...e.cards);
    else if (e.from.zone === zone) [trick, next] = [next, []];
  }
  return trick;
}
