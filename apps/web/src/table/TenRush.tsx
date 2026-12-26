'use client';
import type { CardId, SeatId } from '@cardtable/schema';
import { TEN_COUNT_SECONDS, TEN_DROP_SECONDS, tenPair } from '@cardtable/rules';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { CardFace } from './Card';
import { cardText, seatName } from './model';
import { PartyTop, Standings, StatusLine } from './party';
import { Countdown, useNow } from './Rounds';

const HIDDEN = { hidden: true } as const;
/** How long a word about the last tap stays in the status line. */
const NOTE_MS = 1300;
/** A play the room never answered (the game was paused): its cards go back. */
const GIVE_UP_MS = 4000;

type Play = { cards: [CardId, CardId] };

/** "3", "2", "1", from when it first shows. */
function Count() {
  const now = useNow(100);
  const [opened] = useState(() => Date.now());
  const left = Math.max(1, TEN_COUNT_SECONDS - Math.floor((now - opened) / 1000));
  return <strong key={left} className="tr-count">{left}</strong>;
}

/**
 * Ten Rush (ten pattern): eight open piles, yours at the bottom, and no turns. Your cards go down (face down: nobody
 * knows them yet) the moment you tap a pair, and turn over when the room says you were first.
 */
export function TenRush({ snap, viewer, sendRules, hostMenu }: ScreenProps) {
  const t = snap.rules?.ten;
  const root = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<CardId | null>(null);
  const [sent, setSent] = useState<Play[]>([]);
  const [laid, setLaid] = useState<{ n: number; spot: number } | null>(null);
  const [note, setNote] = useState<{ text: string } | null>(null);
  const live = snap.phase === 'playing';
  const top = (id: CardId | null) => !!t?.spots.some((s) => s.card === id);
  const waiting = t?.step === 'play' ? sent.filter((p) => p.cards.every(top)) : [];
  const picked = t?.step === 'play' && top(pick) ? pick : null;
  const left = t?.left[viewer] ?? 0;

  useEffect(() => {
    if (!note) return;
    const x = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(x);
  }, [note]);

  // The table changed: plays that landed are done; a card of yours covered by the other player first is a lost race.
  const before = useRef(left);
  useEffect(() => {
    const landed = Math.ceil((before.current - left) / 2);
    before.current = left;
    const lost = sent.length - waiting.length > landed || (!!pick && !picked);
    if (sent.length > waiting.length) setSent(waiting);
    if (pick && !picked) setPick(null);
    if (lost && t?.step === 'play') setNote({ text: 'Beaten to it' });
  }, [t?.n]);

  /** `n` when this drop began: tells your pick for it from one for an earlier drop. */
  const drop = t?.step === 'drop' ? t.n - t.chosen.length : null;
  const mySpot = laid && laid.n === drop ? laid.spot : null;
  /** Your next card already lies on pile `i`, face down (a last card covers only the first of the pair). */
  const backAt = (i: number) => mySpot === i || waiting.some((p, k) => p.cards.slice(0, left - 2 * k).includes(t!.spots[i]!.card));
  const backs = t?.spots.map((_, i) => backAt(i)).join();

  // Cards fly from the pile they came from; one that already lies there face down turns over.
  const was = useRef<{ card: CardId; back: boolean }[]>([]);
  useLayoutEffect(() => {
    const el = root.current;
    if (!t || !el) return;
    const old = was.current;
    was.current = t.spots.map((s, i) => ({ card: s.card, back: backAt(i) }));
    if (!old.length || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    t.spots.forEach((s, i) => {
      const { card, back } = old[i]!;
      const spot = el.querySelector(`[data-spot="${i}"]`)!;
      const fly = (what: string, seat: SeatId) => {
        const [a, b] = [el.querySelector(`[data-pile="${CSS.escape(seat)}"]`)!, spot].map((x) => x.getBoundingClientRect()) as [DOMRect, DOMRect];
        spot.querySelector(what)?.animate(
          [{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width})`, zIndex: 5 }, { transform: 'none', zIndex: 5 }],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      };
      if (card !== s.card) {
        if (back && s.by === viewer) spot.querySelector('.tr-face')?.animate([{ transform: 'rotateY(90deg)', transformOrigin: 'center' }, { transform: 'none', transformOrigin: 'center' }], { duration: 180, easing: 'ease-out' });
        else fly('.tr-face', s.by);
      } else if (!back && backAt(i)) fly('.tr-back', viewer);
    });
  }, [t?.n, backs]);

  if (!t) return null;
  const send = sendRules ?? (() => {});
  const me = t.order.includes(viewer);
  const name = (s: SeatId) => (snap.seats.some((x) => x.id === s) ? seatName(snap, viewer, s) : 'Left the game');
  // A play takes two cards: with none left to follow the ones on their way, wait for the answer.
  const racing = live && me && t.step === 'play' && left > waiting.length * 2;
  const chosen = t.chosen.includes(viewer) || mySpot !== null;
  const dropping = live && me && t.step === 'drop' && !chosen;

  const tap = (i: number) => {
    const id = t.spots[i]!.card;
    if (dropping) {
      setLaid({ n: drop!, spot: i });
      return send({ type: 'lay', spot: i });
    }
    if (!racing || backAt(i)) return;
    if (!picked || picked === id) {
      setNote(null);
      return setPick(picked ? null : id);
    }
    if (!tenPair(picked, id)) {
      setNote({ text: `${cardText(picked)} and ${cardText(id)} are not a pair` });
      return setPick(id);
    }
    const play: Play = { cards: [picked, id] };
    setNote(null);
    setPick(null);
    setSent((all) => [...all, play]);
    setTimeout(() => setSent((all) => all.filter((p) => p !== play)), GIVE_UP_MS);
    send({ type: 'cover', cards: play.cards });
  };

  const bottom = me ? viewer : t.order[0]!;
  const other = t.order.find((s) => s !== bottom)!;
  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'ready' ? 'Get ready'
    : t.step === 'count' ? (t.idle ? 'Nobody played for 20 seconds' : 'No pairs left')
    : t.step === 'drop' ? (dropping ? 'Tap a pile for your next card' : me ? `Waiting for ${name(other)} to tap a pile` : 'Both pick a pile for their next card')
    : (note?.text ?? (me ? 'Tap two cards that match or add up to 10' : 'The first to finish their pile wins'));

  const side = (seat: SeatId) => {
    const base = t.order.indexOf(seat) * 4;
    const mine = seat === bottom;
    const cards = t.left[seat] ?? 0;
    return (
      <section className={`tr-side${mine ? ' tr-mine' : ''}`} aria-label={seat === viewer ? 'Your side' : `${name(seat)}’s side`}>
        <div className="tr-who">
          <span className="tr-pile" data-pile={seat}>{cards > 0 && <CardFace card={HIDDEN} />}</span>
          <p>
            <strong>{name(seat)}</strong>
            <span>{cards} card{cards === 1 ? '' : 's'} left</span>
          </p>
        </div>
        <div className="tr-row">
          {t.spots.slice(base, base + 4).map((s, j) => {
            const i = base + j;
            return (
              <button
                key={i}
                type="button"
                data-spot={i}
                className={`tr-card${picked === s.card ? ' picked' : ''}`}
                aria-label={`${seat === viewer ? 'Your' : `${name(seat)}’s`} pile ${j + 1}: ${cardText(s.card)}`}
                aria-pressed={picked === s.card}
                disabled={!racing && !dropping}
                onClick={() => tap(i)}
              >
                {s.under && <CardFace card={{ id: s.under, faceUp: true }} />}
                <span key={s.card} className="tr-face"><CardFace card={{ id: s.card, faceUp: true }} /></span>
                {backAt(i) && <span className="tr-back"><CardFace card={HIDDEN} /></span>}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div ref={root} className={`table fb tenrush${dropping ? ' dropping' : ''}`} data-step={t.step}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <p className="gf-key">A is 1. 10, J, Q and K only match their own kind</p>
      </PartyTop>
      {side(other)}
      <div className="tr-middle">
        <StatusLine>{status}</StatusLine>
        {(t.step === 'ready' || t.step === 'count') && <Count key={t.step + t.n} />}
        {t.step === 'drop' && <Countdown key={drop} deadline={null} seconds={TEN_DROP_SECONDS} label={() => null} />}
      </div>
      {side(bottom)}
    </div>
  );
}

/** Game over: who had how many cards left, fewest first. */
export function TenRushStandings({ snap, viewer }: ResultProps) {
  const t = snap.rules?.ten;
  if (t?.step !== 'over') return null;
  const rows = t.order
    .filter((s) => snap.seats.some((x) => x.id === s))
    .sort((a, b) => t.left[a]! - t.left[b]!)
    .map((s) => [s, seatName(snap, viewer, s), `${t.left[s]} left`] as const);
  return (
    <>
      <p>First to finish their pile wins.</p>
      <Standings rows={rows} />
    </>
  );
}
