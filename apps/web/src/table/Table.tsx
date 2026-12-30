'use client';
import { Avatar } from '../avatar/Avatar';
import { LeaveButton } from './party';
import { type CardId, type GameDef, type GameIntent, type Rank, type RedactedEvent, type RulesIntent, type SeatId, type Snapshot, type ViewCard, type ZoneDef, type ZoneRef, counterKey, zoneKey } from '@cardtable/schema';
import { CHALLENGE_SECONDS } from '@cardtable/rules';
import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CardFace, DeckBack } from './Card';
import { BluffDock, BluffReveal, BluffStory, type DockMode, SWEEP_MS, useNow } from './Bluff';
import { bluffMoments, bluffSpots, claimedSoFar, handStacks, holding, many, nextIn, rankOf, ranksName, roundPlays, say } from './bluffPlays';
import { type Challenge, hint, lastChallenge, secondsLeft, windowDeadline } from './hints';
import {
  type Action,
  type Selection,
  can,
  cardActions,
  cardText,
  claimPattern,
  claimText,
  fanArc,
  fanRows,
  handRef,
  isColourDeck,
  unplayable,
  COLOURS,
  isVisible,
  liarPattern,
  ordinal,
  pileActions,
  rankName,
  sameZone,
  seatName,
  crowdSpots,
  seatSpots,
  sortedOrder,
  stillIn,
  toPick,
  tossOf,
  trickPattern,
  lastTrick,
  zoneHelp,
  zoneLabel,
} from './model';
import { AuctionResult, AuctionStrip, BidPanel, HandToast, PartnerPicker, SecretNote, TrumpPicker, auctionSend } from './KaaliTeeri';
import { BidChips, BidsStrip, NextRound, bidLine, partnerOf } from './Judgement';
import { WhistStrip } from './Whist';
import { HeartsPass, HeartsStrip, passLine } from './Hearts';
import { RoundSummary, Scoreboard, winLine, winnersOf } from './Rounds';
import { OrientationPrompt } from './Orientation';
import { ResultPage } from './Result';
import { RulesSheet } from './Rules';
import { type TurnSound, shouldChime, turnChime, unlockAudio } from './sound';

export interface TableProps {
  def: GameDef;
  snapshot: Snapshot;
  viewer: SeatId;
  send: (intent: GameIntent) => void;
  /** Rules answers (claim, challenge, pass, chooseSuit…), for games with `turn`/`rules`. */
  sendRules?: (intent: RulesIntent) => void;
  log?: RedactedEvent[];
  /** Live connection per seat (online rooms); omitted = unknown, no dot shown. */
  online?: Record<SeatId, boolean>;
  /** Host-only menu, shown in the guide bar next to Rules. */
  hostMenu?: ReactNode;
  /** Game night: the wins so far, on the leaderboard page. */
  night?: ReactNode;
  /** Buttons for a finished game (play again, change game), shown under the standings. */
  afterGame?: ReactNode;
  /** The game (or its last round) has just ended and the player is still looking at the table: the scores wait. */
  looking?: boolean;
  /** Show the first-game tour (default true). */
  coach?: boolean;
  /** Chime on a new turn: yours only (online, default), anyone's (pass-and-play), or never. */
  turnSound?: TurnSound;
  /** When the running clock (turn timer) runs out; null = no timer. */
  turnAt?: number | null;
}

const COACH_KEY = 'cardtable.coach.v1';
const COACH = [
  { at: 'mine', title: 'Your cards', text: 'Only you see them. Tap to pick, drag onto a pile to play.' },
  { at: 'table', title: 'The table', text: 'Shared piles. A pile lights up when you can drop on it.' },
  { at: 'guide', title: 'Rules', text: 'Tap ? any time.' },
] as const;
/** Pointer travel (px) before a press on a hand card becomes a drag instead of a tap. */
const DRAG_START = 8;
const REVEAL_MS = 4000;
/** Bluff's reveal turns the cards over one by one first, so it stays a little longer. */
const BLUFF_REVEAL_MS = 5200;
/** Cards you just picked up stay marked for this long. */
const FRESH_MS = 6500;
/** Bluff: from this many cards on, the hand can also be shown as stacks of one number. */
const BIG_HAND = 12;
/** The turn toast's whole life; the CSS fade (`toast` keyframes) runs for the same 2s. */
const TOAST_MS = 2000;

type Focus = { sel: Selection; pile?: false } | { pile: ZoneRef; sel?: undefined } | null;

/** The table screen (R5–R8): a "what to do now" line, opponents, shared piles, your cards, and a named-action bar. */
export function Table({ def, snapshot: snap, viewer, send, sendRules, log = [], online, hostMenu, afterGame, night, looking, coach = true, turnSound = 'mine', turnAt = null }: TableProps) {
  const [focus, setFocus] = useState<Focus>(null);
  /** Bluff, leading a round: the number picked in the row, and whether cards were dropped on the pile before one was. */
  const [leadRank, setLeadRank] = useState<Rank | null>(null);
  const [askRank, setAskRank] = useState(false);
  const [stacked, setStacked] = useState(false);
  const [drag, setDrag] = useState<{ x: number; y: number; over: string | null; sel: Selection } | null>(null);
  const dragRef = useRef<{ id: number; x0: number; y0: number; ref: ZoneRef; pos: number; sel: Selection | null } | null>(null);
  const dragEnded = useRef(0);
  const [turnToast, setTurnToast] = useState<string | null>(null);
  const [revealDone, setRevealDone] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tourStep, setTour] = useState(-1);
  const tour = snap.phase === 'playing' ? tourStep : -1; // a pause or the end of the game takes over the screen
  const closeRules = useCallback(() => setRulesOpen(false), []);

  const players = snap.seats.filter((s) => s.plays);
  const me = players.findIndex((s) => s.id === viewer);
  const opponents = me < 0 ? players : [...players.slice(me + 1), ...players.slice(0, me)]; // clockwise from the seat after you
  // Kaali Teeri's / Judgement's won piles are face down and the points / tricks show on each player: they stay off the table.
  const wonOff = snap.rules?.auction || snap.rules?.bids || snap.rules?.hearts || snap.rules?.whist ? (trickPattern(def)?.wonZone ?? 'won') : null;
  const eachZones = def.zones.filter((z) => z.owner === 'each' && z.id !== wonOff);
  const hand = handRef(snap, viewer);
  const hasHand = !!hand;
  // The last trick is swept as the game ends: it stays on the felt while the player looks.
  const trickZone = looking && snap.rules ? trickPattern(def) && (trickPattern(def)!.trickZone ?? 'trick') : null;
  const cardsOf = (ref: ZoneRef): ViewCard[] => (trickZone && ref.zone === trickZone ? lastTrick(log, trickZone) : (snap.zones[zoneKey(ref)]?.cards ?? []));
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const h = hint(snap, viewer, log);
  const rv = snap.rules;
  /** Kaali Teeri: the auction (bid, trump, partner cards) before the tricks. */
  const auction = rv?.auction;
  const kt = auctionSend(sendRules);
  /** Judgement: exact trick bids, many rounds. */
  const bids = rv?.bids;
  /** Hearts: pass 3, avoid points (scored negative), many rounds. */
  const hearts = rv?.hearts;
  /** German Whist: win cards, then the tricks that count. */
  const whist = rv?.whist;
  const [scoresOpen, setScoresOpen] = useState(false);
  // Blind round: nobody looks at their card until every bid is in.
  const blindNow = !!bids?.blind && rv?.phase === 'bid';
  const claim = claimPattern(def);
  const challenge = claim ? lastChallenge(log) : null;
  /** Last Card: Liar's face-down plays, and the outcome of the last call (Liar's or a Wild +4 challenge). */
  const liar = liarPattern(def);
  const called = !claim && rv?.called ? rv.called : null;
  const calledSeq = called ? (log.findLast((e) => e.kind === 'rules' && e.action?.type === 'challenge')?.seq ?? 0) : 0;
  const [calledDone, setCalledDone] = useState(0);
  const showCalled = called && calledSeq > calledDone ? called : null;
  useEffect(() => {
    if (!showCalled) return;
    const t = setTimeout(() => setCalledDone(calledSeq), REVEAL_MS);
    return () => clearTimeout(t);
  }, [calledSeq, !!showCalled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rules-run trick games (Kaali Teeri) play like Bluff: drag (or tap) your card onto one pile, no button bar.
  const trick = rv ? trickPattern(def) : null;
  const dragPlay = !!claim || !!trick;
  const pileRef: ZoneRef | null = claim ? { zone: claim.playTo ?? 'centre' } : trick ? { zone: trick.trickZone ?? 'trick' } : null;
  // Zones nobody acts on stay off the table: Bluff's cleared cards are out of the game.
  // Judgement deals only part of the deck: the rest sits out the round.
  // While bidding, the empty Middle gives its space to the bid chips.
  const offTable = new Set(
    claim ? [claim.clearTo ?? 'out'] : rv?.bids || rv?.hearts ? [def.zones.find((z) => z.owner === 'table')!.id, ...(rv.phase === 'bid' ? [trickPattern(def)?.trickZone ?? 'trick'] : [])] : [],
  );
  // Bluff plays on until one player is left: rules.winners are the finished players, in finishing order.
  const finished = (s: SeatId | null) => !!claim && !!s && !!rv?.winners.includes(s);
  const placeOf = (s: SeatId) => ordinal(rv!.winners.indexOf(s) + 1);
  /** Bluff: everyone's plays this round, and who is up after the player to move. */
  const plays = claim ? roundPlays(log) : [];
  const nextUp = claim && snap.phase === 'playing' ? nextIn(players.map((s) => s.id), snap.turn, rv?.winners ?? []) : null;
  const over = !!claim && !!rv && (rv.phase === 'over' || snap.phase === 'ended');
  const [standingsClosed, setStandingsClosed] = useState(false);

  // Seats around the table: you at the bottom, the others left → top → right in turn order.
  const spots = claim ? bluffSpots(opponents.length) : seatSpots(opponents.length);
  const crowd = !claim && opponents.length > 3 ? crowdSpots(opponents.length) : null;
  /** Unit vector from the table's centre toward a seat (you = straight down): where its cards come from and land. */
  const dirOf = (s: SeatId | null | undefined): { x: number; y: number } | null => {
    if (!s) return null;
    if (s === viewer) return { x: 0, y: 1 };
    const at = spots[opponents.findIndex((o) => o.id === s)];
    if (!at) return null;
    const v = { x: at.x - 0.5, y: (at.y - 0.5) * 0.8 };
    const len = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / len, y: v.y / len };
  };
  /** Who played into `key`: the latest move of card `id` there, or (no id) the latest move there at all. */
  const playedBy = (key: string, id?: string): SeatId | null => {
    const moves = log.filter((e): e is Extract<RedactedEvent, { kind: 'moved' }> => e.kind === 'moved' && zoneKey(e.to) === key);
    const m = id ? moves.findLast((e) => e.cards.some((c) => isVisible(c) && c.id === id)) : moves.at(-1);
    return m ? (m.from.seat ?? m.actor) : null;
  };
  /** A trick's cards in play order were laid by the seats before the one to play now (when the log is short). */
  const trickSeat = (pos: number, n: number): SeatId | null => {
    const t = players.findIndex((s) => s.id === snap.turn);
    return t < 0 ? null : players[(((t - n + pos) % players.length) + players.length) % players.length]!.id;
  };

  // First game on this device: a 3-step tour. Storage can throw (private mode); then just skip it.
  useEffect(() => {
    if (!coach || !hasHand) return; // the tour points at your cards; Solitaire has none
    try {
      if (!localStorage.getItem(COACH_KEY)) setTour(0);
    } catch {}
  }, [coach, hasHand]);
  useEffect(() => {
    if (tour < 0) return;
    const at = { mine: '.mine', table: '.table-area', guide: '.guide' }[COACH[tour]!.at];
    document.querySelector(at)?.scrollIntoView?.({ block: 'center' });
  }, [tour]);
  const endTour = () => {
    setTour(-1);
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {}
  };

  // A changed table can make the current selection (and a drag of it) stale.
  useEffect(() => {
    setFocus(null);
    setLeadRank(null);
    setAskRank(false);
    dragRef.current = null;
    setDrag(null);
  }, [snap.seq]);
  // Whose turn: a pill that pops in at the top and fades (the current player's chip stays highlighted).
  // Not during a bluff-call window: the turn still sits with the claimer and the popup says what is happening.
  const turnText = snap.turn && snap.phase === 'playing' && rv?.phase !== 'window' && rv?.phase !== 'summary' && !(hearts && rv?.phase === 'bid') && !finished(snap.turn) ? (snap.turn === viewer ? 'Your turn' : `${name(snap.turn)}'s turn`) : null;
  // After a wild the pill sits over the banner naming the colour, so it says the colour too.
  const wanted = turnText && isColourDeck(def) && rv?.chosenSuit ? ` · ${COLOURS[rv.chosenSuit].name} ${COLOURS[rv.chosenSuit].glyph}` : '';
  useEffect(() => {
    setTurnToast(claim ? null : turnText); // Bluff's bar above the hand says whose turn it is, all the time
    if (!turnText || claim) return;
    const t = setTimeout(() => setTurnToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [turnText]);
  // …with a soft chime when the turn really moved (a live turn event, not the first render or a reconnect snapshot).
  const lastTurn = useRef<{ turn: SeatId | null; seq: number } | null>(null);
  useEffect(() => {
    if (!finished(snap.turn) && shouldChime(turnSound, viewer, lastTurn.current, snap.turn, log, Date.now())) {
      turnChime();
      if (claim && snap.turn === viewer) navigator.vibrate?.(60);
    }
    lastTurn.current = { turn: snap.turn, seq: snap.seq };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per committed change of seq/turn
  }, [snap.turn, snap.seq]);
  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);
  // A quick next play must not cut the reveal short: the call is kept until it has been shown.
  const [heldCall, setHeldCall] = useState<Challenge | null>(null);
  useEffect(() => {
    if (challenge) setHeldCall(challenge);
  }, [challenge?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const call = challenge ?? heldCall;
  const revealing = call && call.seq > revealDone ? call : null;
  /** The call whose pile has reached its new owner: only then do their cards count up. */
  const [sweptSeq, setSwept] = useState(0);
  useEffect(() => {
    if (!revealing) return;
    const { seq } = revealing;
    const s = setTimeout(() => setSwept(seq), SWEEP_MS);
    const t = setTimeout(() => setRevealDone(seq), BLUFF_REVEAL_MS);
    return () => (clearTimeout(s), clearTimeout(t));
  }, [revealing?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cards that join your hand after the deal are marked for a while, so you see what the pile gave you.
  const handIds = claim && hand ? cardsOf(hand).filter(isVisible).map((c) => c.id) : [];
  const hadCards = useRef<Set<CardId> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<CardId>>(new Set());
  useLayoutEffect(() => {
    const had = hadCards.current;
    hadCards.current = new Set(handIds);
    const got = had?.size ? handIds.filter((id) => !had.has(id)) : [];
    if (!got.length) return;
    setFresh(new Set(got));
  }, [snap.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), FRESH_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  // The game was seen from its first play: the cards are dealt in, and the end can look back on all of it.
  const [fromStart] = useState(() => !!claim && !!rv && !rv.claim && !rv.winners.length && !log.some((e) => e.kind === 'rules' && e.action) && [claim.playTo ?? 'centre', claim.clearTo ?? 'out'].every((z) => !snap.zones[z]?.cards.length));
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const clear = () => (setFocus(null), setAskRank(false));
  /** Bluff: send the claim, or ask for the rank first when this play leads a new round. */
  const fixedRank = claim && claim.sameClaim !== false ? (rv?.claim?.rank ?? null) : null;
  const sendClaim = (s: Selection, rank: Rank) => {
    const cards = cardsOf(s.ref);
    sendRules?.({ type: 'claim', cards: s.positions.map((p) => cards[p]!).filter(isVisible).map((c) => c.id), rank });
    clear();
  };
  const runOn = (s: Selection, a: Action) => {
    if (a.claim && liar) {
      const cards = cardsOf(s.ref);
      sendRules?.({ type: 'claim', cards: s.positions.map((p) => cards[p]!).filter(isVisible).map((c) => c.id) });
      return clear();
    }
    if (a.claim) {
      // Leading: nothing goes down until you said what it is. The cards stay picked and the number row asks.
      const rank = fixedRank ?? leadRank;
      return rank ? sendClaim(s, rank) : (setFocus({ sel: s }), setAskRank(true));
    }
    if (a.intent) send(a.intent);
    clear();
  };
  const run = (a: Action) => (focus?.sel ? runOn(focus.sel, a) : (a.intent && send(a.intent), clear()));
  /** Why the selected cards can't go on `ref` right now, in plain words. */
  const whyNot = (s: Selection, ref: ZoneRef) => {
    if (trick && pileRef && sameZone(ref, pileRef)) {
      if (snap.turn !== viewer) return 'Not your turn';
      if (s.positions.length > 1) return 'One card at a time';
    }
    if (claim && pileRef && sameZone(ref, pileRef)) {
      if (rv?.phase === 'window') return 'Wait for bluff calls';
      if (snap.turn !== viewer) return 'Not your turn';
      if (s.positions.length > (claim.maxCards ?? 4)) return `Play 1–${claim.maxCards ?? 4} cards`;
    }
    return `Can't go on ${zoneLabel(snap, viewer, ref)}`;
  };
  /** Selected cards dropped (or tapped) onto a pile: the matching action, or a reason. */
  const dropOn = (s: Selection, ref: ZoneRef) => {
    const a = cardActions(snap, viewer, s).find((a) => a.to && sameZone(a.to, ref));
    if (a) return runOn(s, a);
    setNotice(whyNot(s, ref));
  };
  const sel = focus?.sel ?? null;
  const solo = !hand; // no hand (Solitaire): tapping a pile picks up its top card
  const actions: Action[] = focus
    ? focus.sel
      ? [...cardActions(snap, viewer, focus.sel), ...(solo && def.zones.find((z) => z.id === focus.sel.ref.zone)?.layout === 'stack' ? pileActions(snap, viewer, focus.sel.ref) : [])]
      : pileActions(snap, viewer, focus.pile)
    : [];

  const tapZone = (ref: ZoneRef, z: ZoneDef) => {
    if (Date.now() - dragEnded.current < 400) return; // the click that ends a drag
    setNotice(null);
    if (sel && !sameZone(sel.ref, ref)) {
      // Tap a pile to send the selected cards there (the keyboard / no-drag way to play).
      const a = cardActions(snap, viewer, sel).find((a) => a.to && sameZone(a.to, ref));
      if (a) return runOn(sel, a);
      setNotice(whyNot(sel, ref));
      return dragPlay ? undefined : clear();
    }
    if (focus && ((focus.sel && sameZone(focus.sel.ref, ref)) || (focus.pile && sameZone(focus.pile, ref)))) return clear();
    if (z.layout !== 'stack') return;
    // The rules move Bluff's pile; tapping it alone only explains how to play onto it.
    if (pileRef && sameZone(ref, pileRef))
      return setNotice(snap.turn === viewer && rv?.phase === 'play' ? 'Pick cards, then drag here' : null);
    const top = cardsOf(ref).length - 1;
    if (solo && top >= 0 && can(snap, viewer, ref, 'take', [top])) return setFocus({ sel: { ref, positions: [top] } });
    setFocus({ pile: ref });
  };

  const tapCard = (ref: ZoneRef, z: ZoneDef, pos: number) => {
    if (Date.now() - dragEnded.current < 400) return;
    setNotice(null);
    if ((sel && !sameZone(sel.ref, ref)) || z.layout === 'stack') return tapZone(ref, z);
    const mineZone = hand && sameZone(hand, ref);
    if (!mineZone && !can(snap, viewer, ref, 'take', [pos]) && !can(snap, viewer, ref, 'look')) {
      setNotice(ref.seat ? `${name(ref.seat)}'s cards` : `Can't move ${zoneLabel(snap, viewer, ref)}`);
      return;
    }
    setAskRank(false);
    // A spread pile (Solitaire column) moves as a run: a card and everything on top of it.
    if (z.layout === 'spread') {
      const n = cardsOf(ref).length;
      const run = Array.from({ length: n - pos }, (_, i) => pos + i);
      return setFocus(sel && sel.positions[0] === pos ? null : { sel: { ref, positions: run } });
    }
    // A trick is one card at a time: a new tap replaces the selection.
    const positions = sel?.positions.includes(pos) ? sel.positions.filter((p) => p !== pos) : trick ? [pos] : [...(sel?.positions ?? []), pos];
    setFocus(positions.length ? { sel: { ref, positions } } : null);
  };

  // ---- drag to play: press a hand card, move, drop the whole selection on a pile ----
  const targetsOf = (s: Selection) => new Set(cardActions(snap, viewer, s).flatMap((a) => (a.to ? [zoneKey(a.to)] : [])));
  const zoneAt = (x: number, y: number) => (document.elementFromPoint?.(x, y)?.closest('[data-zone]') as HTMLElement | null)?.dataset.zone ?? null;
  const refOf = (key: string): ZoneRef => {
    const [zone, seat] = key.split('@');
    return seat ? { zone: zone!, seat } : { zone: zone! };
  };
  // Window listeners outlive this render: they call through `live` for current state.
  const live = useRef({ grab: (_r: ZoneRef, _p: number): Selection | null => null, over: (_x: number, _y: number, _s: Selection): string | null => null, drop: (_x: number, _y: number, _s: Selection) => {} });
  live.current = {
    grab: (ref, pos) => {
      const mine = sel && sameZone(sel.ref, ref) && !trick ? sel.positions : [];
      const s = { ref, positions: mine.includes(pos) ? mine : [...mine, pos] };
      setNotice(null);
      setAskRank(false);
      setFocus({ sel: s });
      return s;
    },
    over: (x, y, s) => {
      const key = zoneAt(x, y);
      return key && targetsOf(s).has(key) ? key : null;
    },
    drop: (x, y, s) => {
      const key = zoneAt(x, y);
      if (key && key !== zoneKey(s.ref)) dropOn(s, refOf(key)); // dropped anywhere else: the drag is just cancelled
    },
  };
  const onCardDown = (ref: ZoneRef, pos: number, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const id = e.pointerId;
    dragRef.current = { id, x0: e.clientX, y0: e.clientY, ref, pos, sel: null };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d || ev.pointerId !== id) return;
      if (!d.sel) {
        if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_START) return;
        d.sel = live.current.grab(d.ref, d.pos);
      }
      if (d.sel) setDrag({ x: ev.clientX, y: ev.clientY, over: live.current.over(ev.clientX, ev.clientY, d.sel), sel: d.sel });
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const d = dragRef.current;
      dragRef.current = null;
      if (!d?.sel) return; // never moved: a plain tap, handled by onClick
      dragEnded.current = Date.now();
      setDrag(null);
      if (ev.type === 'pointerup') live.current.drop(ev.clientX, ev.clientY, d.sel);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const dragTargets = drag ? targetsOf(drag.sel) : null;

  const zone = (z: ZoneDef, seat: SeatId | undefined, opts: { mini?: boolean } = {}) => {
    const ref: ZoneRef = seat ? { zone: z.id, seat } : { zone: z.id };
    const key = zoneKey(ref);
    const isClaimPile = claim && z.id === (claim.playTo ?? 'centre');
    const isTrick = !!trick && !seat && z.id === (trick.trickZone ?? 'trick');
    // The pile you play on is cards tossed on the felt: Bluff's in a heap, a trick's toward each player's side.
    const toss: TossProps | undefined =
      isClaimPile || isTrick
        ? {
            trick: isTrick,
            from: (c, p, n) => dirOf(isTrick ? (playedBy(key, isVisible(c) ? c.id : undefined) ?? trickSeat(p, n)) : playedBy(key)),
          }
        : undefined;
    return (
      <Zone
        key={key}
        toss={toss}
        z={z}
        label={opts.mini ? (zoneHelp(def, z.id)?.name ?? z.id) : zoneLabel(snap, viewer, ref)}
        badge={isClaimPile && rv?.claim?.rank ? rankName(rv.claim.rank, 2) : undefined}
        cards={blindNow && hand && sameZone(ref, hand) ? cardsOf(ref).map(() => ({ hidden: true as const })) : cardsOf(ref)}
        zoneKey={key}
        selected={sel && sameZone(sel.ref, ref) ? sel.positions : []}
        dragging={drag && sameZone(drag.sel.ref, ref) ? drag.sel.positions : []}
        target={dragTargets ? dragTargets.has(key) : !!sel && !sameZone(sel.ref, ref) && cardActions(snap, viewer, sel).some((a) => a.to && sameZone(a.to, ref))}
        over={drag?.over === key}
        onCardDown={hand && sameZone(ref, hand) ? (p, e) => onCardDown(ref, p, e) : undefined}
        focused={!!focus?.pile && sameZone(focus.pile, ref)}
        off={unplayable(snap, viewer)}
        glow={!focus && h.glow.includes(key)}
        mini={opts.mini}
        hand={claim && hand && sameZone(ref, hand) ? { fresh, late: !!revealing && revealing.taker === viewer, match: fixedRank && !finished(viewer) && (snap.turn === viewer || rv?.phase === 'window') ? fixedRank : null, stacked: stacked && cardsOf(ref).length >= BIG_HAND, deal: fromStart && !plays.length && !fresh.size } : undefined}
        onZone={() => tapZone(ref, z)}
        onCard={(p) => tapCard(ref, z, p)}
      />
    );
  };

  // Counters: table ones (Pot) in the middle, per-seat ones (chips, points) on each player.
  const tableCounters = def.counters.filter((c) => c.owner === 'table');
  // The auction's score is only shown at the end (AuctionResult).
  const seatCounters = def.counters.filter((c) => c.owner === 'each' && !((auction || bids || hearts) && c.id === 'score'));
  const value = (counter: string, seat?: SeatId) => snap.counters[counterKey({ counter, seat })] ?? 0;
  const betting = seatCounters.some((c) => c.id === 'chips') && tableCounters.some((c) => c.id === 'pot');
  const bet = (n: number) => {
    send({ type: 'counter', counter: { counter: 'chips', seat: viewer }, delta: -n });
    send({ type: 'counter', counter: { counter: 'pot' }, delta: n });
  };
  const takePot = () => {
    const pot = value('pot');
    send({ type: 'counter', counter: { counter: 'pot' }, delta: -pot });
    send({ type: 'counter', counter: { counter: 'chips', seat: viewer }, delta: pot });
  };

  // Your hand's own tools: sort (beside your seat), show and fold (actions, in the thumb dock).
  const handTools = (acts: boolean): ReactNode[] => {
    if (!hand) return [];
    const cards = cardsOf(hand);
    const out: ReactNode[] = [];
    const btn = (label: string, onClick: () => void, shown: ReactNode = label) => (
      <button key={label} type="button" className={`btn small${acts ? '' : ' tool'}`} aria-label={label} title={label} onClick={onClick}>
        {shown}
      </button>
    );
    if (acts) {
      if (!rv && cards.some((c) => !isVisible(c) || !c.faceUp) && can(snap, viewer, hand, 'take')) out.push(btn('Show my cards', () => send({ type: 'reveal', zone: hand })));
      for (const z of def.zones) {
        const label = zoneHelp(def, z.id)?.wholeHand;
        if (label && cards.length && z.owner === 'table' && can(snap, viewer, { zone: z.id }, 'put', undefined, false))
          out.push(btn(label, () => confirm(`${label}? You sit out the rest of this round.`) && send({ type: 'move', from: hand, to: { zone: z.id }, cards: toPick(cards, [...cards.keys()]), faceUp: false })));
      }
      return out;
    }
    if (cards.length > 1 && cards.every(isVisible) && can(snap, viewer, hand, 'reorder')) {
      const ids = cards.map((c) => c.id);
      const cc = isColourDeck(def);
      out.push(btn(cc ? 'Sort by colour' : 'Sort by suit', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'suit') }), <><span className="tool-k">Sort</span> {cc ? '▲●' : <><span className="red-ink">♥</span>♠</>}</>));
      out.push(btn(cc ? 'Sort by number' : 'Sort by rank', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'rank') }), <><span className="tool-k">Sort</span> {cc ? '0‑9' : 'A‑K'}</>));
    }
    return out;
  };

  const pass = !claim && rv?.phase === 'play' && snap.turn === viewer && rv.claim && sendRules;
  /** A Wild +4 on you (Last Card Classic): Challenge it or take the cards. */
  const four = rv?.stackChallenge && snap.turn === viewer && !rv.prompt && sendRules ? rv.drawStack : null;
  const guideText = claim && snap.phase === 'playing' && me >= 0 && !finished(viewer) ? '' : sel && dragPlay && targetsOf(sel).size ? `Drag onto the ${zoneLabel(snap, viewer, pileRef!)}` : h.text;

  // Every control you act with sits under your thumb: above your hand when upright, a right-edge column when sideways (CSS).
  const acts = handTools(true);
  const bidNow = rv?.phase === 'bid' && snap.turn === viewer && !!sendRules;
  const passNow = !!hearts && rv?.phase === 'bid' && me >= 0 && !!sendRules;
  const showBar = !!focus && !dragPlay;
  /** Bluff: one bar and two buttons above the hand say everything, whoever's moment it is. */
  const bluffDock = () => {
    if (!claim || !rv || !sendRules || snap.phase !== 'playing') return null;
    const c = rv.claim;
    const inWindow = rv.phase === 'window' && !!c;
    const out = finished(viewer) || me < 0;
    const mode: DockMode = inWindow ? (!out && c.seat !== viewer && !rv.passes.includes(viewer) ? 'judge' : 'wait') : snap.turn === viewer && !out && rv.phase === 'play' ? (fixedRank ? 'follow' : 'lead') : 'idle';
    const cards = hand ? cardsOf(hand) : [];
    const picked = sel && hand && sameZone(sel.ref, hand) ? sel.positions.map((p) => cards[p]!).filter(isVisible).map((x) => x.id) : [];
    const have = holding(cards, c?.rank);
    const youHold = c?.rank ? `You hold ${have ? say(have, c.rank) : `no ${many(c.rank)}`}` : '';
    const lastCards = inWindow && hand && !cardsOf({ zone: hand.zone, seat: c.seat }).length;
    const deciding = inWindow ? players.filter((s) => s.id !== c.seat && !rv.passes.includes(s.id) && !finished(s.id)) : [];
    const waitingFor = deciding.length > 2 ? `${deciding.length} players` : deciding.map((s) => name(s.id)).join(' and ');
    const order = players.map((s) => s.id).filter((s) => !rv.winners.includes(s));
    const away = (order.indexOf(viewer) - order.indexOf(snap.turn as SeatId) + order.length) % order.length;
    const text: Record<DockMode, [string, string]> = {
      judge: [`${name(c?.seat ?? viewer)}: ${c ? say(c.count, c.rank) : ''}`, lastCards ? `Last cards! Call now or ${name(c!.seat)} finishes ${ordinal(rv.winners.length + 1)}` : youHold],
      wait: [`${name(c?.seat ?? viewer)}: ${c ? say(c.count, c.rank) : ''}`, c?.seat === viewer ? `Your play is in · ${waitingFor === 'You' ? 'you' : waitingFor} can call` : `Waiting for ${waitingFor}`],
      follow: ['Your turn', fixedRank ? `Play ${ranksName(fixedRank)}, or pass · ${youHold.replace('You', 'you')}` : ''],
      lead: ['Your turn: new round', 'Pick cards, then say what they are'],
      idle: [`${name(snap.turn ?? viewer)} ${snap.turn === viewer ? 'are' : 'is'} playing`, out ? '' : away === 1 ? 'You’re next' : `Your turn in ${away}`],
    };
    return (
      <BluffDock
        mode={mode}
        title={text[mode][0]}
        sub={text[mode][1]}
        deadline={inWindow ? windowDeadline(log) : turnAt}
        picked={picked}
        max={claim.maxCards ?? 4}
        rank={fixedRank}
        chosen={leadRank}
        onChoose={(r) => (setLeadRank(r), setAskRank(false))}
        asking={askRank}
        onPlay={(r) => sel && sendClaim(sel, r)}
        onPass={mode === 'follow' ? () => sendRules({ type: 'pass' }) : undefined}
        onChallenge={() => sendRules({ type: 'challenge' })}
        onLetGo={() => sendRules({ type: 'pass' })}
      />
    );
  };
  const dock =
    claim ? bluffDock() : (auction && bidNow) || (bids && bidNow) || passNow || showBar || betting || acts.length || pass || four || h.endTurn ? (
      <div className="thumb">
        {auction && bidNow && <BidPanel a={auction} onBid={kt.bid} onPass={kt.pass} />}
        {bids && bidNow && <BidChips snap={snap} viewer={viewer} b={bids} onBid={kt.bid} />}
        {hearts && passNow && <HeartsPass key={rv!.round} snap={snap} viewer={viewer} h={hearts} onPass={(cards) => sendRules!({ type: 'passCards', cards })} />}
        {/* Bluff plays by drag (or tapping the pile); other games keep their named buttons. */}
        {showBar && (
          <ActionBar
            title={focus.sel ? selTitle(focus.sel, cardsOf(focus.sel.ref)) : `${zoneLabel(snap, viewer, focus.pile)} · ${cardsOf(focus.pile).length}`}
            empty={focus.pile ? 'Nothing to do' : claim && rv?.phase === 'play' && snap.turn !== viewer ? 'Not your turn' : claim && rv?.phase === 'window' ? 'Answer the claim first' : 'No moves'}
            actions={actions}
            onAction={run}
            onCancel={clear}
            notice={notice}
          />
        )}
        {betting && (
          <div className="bets">
            {[1, 2, 5, 10].map((n) => (
              <button key={n} type="button" className="btn small" disabled={value('chips', viewer) < n} onClick={() => bet(n)}>
                Bet {n}
              </button>
            ))}
            {value('pot') > 0 && (
              <button type="button" className="btn small" onClick={() => confirm(`Take the pot (${value('pot')} chips)? Only the winner should.`) && takePot()}>
                Take the pot
              </button>
            )}
          </div>
        )}
        {acts}
        {four && (
          <div className="bets">
            <button type="button" className="btn danger" onClick={() => sendRules?.({ type: 'challenge' })}>
              Challenge
            </button>
            <button type="button" className="btn" onClick={() => sendRules?.({ type: 'pass' })}>
              Draw {four}
            </button>
          </div>
        )}
        {pass && (
          <button type="button" className="btn pass-btn" onClick={() => sendRules?.({ type: 'pass' })}>
            Pass
          </button>
        )}
        {h.endTurn && (
          <button type="button" className="btn end-turn" onClick={() => send({ type: 'endTurn' })}>
            End turn
          </button>
        )}
      </div>
    ) : null;

  if (over && rv && rv.winners.length > 0 && !looking && !standingsClosed) {
    const last = stillIn(snap, rv.winners);
    const whole = fromStart && log.every((e, i) => !i || e.seq === log[i - 1]!.seq + 1);
    return <Standings snap={snap} order={[...rv.winners, ...last]} last={last} onClose={() => setStandingsClosed(true)} afterGame={afterGame} night={night} moments={bluffMoments(log, whole, name, lastChallenge)} me={viewer} />;
  }
  return (
    <DeckBack.Provider value={isColourDeck(def) ? 'colour' : 'standard'}>
    {over && standingsClosed && (
      <div className="banner over-look">
        <span>The final table</span>
        <button type="button" className="btn small" onClick={() => setStandingsClosed(false)}>
          See results
        </button>
      </div>
    )}
    <div className={`table game-${def.id}${hand ? ' seated' : ''}${isColourDeck(def) ? ' deck-colour' : ''}${claim ? ` bluff others-${opponents.length}` : ''}`} data-coach={tour >= 0 ? COACH[tour]!.at : undefined}>
      {turnToast && (
        // A tap dismisses it at once; it's removed from the DOM after TOAST_MS, so it never blocks taps once faded.
        <div key={turnToast} className={`turn-toast${snap.turn === viewer ? ' you' : ''}`} role="status" aria-label="Turn" onClick={() => setTurnToast(null)}>
          {turnToast}{wanted}
        </div>
      )}
      <header className="hud">
        <div className="guide">
          <LeaveButton />
          {guideText && (
            <p className="guide-text" role="status" aria-live="polite" aria-label="What to do now">
              {guideText}
            </p>
          )}
          <div className="guide-buttons">
            {rv?.rounds && rv.rounds > 1 && (
              <button type="button" className="btn small" onClick={() => setScoresOpen(true)}>
                Scores
              </button>
            )}
            <button type="button" className="btn icon-btn rules-btn" onClick={() => setRulesOpen(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
              ?
            </button>
            {hostMenu}
          </div>
        </div>
        {auction && <AuctionStrip snap={snap} viewer={viewer} a={auction} log={log} />}
        {bids && <BidsStrip snap={snap} b={bids} />}
        {whist && <WhistStrip snap={snap} viewer={viewer} w={whist} />}
        {hearts && <HeartsStrip snap={snap} viewer={viewer} h={hearts} />}
      </header>

      {liar && rv?.phase === 'window' && rv.claim && (
        <ChallengeWindow
          claimer={name(rv.claim.seat)}
          what="a card face down. “It matches.”"
          call="Liar!"
          mine={rv.claim.seat === viewer}
          canAnswer={me >= 0 && rv.claim.seat !== viewer && !rv.passes.includes(viewer) && !!sendRules}
          deadline={windowDeadline(log)}
          onChallenge={() => sendRules?.({ type: 'challenge' })}
          onPass={() => sendRules?.({ type: 'pass' })}
        />
      )}
      {showCalled && (
        <div className="reveal-backdrop" onClick={() => setCalledDone(calledSeq)}>
          <div className={`reveal ${showCalled.lied ? 'lied' : 'truth'}`} role="alertdialog" aria-label="Challenge result">
            <p className="reveal-verdict">
              {showCalled.lied ? (liar ? 'Liar!' : 'Bluff caught!') : liar ? 'It matched!' : 'Fair play!'}{' '}
              {(() => {
                const who = showCalled.lied ? showCalled.claimer : showCalled.caller;
                return `${name(who)} ${who === viewer ? 'draw' : 'draws'} ${showCalled.drew}`;
              })()}
            </p>
            {showCalled.card && (
              <div className="reveal-cards" aria-label="The card played">
                <span className="card static">
                  <CardFace card={{ id: showCalled.card, faceUp: true }} />
                </span>
              </div>
            )}
            <p className="reveal-head">
              {name(showCalled.caller)} called {name(showCalled.claimer)}
              {showCalled.lied && liar ? ' · the card goes back' : ''}
            </p>
          </div>
        </div>
      )}
      <div className="stage">
      {opponents.length > 0 && (
        <section className="area opponents-area" aria-label="Other players">
          <h2 className="area-title">Other players</h2>
          <div className={`opponents${crowd ? ' crowd' : ''}`}>
            {opponents.map((s, i) => {
              const held = eachZones.reduce((n, z) => n + cardsOf({ zone: z.id, seat: s.id }).length, 0);
              const inHand = hand ? cardsOf({ zone: hand.zone, seat: s.id }).length : held;
              // The pile is still being turned over on the felt: their count goes up when it arrives.
              const handCount = revealing?.taker === s.id && sweptSeq !== revealing.seq ? Math.max(0, inHand - revealing.takerCount) : inHand;
              const says = claim && rv?.claim?.seat === s.id ? rv.claim : null;
              const at = spots[i]!;
              const fan = Math.min(handCount, 5);
              return (
                <div
                  key={s.id}
                  data-top={claim && at.y < 0.2 ? '' : undefined}
                  className={`opponent${snap.turn === s.id ? ' turn' : ''}${finished(s.id) ? ' finished' : ''}${at.x > 0.75 ? ' at-right' : at.x < 0.25 ? ' at-left' : ''}`}
                  style={{ ['--x' as string]: at.x, ['--y' as string]: at.y, ...(crowd && { ['--cx' as string]: crowd[i]!.x, ['--row' as string]: crowd[i]!.row, ['--slot' as string]: (i + 0.5) / crowd.length }) }}
                >
                  {says && (
                    <span key={plays.at(-1)?.seq} className={`bf-says${rv?.phase === 'window' ? ' now' : ''}`} aria-hidden="true">
                      {say(says.count, says.rank)}
                    </span>
                  )}
                  <div className="seat-row">
                    <Avatar name={s.name} seat={s.id} />
                    {online && <span className={`dot${online[s.id] ? ' on' : ''}`} aria-label={online[s.id] ? 'online' : 'offline'} />}
                    {handCount > 0 && (
                      <span className="opp-fan" aria-hidden="true">
                        {Array.from({ length: fan }, (_, k) => (
                          <span key={k} className="mini-back" style={{ ['--i' as string]: k - (fan - 1) / 2 }} />
                        ))}
                        <span className="opp-count">{handCount}</span>
                      </span>
                    )}
                  </div>
                  <div className="opp-name">
                    <span className="opp-label">{s.name}</span>
                  </div>
                  <div className="opp-meta">
                    <span className="sr-only">
                      {handCount} card{handCount === 1 ? '' : 's'}
                      {snap.turn === s.id ? ', playing now' : ''}
                    </span>
                    {bids && <span className="tag jd-line">{bidLine(snap, bids, s.id)}</span>}
                    {(bids || hearts) && <span className="tag">{value('score', s.id)} pts</span>}
                    {seatCounters.map((c) => (
                      <span key={c.id} className="tag">
                        {value(c.id, s.id)} {c.id}
                      </span>
                    ))}
                  </div>
                  <div className="opp-badges">
                    {s.role === 'gm' && !claim && <span className="badge">Host</span>}
                    {auction?.bidder === s.id && <span className="badge kt-badge">{rv?.phase === 'bid' ? `High ${auction.high}` : `Bid ${auction.high}`}</span>}
                    {auction?.partners.includes(s.id) && <span className="badge kt-badge">Partner</span>}
                    {rv?.phase === 'bid' && auction?.passed.includes(s.id) && <span className="badge kt-passed">Passed</span>}
                    {bids && rv?.dealer === s.id && <span className="badge kt-passed">Dealer</span>}
                    {bids && partnerOf(bids, viewer) === s.id && <span className="badge kt-badge">Partner</span>}
                    {hearts && rv?.phase === 'bid' && hearts.passed.includes(s.id) && <span className="badge kt-passed">Passed</span>}
                    {claim ? (
                      <>
                        {finished(s.id) && <span className="badge opp-place">Finished {placeOf(s.id)}</span>}
                        {over && !finished(s.id) && <span className="badge opp-place last">Last</span>}
                        {!over && !finished(s.id) && snap.phase === 'playing' && (() => {
                          const window = rv?.phase === 'window';
                          if (handCount === 1) return <span className="badge bf-last">Last card</span>;
                          if (handCount === 0) return <span className="badge bf-last">No cards left</span>;
                          if (window && rv.passes.includes(s.id)) return <span className="badge bf-ok">✓ Let go</span>;
                          if (!window && snap.turn === s.id) return <span className="badge bf-now">Playing</span>;
                          return nextUp === s.id ? <span className="badge bf-next">Next</span> : null;
                        })()}
                      </>
                    ) : (
                      rv?.winners.includes(s.id) && <span className="badge opp-place">Winner</span>
                    )}
                  </div>
                  {eachZones.map((z) => zone(z, s.id, { mini: true }))}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="area table-area" aria-label="Table">
        <h2 className="area-title">Table</h2>
        <div className="middle">
          {hand && snap.phase === 'playing' && (() => {
            const d = dirOf(snap.turn);
            return d && <div className="turn-ring" aria-hidden="true" style={{ ['--deg' as string]: `${(Math.atan2(d.y, d.x) * 180) / Math.PI}deg` }} />;
          })()}
          {def.zones
            .filter((z) => z.owner === 'table' && !offTable.has(z.id) && !(zoneHelp(def, z.id)?.hideWhenEmpty && !cardsOf({ zone: z.id }).length))
            .map((z) => zone(z, undefined))}
          {tableCounters.map((c) => (
            <div key={c.id} className="counter-tile" aria-label={`${c.id} ${value(c.id)}`}>
              <span className="zone-label">{c.id}</span>
              <span className="counter-value">{value(c.id)}</span>
            </div>
          ))}
        </div>
        {claim && snap.phase === 'playing' && !revealing && <BluffStory plays={plays} claimed={claimedSoFar(plays, rv?.claim)} rank={rv?.claim?.rank ?? null} exist={4 * ('copies' in def.deck ? def.deck.copies : 1)} name={name} />}
        {revealing && (() => {
          // Mirrors the rules: a caught liar → the caller leads; a wrong call → the claimer leads, unless those were their last cards.
          const lead = revealing.lied ? revealing.caller : revealing.claimer;
          const won = !!rv?.winners.includes(lead);
          const next = won ? `${name(lead)} finished ${placeOf(lead)}!` : `${name(lead)} ${lead === viewer ? 'start' : 'starts'} the next round`;
          return <BluffReveal key={revealing.seq} c={revealing} name={name} viewer={viewer} next={next} dir={dirOf(revealing.taker)} onClose={() => (setSwept(revealing.seq), setRevealDone(revealing.seq))} />;
        })()}
      </section>
      </div>

      {me >= 0 && (eachZones.length > 0 || seatCounters.length > 0) && (
        <section className={`area mine${snap.turn === viewer ? ' turn' : ''}`} aria-label="Your cards">
          <h2 className="area-title">Your cards</h2>
          {dock}
          <div className="me-bar">
            <div className="me-seat">
              <Avatar name={players[me]!.name} seat={viewer} small />
              {auction?.bidder === viewer && <span className="badge kt-badge">{rv?.phase === 'bid' ? `High ${auction.high}` : `Bid ${auction.high}`}</span>}
              {auction?.partners.includes(viewer) && <span className="badge kt-badge">Partner</span>}
              {auction && <SecretNote snap={snap} viewer={viewer} a={auction} />}
              {hearts && <p className="jd-me">You: {value('score', viewer)} pts</p>}
              {bids && (
                <p className="jd-me">
                  You: <strong>{bidLine(snap, bids, viewer)}</strong> · {value('score', viewer)} pts{rv?.dealer === viewer ? ' · you deal' : ''}
                </p>
              )}
            </div>
          {seatCounters.length > 0 && (
            <div className="my-counters">
              {seatCounters.map((c) => (
                <span key={c.id} className="my-counter">
                  {c.id} <strong>{value(c.id, viewer)}</strong>
                  {!(betting && c.id === 'chips') && !auction && (
                    <>
                      {' '}
                      <button type="button" className="btn small" aria-label={`${c.id} minus 1`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: -1 })}>
                        −1
                      </button>
                      <button type="button" className="btn small" aria-label={`${c.id} plus 1`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: 1 })}>
                        +1
                      </button>
                      <button type="button" className="btn small" aria-label={`${c.id} plus 10`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: 10 })}>
                        +10
                      </button>
                    </>
                  )}
                </span>
              ))}
            </div>
          )}
            {(() => {
              const tools = handTools(false);
              if (claim && hand && cardsOf(hand).length >= BIG_HAND)
                tools.unshift(
                  <button key="stacks" type="button" className="btn small tool" aria-pressed={stacked} onClick={() => setStacked(!stacked)}>
                    {stacked ? 'Fan' : 'Stacks'}
                  </button>,
                );
              return tools.length > 0 && <div className="hand-tools">{tools}</div>;
            })()}
          </div>
          {[...eachZones]
            .sort((a, b) => Number(a.id === hand?.zone) - Number(b.id === hand?.zone)) /* hand last, at the very bottom */
            .map((z) => zone(z, viewer))}
        </section>
      )}

      {notice && (!focus || dragPlay) && (
        <div className="float-note" role="alert" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {drag && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.sel.positions.slice(0, 4).map((p, i) => {
            const c = cardsOf(drag.sel.ref)[p];
            return c ? (
              <span key={p} className="card static" style={{ ['--i' as string]: i }}>
                <CardFace card={c} />
              </span>
            ) : null;
          })}
          {drag.sel.positions.length > 1 && <span className="drag-count">{drag.sel.positions.length}</span>}
        </div>
      )}
      {sel && dragPlay && !claim && pileRef && targetsOf(sel).size > 0 && (
        <button type="button" className="sr-only" onClick={() => dropOn(sel, pileRef)}>
          Play the selected cards on the {zoneLabel(snap, viewer, pileRef)}
        </button>
      )}
      {auction && rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'chooseTrump' && <TrumpPicker snap={snap} viewer={viewer} a={auction} log={log} onPick={kt.trump} />}
      {rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'chooseSuit' && (
        <TrumpPicker snap={snap} viewer={viewer} log={log} title={isColourDeck(def) ? 'Pick the next colour' : 'Pick the next suit'} onPick={(suit) => sendRules({ type: 'chooseSuit', suit })} />
      )}
      {rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'swapHands' && (
        <div className="kt-pop" role="dialog" aria-label="Swap hands with">
          <p className="kt-pop-head">Swap hands with…</p>
          <div className="swap-seats">
            {players
              .filter((s) => s.id !== viewer)
              .map((s) => (
                <button key={s.id} type="button" className="btn swap-seat" onClick={() => sendRules({ type: 'swapHands', seat: s.id })}>
                  <strong>{s.name}</strong>
                  <span>{hand ? cardsOf({ zone: hand.zone, seat: s.id }).length : 0} cards</span>
                </button>
              ))}
          </div>
        </div>
      )}
      {auction && rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'callPartners' && <PartnerPicker snap={snap} viewer={viewer} a={auction} log={log} onCall={kt.partners} />}
      {(auction || bids || hearts || whist) && <HandToast snap={snap} viewer={viewer} log={log} />}
      {rv?.history && (
        <RoundSummary
          looking={looking}
          snap={snap}
          viewer={viewer}
          log={log}
          sendRules={sendRules}
          next={bids ? <NextRound snap={snap} b={bids} /> : hearts && <>Next: round {rv!.round}. {passLine(hearts)}.</>}
          outcome={auction && <AuctionResult snap={snap} viewer={viewer} a={auction} brief />}
        />
      )}
      {scoresOpen && <Scoreboard snap={snap} viewer={viewer} onClose={() => setScoresOpen(false)} />}
      {!(me >= 0 && (eachZones.length > 0 || seatCounters.length > 0)) && dock}

      {trick && me >= 0 && snap.phase === 'playing' && (
        <OrientationPrompt want={rv?.phase === 'play' || rv?.phase === 'idle' ? 'landscape' : rv?.phase === 'bid' || rv?.phase === 'chooseTrump' ? 'portrait' : null} />
      )}
      {rulesOpen && <RulesSheet def={def} onClose={closeRules} />}
      {tour >= 0 && (
        <div className="coach" role="dialog" aria-modal="true" aria-label="Quick tour">
          <div className={`coach-box at-${COACH[tour]!.at}`}>
            <p className="coach-step">
              {tour + 1} of {COACH.length}
            </p>
            <h2>{COACH[tour]!.title}</h2>
            <p>{COACH[tour]!.text}</p>
            <div className="coach-buttons">
              <button type="button" className="btn" onClick={endTour}>
                Skip
              </button>
              <button type="button" className="btn primary-btn" onClick={() => (tour + 1 < COACH.length ? setTour(tour + 1) : endTour())}>
                {tour + 1 < COACH.length ? 'Next' : 'Got it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </DeckBack.Provider>
  );
}

function selTitle(sel: Selection, cards: ViewCard[]) {
  const picked = sel.positions.map((p) => cards[p]!).filter(Boolean);
  const shown = picked.filter(isVisible).map((c) => cardText(c.id));
  return shown.length === picked.length && shown.length <= 4 ? shown.join(' ') : `${picked.length} card${picked.length === 1 ? '' : 's'}`;
}

function ActionBar(props: {
  title: string;
  empty: string;
  actions: Action[];
  onAction: (a: Action) => void;
  onCancel: () => void;
  notice: string | null;
  children?: ReactNode;
}) {
  // The bar sticks to the screen bottom; scroll to its own place under the hand (the page end) so it never covers cards you still want to tap.
  // Not scrollIntoView: a stuck bar already counts as "in view", so that would not move.
  useEffect(() => {
    const page = document.scrollingElement;
    page?.scrollTo?.({ top: page.scrollHeight });
  }, []);
  return (
    <div className="actionbar" role="toolbar" aria-label="Actions">
      <div className="ab-head">
        <span className="ab-title">{props.title}</span>
        <button type="button" className="btn small" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
      {props.notice && (
        <p className="ab-notice" role="alert">
          {props.notice}
        </p>
      )}
      {props.children ? props.children : (
        <div className={`ab-buttons${props.actions.length > 4 ? " many" : ""}`}>
          {props.actions.length ? (
            props.actions.map((a) => (
              <button key={a.label} type="button" className={`btn action${a.secondary ? ' secondary-action' : ''}`} onClick={() => props.onAction(a)}>
                {a.label}
              </button>
            ))
          ) : (
            <p className="ab-empty">{props.empty}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Play-to-last games (Bluff), at the end: the leaderboard page, everyone in finishing order, the player left holding cards marked as the loser. */
function Standings({ snap, order, last, me, moments, onClose, afterGame, night }: { snap: Snapshot; me: SeatId; moments: { icon: string; text: string }[]; order: SeatId[]; last: SeatId[]; onClose: () => void; afterGame?: ReactNode; night?: ReactNode }) {
  const name = (s: SeatId) => seatName(snap, me, s);
  const real = (s: SeatId) => snap.seats.find((x) => x.id === s)?.name ?? '';
  return (
    <ResultPage snap={snap} cheer={winnersOf(snap).includes(me)} label="Standings" title={winLine(snap, me)} kicker={snap.def.name} bars={order.map((s, i) => ({ place: i + 1, who: [{ seat: s, name: name(s) }] }))} foot={afterGame}>
      <ol className="standings-list">
        {order.map((s, i) => (
          <li key={s} className={`${last.includes(s) ? 'loser' : i === 0 ? 'first' : ''}${s === me ? ' me' : ''}`}>
            <span className="place">{ordinal(i + 1)}</span>
            <Avatar name={real(s)} seat={s} small />
            <span className="who">{name(s)}</span>
            {last.includes(s) && <span className="tag">Loser: still had cards</span>}
            {i === 0 && <span className="tag">Winner</span>}
          </li>
        ))}
      </ol>
      {moments.length > 0 && (
        <ul className="moments" aria-label="Moments">
          {moments.map((m) => (
            <li key={m.text}>
              <span aria-hidden="true">{m.icon}</span> {m.text}
            </li>
          ))}
        </ul>
      )}
      {night}
      <button type="button" className="btn result-link" onClick={onClose}>
        See the table
      </button>
    </ResultPage>
  );
}

/**
 * Liar’s Last Card: someone just played face down (Bluff itself has its own dock, Bluff.tsx). Everyone else gets a popup (Call bluff / Pass) with the time left; the claimer and
 * those who answered see a small waiting pill. The room lets the claim stand when time runs out.
 */
function ChallengeWindow(p: { claimer: string; what: string; call?: string; mine: boolean; canAnswer: boolean; deadline: number | null; onChallenge: () => void; onPass: () => void }) {
  const now = useNow();
  const [opened] = useState(() => Date.now());
  const left = secondsLeft(p.deadline ?? opened + CHALLENGE_SECONDS * 1000, now);
  const bar = (
    <span className="cd-bar" aria-hidden="true">
      <span style={{ width: `${(left / CHALLENGE_SECONDS) * 100}%` }} />
    </span>
  );
  if (!p.canAnswer)
    return (
      <div className="wait-pill" role="status" aria-label="Bluff call">
        <span>
          {p.mine ? 'You' : p.claimer}: {p.what} · {left}s
        </span>
        {bar}
      </div>
    );
  return (
    <div className="challenge-backdrop">
      <div className="challenge" role="dialog" aria-label="Call bluff?">
        <p className="challenge-says">
          {p.claimer}: {p.what}
        </p>
        <div className="challenge-timer">
          {bar}
          <span className="cd-left" aria-label={`${left} seconds left`}>
            {left}s
          </span>
        </div>
        <div className="challenge-buttons">
          <button type="button" className="btn danger" onClick={p.onChallenge}>
            {p.call ?? 'Call bluff'}
          </button>
          <button type="button" className="btn" onClick={p.onPass}>
            Pass
          </button>
        </div>
      </div>
    </div>
  );
}

interface ZoneProps {
  z: ZoneDef;
  zoneKey: string;
  label: string;
  badge?: string;
  cards: ViewCard[];
  selected: number[];
  /** Positions being dragged away right now (shown dimmed). */
  dragging: number[];
  target: boolean;
  /** A drag is over this zone and may drop here. */
  over: boolean;
  onCardDown?: (pos: number, e: ReactPointerEvent) => void;
  focused: boolean;
  glow: boolean;
  /** Your cards that can't be played now (shown dimmed; tapping still says why). */
  off?: Set<CardId>;
  mini?: boolean;
  onZone: () => void;
  onCard: (pos: number) => void;
  /** Draw the cards tossed on the felt instead of in a row. */
  toss?: TossProps;
  /** Bluff's hand: cards just picked up (`late`: they wait for the reveal), the number asked for, stacks instead of a fan, dealt in. */
  hand?: { fresh: ReadonlySet<CardId>; late: boolean; match: Rank | null; stacked: boolean; deal: boolean };
}

interface TossProps {
  /** A trick: each card lies toward the side of the player who played it. Else one loose heap (Bluff). */
  trick: boolean;
  /** Direction (unit vector from the centre) of the player a card came from; null = unknown. */
  from: (c: ViewCard, pos: number, n: number) => { x: number; y: number } | null;
}

/** Cards a heap shows: the rest are under them anyway. */
const HEAP_SHOWN = 12;

/** Cards on the felt: each at its own stable tilt; cards that arrive while you watch fly in from their player. */
function Tossed({ cards, toss, zoneKey: zk }: { cards: ViewCard[]; toss: TossProps; zoneKey: string }) {
  const keyOf = (c: ViewCard, p: number) => (isVisible(c) ? c.id : `h${p}`);
  const shown = cards.map((c, p) => ({ c, p, k: keyOf(c, p) })).slice(toss.trick ? 0 : -HEAP_SHOWN);
  // Cards already here when the table opened just lie there; only later arrivals are thrown.
  const born = useRef<Set<string> | null>(null);
  born.current ??= new Set(shown.map((s) => s.k));
  for (const k of born.current) if (!shown.some((s) => s.k === k)) born.current.delete(k);
  return (
    <div className={`toss${toss.trick ? ' trick' : ' heap'}`}>
      {shown.map(({ c, p, k }) => {
        const t = tossOf(isVisible(c) ? c.id : `${zk}:${p}`);
        const d = toss.from(c, p, cards.length);
        return (
          <span
            key={k}
            className={`card static tossed${born.current!.has(k) ? '' : ' thrown'}`}
            style={{
              ['--dx' as string]: t.dx,
              ['--dy' as string]: t.dy,
              ['--r' as string]: t.rot,
              ['--vx' as string]: d?.x ?? 0,
              ['--vy' as string]: d?.y ?? 0,
            }}
          >
            <CardFace card={c} />
          </span>
        );
      })}
    </div>
  );
}

function Zone({ z, zoneKey: key, label, badge, cards, selected, dragging, target, over, onCardDown, focused, glow, off, mini, onZone, onCard, toss, hand: held }: ZoneProps) {
  const stack = z.layout === 'stack';
  // Stacks show only the top card; everything else shows every card, bottom → top.
  const shown = stack ? cards.slice(-1).map((c) => ({ c, p: cards.length - 1 })) : cards.map((c, p) => ({ c, p }));
  // A big fan wraps into rows so every card's corner shows without scrolling; needs the zone's width and card width.
  const fan = z.layout === 'fan' && !mini;
  const ref = useRef<HTMLElement>(null);
  const [fit, setFit] = useState({ width: 0, cw: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!fan || !el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setFit({ width: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), cw: parseFloat(cs.getPropertyValue('--cw')) || 0 });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fan]);
  const rows = fan && fit.cw ? fanRows(shown.length, fit.width, fit.cw) : [shown.length];
  const start = (r: number) => rows.slice(0, r).reduce((a, b) => a + b, 0);
  if (mini && (!cards.some(isVisible) || z.layout === 'fan')) return null; // opponent tiles show hidden hands as a count only
  const card = (c: ViewCard, p: number, style?: Record<string, string | number>) => (
    <button
      key={isVisible(c) ? c.id : `h${p}`}
      type="button"
      className={`card${selected.includes(p) ? ' selected' : ''}${dragging.includes(p) ? ' dragging' : ''}${onCardDown ? ' draggable' : ''}${isVisible(c) && off?.has(c.id) ? ' off' : ''}${held && isVisible(c) ? `${held.fresh.has(c.id) ? ` fresh${held.late ? ' late' : ''}` : ''}${held.match === rankOf(c.id) ? ' match' : ''}` : ''}`}
      aria-pressed={selected.includes(p)}
      onClick={(e) => (e.stopPropagation(), onCard(p))}
      onPointerDown={onCardDown && ((e) => onCardDown(p, e))}
      style={style}
    >
      <CardFace card={c} />
    </button>
  );
  return (
    <section
      ref={ref}
      className={`zone layout-${z.layout}${mini ? ' mini' : ''}${toss ? ' tossed-zone' : ''}${target ? ' target' : ''}${over ? ' over' : ''}${focused ? ' focused' : ''}${glow ? ' glow' : ''}`}
      aria-label={label}
      data-zone={mini ? undefined : key}
      onClick={onZone}
      style={{ ['--n' as string]: Math.max(shown.length, 1) }}
    >
      <header>
        <span className="zone-label">{label}</span>
        <span className="count" aria-label={`${cards.length} cards`}>
          {cards.length}
        </span>
        {badge && <span className="claim-badge">{badge}</span>}
      </header>
      {toss ? (
        <>
          {cards.length === 0 && <span className="card empty" aria-label="empty" />}
          <Tossed cards={cards} toss={toss} zoneKey={key} />
        </>
      ) : shown.length === 0 ? (
        <div className="cards">
          <span className="card empty" aria-label="empty" />
        </div>
      ) : fan && held?.stacked ? (
        (() => {
          const cols = handStacks(cards);
          const cw = fit.cw || 60;
          const gap = cols.length > 1 ? Math.min(cw + 6, (fit.width - cw - 4) / (cols.length - 1)) : 0;
          return (
            <div className="cards hand-stacks" style={{ ['--deep' as string]: Math.max(...cols.map((s) => s.positions.length)) }}>
              {cols.flatMap((s, i) => s.positions.map((p, j) => card(cards[p]!, p, { ['--sx']: `${((i - (cols.length - 1) / 2) * gap).toFixed(1)}px`, ['--sy']: s.positions.length - 1 - j })))}
            </div>
          );
        })()
      ) : fan ? (
        // Held like real cards: each row turns around a pivot below the screen; back rows sit higher so their corners show.
        <div className={`cards hand-fan${held?.deal ? ' deal' : ''}`} style={{ ['--rows' as string]: rows.length }}>
          {rows.map((k, r) => {
            const arc = fanArc(k, fit.width, fit.cw || 60);
            return shown.slice(start(r), start(r) + k).map(({ c, p }, i) => card(c, p, { ['--a']: `${arc.angles[i]!.toFixed(2)}deg`, ['--pv']: `${Math.round(arc.pivot)}px`, ['--behind']: rows.length - 1 - r, ['--k']: p }));
          })}
        </div>
      ) : (
        rows.map((k, r) => (
          <div key={r} className="cards">
            {shown.slice(start(r), start(r) + k).map(({ c, p }) => card(c, p))}
          </div>
        ))
      )}
    </section>
  );
}
