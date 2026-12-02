'use client';
import { type GameDef, type GameIntent, type Rank, type RedactedEvent, type RulesIntent, type SeatId, type Snapshot, type ViewCard, type ZoneDef, type ZoneRef, counterKey, zoneKey } from '@cardtable/schema';
import { CHALLENGE_SECONDS } from '@cardtable/rules';
import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { CardFace } from './Card';
import { hint, lastChallenge, secondsLeft, windowDeadline } from './hints';
import {
  type Action,
  type Selection,
  can,
  cardActions,
  cardText,
  claimPattern,
  claimText,
  describe,
  fanRows,
  handRef,
  isVisible,
  ordinal,
  pileActions,
  rankName,
  sameZone,
  seatName,
  sortedOrder,
  stillIn,
  toPick,
  trickPattern,
  zoneHelp,
  zoneLabel,
} from './model';
import { AuctionResult, AuctionStrip, BidPanel, HandToast, PartnerPicker, SecretNote, TrumpPicker, auctionSend } from './KaaliTeeri';
import { BidChips, BidsStrip, NextRound, bidLine } from './Judgement';
import { RoundSummary, Scoreboard } from './Rounds';
import { OrientationPrompt } from './Orientation';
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
  /** Show the first-game tour (default true). */
  coach?: boolean;
  /** Chime on a new turn: yours only (online, default), anyone's (pass-and-play), or never. */
  turnSound?: TurnSound;
}

const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const COACH_KEY = 'cardtable.coach.v1';
const COACH = [
  { at: 'mine', title: 'Your cards', text: 'Your cards are at the bottom. Only you can see them. Tap cards to pick them, then drag them onto a pile to play them.' },
  { at: 'table', title: 'The table', text: 'Piles everyone shares are in the middle. A pile lights up when you can drop your cards on it.' },
  { at: 'guide', title: 'What to do now', text: 'This line at the top always tells you what to do next. Forgot the rules? Tap ? any time.' },
] as const;
/** Pointer travel (px) before a press on a hand card becomes a drag instead of a tap. */
const DRAG_START = 8;
const REVEAL_MS = 4000;
const TOAST_MS = 2200;

type Focus = { sel: Selection; pile?: false } | { pile: ZoneRef; sel?: undefined } | null;

/** The table screen (R5–R8): a "what to do now" line, opponents, shared piles, your cards, and a named-action bar. */
export function Table({ def, snapshot: snap, viewer, send, sendRules, log = [], online, hostMenu, coach = true, turnSound = 'mine' }: TableProps) {
  const [focus, setFocus] = useState<Focus>(null);
  /** Bluff: cards dropped on the pile while leading a round, waiting for the rank they are claimed as. */
  const [claimFor, setClaimFor] = useState<Selection | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; over: string | null; sel: Selection } | null>(null);
  const dragRef = useRef<{ id: number; x0: number; y0: number; ref: ZoneRef; pos: number; sel: Selection | null } | null>(null);
  const dragEnded = useRef(0);
  const [turnToast, setTurnToast] = useState<string | null>(null);
  const [revealDone, setRevealDone] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tour, setTour] = useState(-1);
  const closeRules = useCallback(() => setRulesOpen(false), []);

  const players = snap.seats.filter((s) => s.plays);
  const me = players.findIndex((s) => s.id === viewer);
  const opponents = me < 0 ? players : [...players.slice(me + 1), ...players.slice(0, me)]; // clockwise from the seat after you
  // Kaali Teeri's / Judgement's won piles are face down and the points / tricks show on each player: they stay off the table.
  const wonOff = snap.rules?.auction || snap.rules?.bids ? (trickPattern(def)?.wonZone ?? 'won') : null;
  const eachZones = def.zones.filter((z) => z.owner === 'each' && z.id !== wonOff);
  const hand = handRef(snap, viewer);
  const hasHand = !!hand;
  const cardsOf = (ref: ZoneRef): ViewCard[] => snap.zones[zoneKey(ref)]?.cards ?? [];
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const h = hint(snap, viewer, log);
  const rv = snap.rules;
  /** Kaali Teeri: the auction (bid, trump, partner cards) before the tricks. */
  const auction = rv?.auction;
  const kt = auctionSend(sendRules);
  /** Judgement: exact trick bids, many rounds. */
  const bids = rv?.bids;
  const [scoresOpen, setScoresOpen] = useState(false);
  // Blind round: nobody looks at their card until every bid is in.
  const blindNow = !!bids?.blind && rv?.phase === 'bid';
  const claim = claimPattern(def);
  const challenge = claim ? lastChallenge(log) : null;
  const firstView = !log.some((e) => e.actor === viewer);
  // Rules-run trick games (Kaali Teeri) play like Bluff: drag (or tap) your card onto one pile, no button bar.
  const trick = rv ? trickPattern(def) : null;
  const dragPlay = !!claim || !!trick;
  const pileRef: ZoneRef | null = claim ? { zone: claim.playTo ?? 'centre' } : trick ? { zone: trick.trickZone ?? 'trick' } : null;
  // Zones nobody acts on stay off the table: Bluff's cleared cards are out of the game.
  // Judgement deals only part of the deck: the rest sits out the round.
  // While bidding, the empty Middle gives its space to the bid chips.
  const offTable = new Set(
    claim ? [claim.clearTo ?? 'out'] : rv?.bids ? [def.zones.find((z) => z.owner === 'table')!.id, ...(rv.phase === 'bid' ? [trickPattern(def)?.trickZone ?? 'trick'] : [])] : [],
  );
  // Bluff plays on until one player is left: rules.winners are the finished players, in finishing order.
  const finished = (s: SeatId | null) => !!claim && !!s && !!rv?.winners.includes(s);
  const placeOf = (s: SeatId) => ordinal(rv!.winners.indexOf(s) + 1);
  const over = !!claim && !!rv && (rv.phase === 'over' || snap.phase === 'ended');
  const [standingsClosed, setStandingsClosed] = useState(false);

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
    setClaimFor(null);
    dragRef.current = null;
    setDrag(null);
  }, [snap.seq]);
  // Whose turn: a pill that pops in at the top and fades (the current player's chip stays highlighted).
  // Not during a bluff-call window: the turn still sits with the claimer and the popup says what is happening.
  const turnText = snap.turn && snap.phase === 'playing' && rv?.phase !== 'window' && rv?.phase !== 'summary' && !finished(snap.turn) ? (snap.turn === viewer ? 'Your turn' : `${name(snap.turn)}'s turn`) : null;
  useEffect(() => {
    setTurnToast(turnText);
    if (!turnText) return;
    const t = setTimeout(() => setTurnToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [turnText]);
  // …with a soft chime when the turn really moved (a live turn event, not the first render or a reconnect snapshot).
  const lastTurn = useRef<{ turn: SeatId | null; seq: number } | null>(null);
  useEffect(() => {
    if (!finished(snap.turn) && shouldChime(turnSound, viewer, lastTurn.current, snap.turn, log, Date.now())) turnChime();
    lastTurn.current = { turn: snap.turn, seq: snap.seq };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per committed change of seq/turn
  }, [snap.turn, snap.seq]);
  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);
  const revealing = challenge && challenge.seq > revealDone ? challenge : null;
  useEffect(() => {
    if (!revealing) return;
    const t = setTimeout(() => setRevealDone(revealing.seq), REVEAL_MS);
    return () => clearTimeout(t);
  }, [revealing?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const clear = () => (setFocus(null), setClaimFor(null));
  /** Bluff: send the claim, or ask for the rank first when this play leads a new round. */
  const fixedRank = claim && claim.sameClaim !== false ? (rv?.claim?.rank ?? null) : null;
  const sendClaim = (s: Selection, rank: Rank) => {
    const cards = cardsOf(s.ref);
    sendRules?.({ type: 'claim', cards: s.positions.map((p) => cards[p]!).filter(isVisible).map((c) => c.id), rank });
    clear();
  };
  const runOn = (s: Selection, a: Action) => {
    if (a.claim) return fixedRank ? sendClaim(s, fixedRank) : (setFocus({ sel: s }), setClaimFor(s));
    if (a.intent) send(a.intent);
    clear();
  };
  const run = (a: Action) => (focus?.sel ? runOn(focus.sel, a) : (a.intent && send(a.intent), clear()));
  /** Why the selected cards can't go on `ref` right now, in plain words. */
  const whyNot = (s: Selection, ref: ZoneRef) => {
    if (trick && pileRef && sameZone(ref, pileRef)) {
      if (snap.turn !== viewer) return `Wait for your turn.${snap.turn ? ` It's ${name(snap.turn)}'s turn.` : ''}`;
      if (s.positions.length > 1) return 'Play one card at a time.';
    }
    if (claim && pileRef && sameZone(ref, pileRef)) {
      if (rv?.phase === 'window') return 'Wait: the others are deciding whether to call bluff.';
      if (snap.turn !== viewer) return `Wait for your turn.${snap.turn ? ` It's ${name(snap.turn)}'s turn.` : ''}`;
      if (s.positions.length > (claim.maxCards ?? 4)) return `Play 1 to ${claim.maxCards ?? 4} cards at a time.`;
    }
    return `You can't put those cards on ${zoneLabel(snap, viewer, ref)}.`;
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
      return setNotice(snap.turn === viewer && rv?.phase === 'play' ? 'Tap cards in your hand, then drag them here.' : (zoneHelp(def, ref.zone)?.purpose ?? null));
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
      setNotice(ref.seat ? `Those are ${name(ref.seat)}'s cards.` : `You can't move cards from ${zoneLabel(snap, viewer, ref)}.`);
      return;
    }
    setClaimFor(null);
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
      setClaimFor(null);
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
    return (
      <Zone
        key={key}
        z={z}
        label={opts.mini ? (zoneHelp(def, z.id)?.name ?? z.id) : zoneLabel(snap, viewer, ref)}
        purpose={!opts.mini && firstView && !seat ? zoneHelp(def, z.id)?.purpose : undefined}
        badge={isClaimPile && rv?.claim?.rank ? `This round: ${rankName(rv.claim.rank, 2)}` : undefined}
        cards={blindNow && hand && sameZone(ref, hand) ? cardsOf(ref).map(() => ({ hidden: true as const })) : cardsOf(ref)}
        zoneKey={key}
        selected={sel && sameZone(sel.ref, ref) ? sel.positions : []}
        dragging={drag && sameZone(drag.sel.ref, ref) ? drag.sel.positions : []}
        target={dragTargets ? dragTargets.has(key) : !!sel && !sameZone(sel.ref, ref) && cardActions(snap, viewer, sel).some((a) => a.to && sameZone(a.to, ref))}
        over={drag?.over === key}
        onCardDown={hand && sameZone(ref, hand) ? (p, e) => onCardDown(ref, p, e) : undefined}
        focused={!!focus?.pile && sameZone(focus.pile, ref)}
        glow={!focus && h.glow.includes(key)}
        mini={opts.mini}
        onZone={() => tapZone(ref, z)}
        onCard={(p) => tapCard(ref, z, p)}
      />
    );
  };

  // Counters: table ones (Pot) in the middle, per-seat ones (chips, points) on each player.
  const tableCounters = def.counters.filter((c) => c.owner === 'table');
  // The auction's score is only shown at the end (AuctionResult).
  const seatCounters = def.counters.filter((c) => c.owner === 'each' && !((auction || bids) && c.id === 'score'));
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

  // Your hand's own tools: sort, show, fold.
  const handTools = (): ReactNode[] => {
    if (!hand) return [];
    const cards = cardsOf(hand);
    const out: ReactNode[] = [];
    const btn = (label: string, onClick: () => void) => (
      <button key={label} type="button" className="btn small" onClick={onClick}>
        {label}
      </button>
    );
    if (cards.length > 1 && cards.every(isVisible) && can(snap, viewer, hand, 'reorder')) {
      const ids = cards.map((c) => c.id);
      out.push(btn('Sort by suit', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'suit') })));
      out.push(btn('Sort by rank', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'rank') })));
    }
    if (!claim && !auction && !bids && cards.some((c) => !isVisible(c) || !c.faceUp) && can(snap, viewer, hand, 'take')) out.push(btn('Show my cards', () => send({ type: 'reveal', zone: hand })));
    for (const z of def.zones) {
      const label = zoneHelp(def, z.id)?.wholeHand;
      if (label && cards.length && z.owner === 'table' && can(snap, viewer, { zone: z.id }, 'put', undefined, false))
        out.push(btn(label, () => confirm(`${label}? You sit out the rest of this round.`) && send({ type: 'move', from: hand, to: { zone: z.id }, cards: toPick(cards, [...cards.keys()]), faceUp: false })));
    }
    return out;
  };

  let finishedBefore: SeatId[] = [];
  const lines = log
    .map((e) => {
      const l = { seq: e.seq, text: describe(e, snap, viewer, finishedBefore), warn: e.kind === 'ruleFlag' && e.verdict === 'warn' };
      if (e.kind === 'rules') finishedBefore = e.view.winners;
      return l;
    })
    .slice(-60)
    .filter((l) => l.text);
  const pass = rv?.phase === 'play' && snap.turn === viewer && rv.claim && sendRules;

  return (
    <div className={`table game-${def.id}`} data-coach={tour >= 0 ? COACH[tour]!.at : undefined}>
      {turnToast && (
        <div key={turnToast} className={`turn-toast${snap.turn === viewer ? ' you' : ''}`} role="status" aria-label="Turn">
          {turnToast}
        </div>
      )}
      <div className="guide">
        <p className="guide-text" role="status" aria-live="polite" aria-label="What to do now">
          {sel && dragPlay && targetsOf(sel).size ? `${sel.positions.length} selected: drag onto the ${zoneLabel(snap, viewer, pileRef!)} (or tap it) to play.` : h.text}
        </p>
        <div className="guide-buttons">
          {h.endTurn && (
            <button type="button" className={`btn${h.done ? ' primary-btn' : ''}`} onClick={() => send({ type: 'endTurn' })}>
              End turn
            </button>
          )}
          {pass && (
            <button type="button" className="btn small" onClick={() => sendRules?.({ type: 'pass' })}>
              Pass
            </button>
          )}
          {rv?.rounds && rv.rounds > 1 && (
            <button type="button" className="btn small" onClick={() => setScoresOpen(true)}>
              Scores
            </button>
          )}
          <button type="button" className="btn rules-btn" onClick={() => setRulesOpen(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
            ?
          </button>
          {hostMenu}
        </div>
      </div>

      {claim && rv?.phase === 'window' && rv.claim && (
        <ChallengeWindow
          claimer={name(rv.claim.seat)}
          what={`${rv.claim.count} card${rv.claim.count > 1 ? 's' : ''}${rv.claim.rank ? ` as ${rankName(rv.claim.rank, rv.claim.count)}` : ''}`}
          mine={rv.claim.seat === viewer}
          canAnswer={me >= 0 && rv.claim.seat !== viewer && !rv.passes.includes(viewer) && !finished(viewer) && !!sendRules}
          deadline={windowDeadline(log)}
          onChallenge={() => sendRules?.({ type: 'challenge' })}
          onPass={() => sendRules?.({ type: 'pass' })}
        />
      )}
      {revealing && (
        <div className="reveal-backdrop" onClick={() => setRevealDone(revealing.seq)}>
          <div className={`reveal ${revealing.lied ? 'lied' : 'truth'}`} role="alertdialog" aria-label="Bluff call result">
            <p className="reveal-verdict">
              {revealing.lied ? 'Bluff!' : 'Truth!'} {name(revealing.taker)} {revealing.taker === viewer ? 'take' : 'takes'} the pile
            </p>
            {(() => {
              // Mirrors the rules: a caught liar → the caller leads; a wrong call → the claimer leads.
              const lead = revealing.lied ? revealing.caller : revealing.claimer;
              const won = rv?.winners.includes(lead);
              if (won && claim)
                return (
                  <p className="reveal-next">
                    {name(lead)} finished {placeOf(lead)}!{snap.turn && !over ? ` ${name(snap.turn)} ${snap.turn === viewer ? 'play' : 'plays'} first, any rank` : ''}
                  </p>
                );
              return (
                <p className="reveal-next">
                  {name(lead)} {won ? (lead === viewer ? 'win!' : 'wins!') : lead === viewer ? 'play first, any rank' : 'plays first, any rank'}
                </p>
              );
            })()}
            {revealing.cards.length > 0 && (
              <div className="reveal-cards" aria-label="The cards played">
                {revealing.cards.map((id) => (
                  <span key={id} className="card static">
                    <CardFace card={{ id, faceUp: true }} />
                  </span>
                ))}
              </div>
            )}
            <p className="reveal-head">
              {name(revealing.caller)} called bluff on {revealing.claimer === viewer ? 'you' : name(revealing.claimer)} (“{revealing.claim}”)
              {revealing.takerCount ? ` · ${revealing.takerCount} card${revealing.takerCount === 1 ? '' : 's'} picked up` : ''}
            </p>
          </div>
        </div>
      )}

      {opponents.length > 0 && (
        <section className="area opponents-area" aria-label="Other players">
          <h2 className="area-title">Other players</h2>
          <div className="opponents">
            {opponents.map((s) => {
              const held = eachZones.reduce((n, z) => n + cardsOf({ zone: z.id, seat: s.id }).length, 0);
              const handCount = hand ? cardsOf({ zone: hand.zone, seat: s.id }).length : held;
              return (
                <div key={s.id} className={`opponent${snap.turn === s.id ? ' turn' : ''}${finished(s.id) ? ' finished' : ''}`}>
                  <div className="opp-name">
                    {online && <span className={`dot${online[s.id] ? ' on' : ''}`} aria-label={online[s.id] ? 'online' : 'offline'} />}
                    <span className="opp-label">{s.name}</span>
                    {s.role === 'gm' && <span className="badge">Host</span>}
                    {auction?.bidder === s.id && <span className="badge kt-badge">{rv?.phase === 'bid' ? `High ${auction.high}` : `Bid ${auction.high}`}</span>}
                    {auction?.partners.includes(s.id) && <span className="badge kt-badge">Partner</span>}
                    {rv?.phase === 'bid' && auction?.passed.includes(s.id) && <span className="badge kt-passed">Passed</span>}
                    {bids && rv?.dealer === s.id && <span className="badge kt-passed">Dealer</span>}
                  </div>
                  {bids && <div className="jd-line">{bidLine(snap, bids, s.id)}</div>}
                  <div className="opp-meta">
                    {handCount} card{handCount === 1 ? '' : 's'}
                    {bids && ` · ${value('score', s.id)} pts`}
                    {seatCounters.map((c) => (
                      <span key={c.id}>
                        {' '}
                        · {value(c.id, s.id)} {c.id}
                      </span>
                    ))}
                  </div>
                  {snap.turn === s.id && <div className="opp-turn">Playing now</div>}
                  {claim ? (
                    <>
                      {finished(s.id) && <div className="opp-place">Finished {placeOf(s.id)}</div>}
                      {over && !finished(s.id) && <div className="opp-place last">Last</div>}
                    </>
                  ) : (
                    rv?.winners.includes(s.id) && <div className="opp-turn">Winner</div>
                  )}
                  {eachZones.map((z) => zone(z, s.id, { mini: true }))}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="area table-area" aria-label="Table">
        <h2 className="area-title">Table</h2>
        {auction && <AuctionStrip snap={snap} viewer={viewer} a={auction} log={log} />}
        {auction && rv?.phase === 'bid' && snap.turn === viewer && sendRules && <BidPanel a={auction} onBid={kt.bid} onPass={kt.pass} />}
        {auction && <SecretNote snap={snap} viewer={viewer} a={auction} />}
        {bids && <BidsStrip snap={snap} b={bids} />}
        {bids && rv?.phase === 'bid' && snap.turn === viewer && sendRules && <BidChips snap={snap} viewer={viewer} b={bids} onBid={kt.bid} />}
        <div className="middle">
          {def.zones
            .filter((z) => z.owner === 'table' && !offTable.has(z.id) && !(zoneHelp(def, z.id)?.hideWhenEmpty && !cardsOf({ zone: z.id }).length))
            .map((z) => zone(z, undefined))}
          {tableCounters.map((c) => (
            <div key={c.id} className="counter-tile" aria-label={`${c.id} ${value(c.id)}`}>
              <span className="zone-label">{c.id}</span>
              <span className="counter-value">{value(c.id)}</span>
              {firstView && c.id === 'pot' && <span className="purpose">Chips bet this round. The winner takes it.</span>}
            </div>
          ))}
        </div>
      </section>

      <details className="log">
        <summary>
          <span className="log-title">Moves</span> <span className="log-last">{lines.at(-1)?.text ?? 'No moves yet'}</span>
        </summary>
        <ol>
          {lines.map((l) => (
            <li key={l.seq} className={l.warn ? 'warn' : undefined}>
              {l.text}
            </li>
          ))}
        </ol>
      </details>

      {me >= 0 && (eachZones.length > 0 || seatCounters.length > 0) && (
        <section className={`area mine${snap.turn === viewer ? ' turn' : ''}`} aria-label="Your cards">
          <h2 className="area-title">Your cards</h2>
          {bids && (
            <p className="jd-me">
              You: <strong>{bidLine(snap, bids, viewer)}</strong> · {value('score', viewer)} pts{rv?.dealer === viewer ? ' · you deal' : ''}
            </p>
          )}
          {[...eachZones]
            .sort((a, b) => Number(a.id === hand?.zone) - Number(b.id === hand?.zone)) /* hand last, at the very bottom */
            .map((z) => zone(z, viewer))}
          {(() => {
            const tools = handTools();
            return tools.length > 0 && <div className="hand-tools">{tools}</div>;
          })()}
          {seatCounters.length > 0 && (
            <div className="my-counters">
              {seatCounters.map((c) => (
                <span key={c.id} className="my-counter">
                  Your {c.id}: <strong>{value(c.id, viewer)}</strong>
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
            </div>
          )}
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
      {sel && dragPlay && pileRef && targetsOf(sel).size > 0 && (
        <button type="button" className="sr-only" onClick={() => dropOn(sel, pileRef)}>
          Play the selected cards on the {zoneLabel(snap, viewer, pileRef)}
        </button>
      )}
      {auction && rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'chooseTrump' && <TrumpPicker snap={snap} viewer={viewer} a={auction} log={log} onPick={kt.trump} />}
      {auction && rv?.prompt?.seat === viewer && sendRules && rv.prompt.kind === 'callPartners' && <PartnerPicker snap={snap} viewer={viewer} a={auction} log={log} onCall={kt.partners} />}
      {(auction || bids) && <HandToast snap={snap} viewer={viewer} log={log} />}
      {rv?.history && (
        <RoundSummary
          snap={snap}
          viewer={viewer}
          log={log}
          sendRules={sendRules}
          next={bids && <NextRound snap={snap} b={bids} />}
          outcome={auction && <AuctionResult snap={snap} viewer={viewer} a={auction} brief />}
        />
      )}
      {scoresOpen && <Scoreboard snap={snap} viewer={viewer} onClose={() => setScoresOpen(false)} />}
      {claimFor && sendRules && <RankPicker count={claimFor.positions.length} onPick={(r) => sendClaim(claimFor, r)} onCancel={clear} />}
      {/* Bluff plays by drag (or tapping the pile); other games keep their named buttons. */}
      {focus && !dragPlay && (
        <ActionBar
          title={
            focus.sel
              ? selTitle(focus.sel, cardsOf(focus.sel.ref), zoneLabel(snap, viewer, focus.sel.ref))
              : `${zoneLabel(snap, viewer, focus.pile)} · ${cardsOf(focus.pile).length} card${cardsOf(focus.pile).length === 1 ? '' : 's'}`
          }
          explain={focus.pile ? zoneHelp(def, focus.pile.zone)?.purpose : undefined}
          empty={
            focus.pile
              ? 'Nothing for you to do with this pile right now.'
              : claim && rv?.phase === 'play' && snap.turn !== viewer
                ? `Wait for your turn to play these. ${snap.turn ? `It's ${name(snap.turn)}'s turn.` : ''}`
                : claim && rv?.phase === 'window'
                  ? 'First decide on the claim above.'
                  : `No moves for ${focus.sel.positions.length > 1 ? 'these cards' : 'this card'}.`
          }
          actions={actions}
          onAction={run}
          onCancel={clear}
          notice={notice}
        />
      )}

      {over && rv && rv.winners.length > 0 && !standingsClosed && <Standings order={[...rv.winners, ...stillIn(snap, rv.winners)]} last={stillIn(snap, rv.winners)} name={name} onClose={() => setStandingsClosed(true)} />}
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
  );
}

function selTitle(sel: Selection, cards: ViewCard[], from: string) {
  const picked = sel.positions.map((p) => cards[p]!).filter(Boolean);
  const shown = picked.filter(isVisible).map((c) => cardText(c.id));
  const what = shown.length === picked.length && shown.length <= 4 ? shown.join(' ') : `${picked.length} card${picked.length === 1 ? '' : 's'}`;
  return `${what} selected · from ${from}`;
}

function ActionBar(props: {
  title: string;
  explain?: string;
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
      {props.explain && <p className="ab-explain">{props.explain}</p>}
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

/** Bluff, leading a round: the cards are on their way; say what they are. One row of rank chips. */
function RankPicker({ count, onPick, onCancel }: { count: number; onPick: (r: Rank) => void; onCancel: () => void }) {
  return (
    <div className="rank-pop" role="dialog" aria-label="Claim a rank">
      <div className="rank-pop-head">
        <span>
          Say what {count > 1 ? `these ${count} cards are` : 'this card is'} (you may lie):
        </span>
        <button type="button" className="btn small" onClick={onCancel} aria-label="Cancel">
          ✕
        </button>
      </div>
      <div className="rank-row">
        {RANKS.map((r) => (
          <button key={r} type="button" className="chip rank" aria-label={`Claim ${claimText(count, r)}`} onClick={() => onPick(r)}>
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Play-to-last games (Bluff), at the end: everyone in finishing order, the player left holding cards marked as the loser. */
function Standings({ order, last, name, onClose }: { order: SeatId[]; last: SeatId[]; name: (s: SeatId) => string; onClose: () => void }) {
  return (
    <div className="overlay standings-backdrop">
      <div className="overlay-box standings" role="dialog" aria-label="Standings">
        <h2>Game over</h2>
        <ol className="standings-list">
          {order.map((s, i) => (
            <li key={s} className={last.includes(s) ? 'loser' : i === 0 ? 'first' : undefined}>
              <span className="place">{ordinal(i + 1)}</span>
              <span className="who">{name(s)}</span>
              {last.includes(s) && <span className="tag">Loser: still had cards</span>}
              {i === 0 && <span className="tag">Winner</span>}
            </li>
          ))}
        </ol>
        <div className="standings-buttons">
          <button type="button" className="btn" onClick={onClose}>
            See the table
          </button>
          <a className="btn primary-btn" href="/">
            Back to home
          </a>
        </div>
      </div>
    </div>
  );
}

/** Ticks while mounted, for countdowns. */
function useNow(ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * Bluff: someone just claimed. Everyone else gets a popup (Call bluff / Pass) with the time left; the claimer and
 * those who answered see a small waiting pill. The room lets the claim stand when time runs out.
 */
function ChallengeWindow(p: { claimer: string; what: string; mine: boolean; canAnswer: boolean; deadline: number | null; onChallenge: () => void; onPass: () => void }) {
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
          {p.mine ? `You played ${p.what}.` : `${p.claimer} played ${p.what}.`} Waiting for others… {left}s
        </span>
        {bar}
      </div>
    );
  return (
    <div className="challenge-backdrop">
      <div className="challenge" role="dialog" aria-label="Call bluff?">
        <p className="challenge-says">
          {p.claimer} played {p.what} — call bluff?
        </p>
        <div className="challenge-timer">
          {bar}
          <span className="cd-left" aria-label={`${left} seconds left`}>
            {left}s
          </span>
        </div>
        <div className="challenge-buttons">
          <button type="button" className="btn danger" onClick={p.onChallenge}>
            Call bluff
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
  purpose?: string;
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
  mini?: boolean;
  onZone: () => void;
  onCard: (pos: number) => void;
}

function Zone({ z, zoneKey: key, label, purpose, badge, cards, selected, dragging, target, over, onCardDown, focused, glow, mini, onZone, onCard }: ZoneProps) {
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
  return (
    <section
      ref={ref}
      className={`zone layout-${z.layout}${mini ? ' mini' : ''}${target ? ' target' : ''}${over ? ' over' : ''}${focused ? ' focused' : ''}${glow ? ' glow' : ''}`}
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
      {purpose && <p className="purpose">{purpose}</p>}
      {shown.length === 0 ? (
        <div className="cards">
          <span className="card empty" aria-label="empty" />
        </div>
      ) : (
        rows.map((k, r) => {
          const row = shown.slice(start(r), start(r) + k);
          return (
            <div key={r} className="cards" style={fan ? { ['--n' as string]: Math.max(k, 1) } : undefined}>
              {row.map(({ c, p }) => (
                <button
                  key={isVisible(c) ? c.id : `h${p}`}
                  type="button"
                  className={`card${selected.includes(p) ? ' selected' : ''}${dragging.includes(p) ? ' dragging' : ''}${onCardDown ? ' draggable' : ''}`}
                  aria-pressed={selected.includes(p)}
                  onClick={(e) => (e.stopPropagation(), onCard(p))}
                  onPointerDown={onCardDown && ((e) => onCardDown(p, e))}
                >
                  <CardFace card={c} />
                </button>
              ))}
            </div>
          );
        })
      )}
    </section>
  );
}
