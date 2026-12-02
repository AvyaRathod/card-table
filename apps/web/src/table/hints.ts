import { CHALLENGE_SECONDS, NEXT_ROUND_SECONDS, PICK_SECONDS, hookBan } from '@cardtable/rules';
import { type CardId, type RedactedEvent, type SeatId, type Snapshot, zoneKey } from '@cardtable/schema';
import { cardText, claimPattern, claimText, handRef, isVisible, ordinal, rankName, seatName } from './model';

/** The "what to do now" line: whose turn, a game-specific next step for the viewer, and the zones (keys) to highlight. */
export interface Hint {
  /** "Your turn", "Asha's turn", or null when the game has no turns (Solitaire). */
  turn: string | null;
  text: string;
  glow: string[];
  /** Show the End turn button (your turn in a game where turns don't pass by themselves). */
  endTurn: boolean;
  /** You've done your move: End turn becomes the main button. */
  done?: boolean;
}

/** Events since the viewer's current turn started (the last `turn` event that gave it to them). */
function sinceMyTurn(log: RedactedEvent[], viewer: SeatId): RedactedEvent[] {
  const i = log.findLastIndex((e) => e.kind === 'turn' && e.seat === viewer);
  return i < 0 ? log : log.slice(i + 1);
}

/** Cards dealt to each hand at setup (13 in Rummy). */
const dealt = (snap: Snapshot, zone: string) =>
  snap.def.setup.reduce((n, s) => n + ('deal' in s && s.deal.to === zone ? s.deal.count : 0), 0);

/**
 * Derived from the rules view when the game has one (the server's truth), else from the template id and simple
 * state: hand size vs the deal, the turn marker, and what the viewer did since their turn started.
 */
export function hint(snap: Snapshot, viewer: SeatId, log: RedactedEvent[] = []): Hint {
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const mine = snap.turn === viewer;
  const turn = snap.turn ? (mine ? 'Your turn' : `${name(snap.turn)}'s turn`) : null;
  const plays = snap.seats.some((s) => s.id === viewer && s.plays);
  const base = { turn, glow: [] as string[], endTurn: false };
  const id = snap.def.id;
  const r = snap.rules;

  if (snap.phase === 'ended' || (r?.phase === 'over' && claimPattern(snap.def))) {
    // Bluff: tell each player where they came.
    const place = r && claimPattern(snap.def) && r.winners.length ? r.winners.indexOf(viewer) : null;
    const you = place === null || !plays ? '' : place >= 0 ? ` You finished ${ordinal(place + 1)}.` : ' You are last.';
    return { ...base, turn: null, text: `Game over.${you}` };
  }
  if (snap.phase === 'paused') return { ...base, text: 'Paused by the host.' };

  if (r) {
    if (r.phase === 'summary')
      return { ...base, turn: null, text: r.round < (r.rounds ?? 0) ? `Round ${r.round} is over. The next round deals in a moment.` : `All ${r.round} rounds played. The host decides: end here or keep going.` };
    const claim = claimPattern(snap.def);
    // Bluff plays on until one player is left: winners are finishers, in order.
    if (r.winners.length && !claim) return { ...base, turn: null, text: `${r.winners.map(name).join(' and ')} won!` };
    const b = r.bids;
    if (b && r.phase === 'bid') {
      const blind = b.blind ? ' Blind round: bid without looking at your card.' : '';
      if (!mine || !plays) return { ...base, text: `Bidding: waiting for ${snap.turn ? name(snap.turn) : 'the next player'} to say how many tricks they will win.${blind}` };
      const ban = hookBan(b, r.dealer, viewer);
      return {
        ...base,
        text: ban === null ? `Your bid: how many of the ${b.cards} trick${b.cards === 1 ? '' : 's'} will you win? Tap a number.${blind}` : `You deal, so you bid last. Tap a number (not ${ban}).${blind}`,
      };
    }
    const a = r.auction;
    if (a || b) {
      const who = (s: SeatId | null) => (s ? name(s) : 'Someone');
      if (a && r.phase === 'bid') {
        const high = a.high ? `${who(a.bidder)} ${a.bidder === viewer ? 'have' : 'has'} the high bid, ${a.high}.` : `Nobody has bid yet (opening ${a.opening}).`;
        if (!mine || !plays) return { ...base, text: `Bidding: ${high} Waiting for ${who(snap.turn)}.` };
        return { ...base, text: a.high ? `${high} Bid ${a.high + a.step} or more, or Pass.` : `Your bid: ${a.opening} or more, or Pass. High bidder picks trump and partners.` };
      }
      if (a && r.prompt?.kind === 'chooseTrump')
        return r.prompt.seat === viewer ? { ...base, text: `You won the bid at ${a.high}! Pick trump.` } : { ...base, text: `${who(r.prompt.seat)} won the bid at ${a.high} and is picking trump…` };
      if (a && r.prompt?.kind === 'callPartners')
        return r.prompt.seat === viewer
          ? { ...base, text: `Call ${a.partnerCount} partner card${a.partnerCount > 1 ? 's' : ''}.` }
          : { ...base, text: `${who(r.prompt.seat)} is calling ${a.partnerCount} secret partner card${a.partnerCount > 1 ? 's' : ''}…` };
      if (!mine || !plays) return { ...base, text: `Waiting for ${who(snap.turn)} to play.` };
      // Judgement: remind the player where they stand against their bid.
      const need = b && b.bids[viewer] !== undefined ? ` You bid ${b.bids[viewer]}, won ${b.won[viewer] ?? 0}.` : '';
      const trickZone = (typeof snap.def.turn === 'object' && snap.def.turn.pattern === 'trick' && snap.def.turn.trickZone) || 'trick';
      const led = snap.zones[trickZone]?.cards.find(isVisible);
      const suit = led ? cardText(led.id).slice(-1) : null;
      return { ...base, text: (suit ? `Your turn: drag a ${suit} card to the Middle (no ${suit}? any card).` : 'Your lead: drag any card to the Middle.') + need, glow: [trickZone] };
    }
    if (r.prompt)
      return r.prompt.seat === viewer
        ? { ...base, text: `Choose ${r.prompt.kind === 'chooseTrump' ? 'trump' : 'a suit'} below.` }
        : { ...base, text: `Waiting for ${name(r.prompt.seat)} to choose ${r.prompt.kind === 'chooseTrump' ? 'trump' : 'a suit'}.` };
    if (claim) {
      const place = r.winners.indexOf(viewer);
      if (place >= 0) return { ...base, turn: 'Watching', text: `You finished ${ordinal(place + 1)}! Watching…` };
      const centre = [claim.playTo ?? 'centre'];
      if (r.phase === 'window' && r.claim) {
        const waiting = snap.seats.filter((s) => s.plays && s.id !== r.claim!.seat && !r.passes.includes(s.id) && !r.winners.includes(s.id)).map((s) => name(s.id));
        if (r.claim.seat === viewer) return { ...base, turn: 'Your play', text: `Waiting for ${waiting.join(', ')} to pass or call bluff.`, glow: centre };
        if (r.passes.includes(viewer) || !plays) return { ...base, turn: 'Waiting', text: `Waiting for ${waiting.join(', ')} to decide.`, glow: centre };
        return { ...base, turn: 'Your call', text: `Do you believe ${name(r.claim.seat)}? Call bluff or Pass.`, glow: centre };
      }
      if (!mine) return { ...base, text: snap.turn ? `Waiting for ${name(snap.turn)} to play.` : 'Waiting.' };
      const hand = handRef(snap, viewer);
      const glow = hand ? [zoneKey(hand)] : [];
      if (r.claim?.rank)
        return { ...base, text: `Tap 1–${claim.maxCards ?? 4} cards, drag them onto the pile as ${rankName(r.claim.rank, 2)} (you may lie), or Pass.`, glow };
      // The last rules step was a pass and the claim is gone: everyone passed and the rules cleared the pile.
      const last = log.findLast((e): e is Extract<RedactedEvent, { kind: 'rules' }> => e.kind === 'rules');
      const cleared = last?.action?.type === 'pass' ? 'Everyone passed, so the pile was cleared. ' : '';
      return { ...base, text: `${cleared}New round: tap 1–${claim.maxCards ?? 4} cards, drag them onto the pile, then pick any rank.`, glow };
    }
    if (mine && r.phase === 'draw') return { ...base, text: 'Draw 1 card.', glow: [] };
    if (mine && r.phase === 'discard') return { ...base, text: 'Now discard 1 card: tap it, then Discard.', glow: [] };
    if (mine) return { ...base, text: 'Play a card.' };
    return { ...base, text: snap.turn ? `Waiting for ${name(snap.turn)}.` : 'Waiting.' };
  }

  if (id === 'klondike' || !snap.turn)
    return { ...base, text: id === 'klondike' ? 'Tap a card to see where it can go. Stuck? Tap the Stock.' : 'Move cards as your group agrees.', glow: id === 'klondike' ? ['stock'] : [] };

  if (!mine || !plays) {
    const watch = id === 'rummy-13' ? ' Watch the Discard pile: on your turn you may take its top card.' : '';
    return { ...base, text: `Waiting for ${name(snap.turn)}.${watch}` };
  }

  const since = sinceMyTurn(log, viewer).filter((e) => e.actor === viewer);
  const hand = handRef(snap, viewer);
  const end = { ...base, endTurn: true };
  if (id === 'rummy-13' && hand) {
    const held = (snap.zones[zoneKey(hand)]?.cards.length ?? 0) + (snap.zones[zoneKey({ zone: 'melds', seat: viewer })]?.cards.length ?? 0);
    const start = dealt(snap, hand.zone);
    if (held > start) return { ...end, text: 'Now discard 1 card: tap it in your hand, then Discard.', glow: [zoneKey(hand)] };
    if (since.some((e) => e.kind === 'moved' && e.to.zone === 'discard')) return { ...end, text: 'Done. Tap End turn to pass to the next player.', done: true };
    return { ...end, text: 'Draw 1 card: tap the Draw pile, or the Discard pile to take its top card.', glow: ['draw', 'discard'] };
  }
  if (id.startsWith('teen-patti')) {
    if (since.some((e) => e.kind === 'counter' || (e.kind === 'moved' && !e.to.seat))) return { ...end, text: 'Done. Tap End turn.', done: true };
    return { ...end, text: 'Say your bet out loud and tap Bet, or tap Fold my cards.' };
  }
  return { ...end, text: 'Make your move, then tap End turn.' };
}

/** The last bluff call, told plainly: who called on whom, the cards turned over, who picked up the pile. */
export interface Challenge {
  /** seq of the challenge's `rules` event, to show each reveal once. */
  seq: number;
  caller: SeatId;
  claimer: SeatId;
  claim: string;
  cards: CardId[];
  lied: boolean;
  takerCount: number;
  taker: SeatId;
}

/**
 * Read from the log: the `rules` event whose action is `challenge`, the claim before it, the `flipped` event that
 * showed the cards and the `moved` that took the pile. Null once a newer claim was made (the result is old news).
 */
export function lastChallenge(log: RedactedEvent[]): Challenge | null {
  const at = log.findLastIndex((e) => e.kind === 'rules' && e.action?.type === 'challenge');
  if (at < 0 || log.slice(at + 1).some((e) => e.kind === 'rules' && e.action?.type === 'claim')) return null;
  const ev = log[at] as Extract<RedactedEvent, { kind: 'rules' }>;
  const prev = log.slice(0, at).findLast((e): e is Extract<RedactedEvent, { kind: 'rules' }> => e.kind === 'rules' && !!e.view.claim);
  const claim = prev?.view.claim;
  if (!claim || !ev.actor) return null;
  const from = log.slice(0, at).findLastIndex((e) => e === prev);
  const between = log.slice(from + 1, at);
  const shown = between.find((e): e is Extract<RedactedEvent, { kind: 'flipped' }> => e.kind === 'flipped' && e.cards.some(isVisible));
  const took = between.findLast((e): e is Extract<RedactedEvent, { kind: 'moved' }> => e.kind === 'moved' && !e.from.seat && !!e.to.seat);
  const taker = took?.to.seat ?? ev.actor;
  return {
    seq: ev.seq,
    caller: ev.actor,
    claimer: claim.seat,
    claim: claimText(claim.count, claim.rank),
    cards: shown ? shown.cards.filter(isVisible).map((c) => c.id) : [],
    lied: taker === claim.seat,
    taker,
    takerCount: took?.cards.length ?? 0,
  };
}

/** When the open challenge window closes: the `at` of the claim that opened it + CHALLENGE_SECONDS (as the room arms it). */
export function windowDeadline(log: RedactedEvent[]): number | null {
  const e = log.findLast((e) => e.kind === 'rules' && e.action?.type === 'claim');
  return e ? e.at + CHALLENGE_SECONDS * 1000 : null;
}

type RulesEvent = Extract<RedactedEvent, { kind: 'rules' }>;
/** A rules deadline (packages/rules `deadline`): the `at` of the last `rules` event that started it + its seconds; null if the log no longer has it. */
const startedAt = (log: RedactedEvent[], started: (e: RulesEvent) => boolean, seconds: number) => {
  const e = log.findLast((e): e is RulesEvent => e.kind === 'rules' && started(e));
  return e ? e.at + seconds * 1000 : null;
};
/** The auction winner's trump + partner pick runs out (PICK_SECONDS from the won bid). */
export const pickDeadline = (log: RedactedEvent[]) => startedAt(log, (e) => e.view.prompt?.kind === 'chooseTrump' && !!e.view.auction, PICK_SECONDS);
/** The next round deals (NEXT_ROUND_SECONDS after the round ended). */
export const nextRoundDeadline = (log: RedactedEvent[]) => startedAt(log, (e) => e.view.phase === 'summary', NEXT_ROUND_SECONDS);

/** Whole seconds left before `deadline`, 0…max (clamped: a phone clock ahead of the server must not show 25s of 20). */
export const secondsLeft = (deadline: number, now: number, max = CHALLENGE_SECONDS) => Math.max(0, Math.min(max, Math.ceil((deadline - now) / 1000)));
