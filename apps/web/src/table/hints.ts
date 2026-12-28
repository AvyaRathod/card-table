import { CHALLENGE_SECONDS, NEXT_ROUND_SECONDS, PICK_SECONDS } from '@cardtable/rules';
import { type CardId, type RedactedEvent, type SeatId, type Snapshot, zoneKey, type Rank } from '@cardtable/schema';
import { COLOURS, cardText, claimPattern, claimText, handRef, isColourDeck, isVisible, ordinal, rankName, seatName, suitSymbol, unplayable } from './model';

/** The "what to do now" line: whose turn, a game-specific next step for the viewer, and the zones (keys) to highlight. */
export interface Hint {
  /** "Your turn", "Asha's turn", or null when the game has no turns (Solitaire). */
  turn: string | null;
  text: string;
  glow: string[];
  /** Show the End turn button (your turn in a game where turns don't pass by themselves). */
  endTurn: boolean;
}

/**
 * Derived from the rules view when the game has one (the server's truth), else from
 * the turn marker.
 */
export function hint(snap: Snapshot, viewer: SeatId, log: RedactedEvent[] = []): Hint {
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const mine = snap.turn === viewer;
  const turn = snap.turn ? (mine ? 'Your turn' : `${name(snap.turn)}'s turn`) : null;
  const plays = snap.seats.some((s) => s.id === viewer && s.plays);
  const base = { turn, glow: [] as string[], endTurn: false };
  const r = snap.rules;

  if (snap.phase === 'ended' || (r?.phase === 'over' && claimPattern(snap.def))) {
    // Bluff: tell each player where they came.
    const place = r && claimPattern(snap.def) && r.winners.length ? r.winners.indexOf(viewer) : null;
    const you = place === null || !plays ? '' : place >= 0 ? ` · You: ${ordinal(place + 1)}` : ' · You: last';
    return { ...base, turn: null, text: `Game over${you}` };
  }
  if (snap.phase === 'paused') return { ...base, text: 'Paused' };

  if (r) {
    if (r.phase === 'summary') return { ...base, turn: null, text: '' }; // the round summary says it all
    const claim = claimPattern(snap.def);
    // Bluff plays on until one player is left: winners are finishers, in order.
    if (r.winners.length && !claim) return { ...base, turn: null, text: `${r.winners.map(name).join(' and ')} won!` };
    const b = r.bids;
    // Judgement bidding: your bid chips and the others' "bidding…" tag say it.
    if ((b || r.hearts) && r.phase === 'bid') return { ...base, text: '' };
    if (r.hearts && mine && plays) {
      const led = snap.zones.trick?.cards.find(isVisible);
      const forced = !led && unplayable(snap, viewer).size > 0;
      return { ...base, text: forced ? 'Lead the 2♣: it always starts' : led ? `Play a ${cardText(led.id).slice(-1)} (any if none)` : 'Lead any card (a heart only once one has been played)', glow: ['trick'] };
    }
    const a = r.auction;
    if (a || b) {
      const who = (s: SeatId | null) => (s ? name(s) : 'Someone');
      // Auction: the strip (high bid) and your bid panel say it.
      if (a && r.phase === 'bid') return { ...base, text: '' };
      if (a && r.prompt?.kind === 'chooseTrump') return { ...base, text: r.prompt.seat === viewer ? '' : `${who(r.prompt.seat)} picks trump…` };
      if (a && r.prompt?.kind === 'callPartners') return { ...base, text: r.prompt.seat === viewer ? '' : `${who(r.prompt.seat)} calls partners…` };
      if (!mine || !plays) return { ...base, text: '' };
      const trickZone = (typeof snap.def.turn === 'object' && snap.def.turn.pattern === 'trick' && snap.def.turn.trickZone) || 'trick';
      const led = snap.zones[trickZone]?.cards.find(isVisible);
      const suit = led ? cardText(led.id).slice(-1) : null;
      return { ...base, text: suit ? `Play a ${suit} (any if none)` : b?.spades ? 'Lead a card (a spade only once one has been played)' : 'Lead any card', glow: [trickZone] };
    }
    if (r.whist) {
      if (!mine || !plays) return { ...base, text: '' };
      const led = snap.zones.trick?.cards.find(isVisible);
      const up = snap.zones.up?.cards.find(isVisible);
      if (r.whist.stage === 'collect') return { ...base, text: `Play any card${up ? `: the winner takes ${cardText(up.id)}` : ''}`, glow: ['trick'] };
      return { ...base, text: led ? `Play a ${cardText(led.id).slice(-1)} (any if none)` : 'Lead any card', glow: ['trick'] };
    }
    if (r.prompt) {
      const what = r.prompt.kind === 'chooseTrump' ? 'trump' : r.prompt.kind === 'swapHands' ? 'a hand to swap with' : isColourDeck(snap.def) ? 'a colour' : 'a suit';
      return r.prompt.seat === viewer ? { ...base, text: `Choose ${what}` } : { ...base, text: `${name(r.prompt.seat)} picks ${what}…` };
    }
    if (claim) {
      const place = r.winners.indexOf(viewer);
      if (place >= 0) return { ...base, turn: 'Watching', text: `You finished ${ordinal(place + 1)}!` };
      const centre = [claim.playTo ?? 'centre'];
      // The call-bluff popup / waiting pill says it.
      if (r.phase === 'window' && r.claim)
        return { ...base, turn: r.claim.seat === viewer ? 'Your play' : r.passes.includes(viewer) || !plays ? 'Waiting' : 'Your call', text: '', glow: centre };
      if (!mine) return { ...base, text: '' };
      const hand = handRef(snap, viewer);
      const glow = hand ? [zoneKey(hand)] : [];
      if (r.claim?.rank) return { ...base, text: `Play as ${rankName(r.claim.rank, 2)}, or Pass`, glow };
      // The last rules step was a pass and the claim is gone: everyone passed and the rules cleared the pile.
      const last = log.findLast((e): e is Extract<RedactedEvent, { kind: 'rules' }> => e.kind === 'rules');
      const cleared = last?.action?.type === 'pass' ? 'Pile cleared · ' : '';
      return { ...base, text: `${cleared}New round: any rank`, glow };
    }
    if (mine && r.phase === 'draw') return { ...base, text: 'Draw a card', glow: [] };
    if (mine && r.phase === 'discard') return { ...base, text: 'Discard a card', glow: [] };
    // Last Card: the suit an 8 (or colour a Wild) named, and a stacked draw waiting on the player to move.
    const colour = isColourDeck(snap.def);
    const suit = !r.chosenSuit ? '' : colour ? `Colour is ${COLOURS[r.chosenSuit].name} ${COLOURS[r.chosenSuit].glyph}` : `Suit is ${suitSymbol(r.chosenSuit)}`;
    // Liar's: the call-it popup / waiting pill says it.
    if (r.phase === 'window') return { ...base, turn: r.claim?.seat === viewer ? 'Your play' : 'Your call', text: '' };
    if (r.drawStack && r.stackChallenge) return { ...base, text: [suit, mine ? `Wild +${r.drawStack} on you: Challenge, or draw ${r.drawStack}` : `+${r.drawStack} waiting`].filter(Boolean).join(' · ') };
    if (r.drawStack) return { ...base, text: [suit, mine ? `${colour ? 'Stack it' : 'Play a 2'}, or draw ${r.drawStack}` : `+${r.drawStack} waiting`].filter(Boolean).join(' · ') };
    const liar = typeof snap.def.turn === 'object' && snap.def.turn.pattern === 'play-or-draw' && snap.def.turn.liar;
    if (mine) return { ...base, text: [suit, liar ? 'Play a card face down, or draw' : 'Play a card'].filter(Boolean).join(' · ') };
    return { ...base, text: suit };
  }

  if (!snap.turn) return { ...base, text: '', glow: [] };

  if (!mine || !plays) return { ...base, text: '' };

  return { ...base, endTurn: true, text: '' };
}

/** The last bluff call, told plainly: who called on whom, the cards turned over, who picked up the pile. */
export interface Challenge {
  /** seq of the challenge's `rules` event, to show each reveal once. */
  seq: number;
  caller: SeatId;
  claimer: SeatId;
  claim: string;
  /** The number claimed. */
  rank: Rank | null;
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
    rank: claim.rank,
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
