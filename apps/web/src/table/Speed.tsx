'use client';
import type { CardId, RulesView, SeatId } from '@cardtable/schema';
import { SPEED_FLIP_SECONDS, SPEED_IDLE_SECONDS, speedFits } from '@cardtable/rules';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { CardFace } from './Card';
import { cardText, seatName } from './model';
import { PartyTop, Standings, StatusLine } from './party';

type View = NonNullable<RulesView['speed']>;
type Slots = readonly (CardId | null)[];
/** A play on its way to the room: `on` = the card it was aimed at. */
export type Sent = { card: CardId; pile: number; on: CardId };

const HIDDEN = { hidden: true } as const;
/** A second tap on the same place this soon is a double tap, not a play of the card that just arrived there. */
const DOUBLE_TAP_MS = 400;
/** Warn this long before new cards come because nobody plays. */
const WARN_SECONDS = 10;
const NOTE_MS = 1800;

/**
 * The table with your plays still on their way laid on top, so a play shows at once. A play counts as lost as soon as
 * another card lies where it was aimed: the room will refuse it. One already gone from your hand has been accepted.
 */
export function withSent(g: View, slots: Slots, sent: readonly Sent[], me: SeatId) {
  const piles = [...g.piles];
  const hand = [...slots];
  const waiting: (Sent & { slot: number })[] = [];
  const lost: Sent[] = [];
  for (const p of sent) {
    const slot = hand.indexOf(p.card);
    if (slot < 0) continue;
    if (piles[p.pile]?.card !== p.on) {
      lost.push(p);
      continue;
    }
    piles[p.pile] = { card: p.card, by: me };
    hand[slot] = null;
    waiting.push({ ...p, slot });
  }
  return { piles, hand, waiting, lost };
}

/** Seconds left of a count that restarts whenever `key` changes. Counted on this phone: its clock may differ from the room's. */
function useCount(key: string, seconds: number): number {
  const [at, setAt] = useState({ key, left: seconds });
  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    const t = setInterval(() => setAt({ key, left: Math.max(1, Math.ceil((end - Date.now()) / 1000)) }), 200);
    return () => clearInterval(t);
  }, [key, seconds]);
  return at.key === key ? at.left : seconds;
}

/** One face-up card. `from` = the spot (data-spot) it flies in from when it first appears. */
function SpeedCard({ id, label, from, onTap, picked }: { id: CardId; label: string; from?: string; onTap?: (() => void) | false; picked?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const src = from && el?.closest('.speed')?.querySelector(`[data-spot="${CSS.escape(from)}"]`);
    if (!el || !src || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const [a, b] = [src.getBoundingClientRect(), el.getBoundingClientRect()];
    const fly = `translate(${a.x + a.width / 2 - b.x - b.width / 2}px, ${a.y + a.height / 2 - b.y - b.height / 2}px) scale(${Math.min(1, a.height / b.height)})`;
    el.animate([{ transform: fly, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
  }, []); // only when the card arrives
  return (
    <button ref={ref} type="button" className={`sp-card${picked ? ' picked' : ''}`} disabled={!onTap} aria-pressed={picked} aria-label={`${label}: ${cardText(id)}`} onClick={onTap || undefined}>
      <CardFace card={{ id, faceUp: true }} />
    </button>
  );
}

/** A centre pile: the top card lands on the one before it. */
function Pile({ top, ...card }: { top: CardId | null; label: string; from?: string; onTap?: (() => void) | false }) {
  const [pair, setPair] = useState<{ top: CardId | null; under: CardId | null }>({ top, under: null });
  if (pair.top !== top) setPair({ top, under: pair.top });
  return (
    <div className="sp-place">
      {pair.under && (
        <span className="sp-under" aria-hidden="true">
          <CardFace card={{ id: pair.under, faceUp: true }} />
        </span>
      )}
      {top && <SpeedCard key={top} id={top} {...card} />}
    </div>
  );
}

/**
 * Speed (speed pattern): the other player's card backs, two piles to play on between the two stuck piles, your five
 * cards. No turns: the status line says whether you can play. Your play shows at once; if the other player was first,
 * the card comes back and the status line says so.
 */
export function Speed({ snap, viewer, sendRules, hostMenu }: ScreenProps) {
  const g = snap.rules?.speed;
  const [sent, setSent] = useState<Sent[]>([]);
  const [picked, setPicked] = useState<CardId | null>(null);
  const [note, setNote] = useState<{ text: string } | null>(null);
  const live = snap.phase === 'playing' && !!g && g.step !== 'over';
  const slots = snap.rules?.slots?.[viewer];
  const now = g && withSent(g, slots ?? [], live ? sent : [], viewer);
  const count = useCount(`${g?.n}:${live}`, g?.step === 'flip' ? SPEED_FLIP_SECONDS : SPEED_IDLE_SECONDS);
  const tapped = useRef({ slot: -1, at: 0 });
  /** The centre cards when the finger went down: a tap never lands on a card that came after that. */
  const seen = useRef<(CardId | undefined)[] | null>(null);
  const started = useRef(false);
  useEffect(() => void (started.current = true), []);

  const beaten = (p: Sent) => {
    const by = g?.piles[p.pile]?.by;
    setNote({ text: `${by && by !== viewer ? `${seatName(snap, viewer, by)} got there first.` : 'New cards came first.'} You keep ${cardText(p.card)}` });
  };
  const settled = !!now && now.waiting.length !== sent.length;
  useEffect(() => {
    if (!settled) return;
    setSent(now.waiting);
    if (now.lost[0]) beaten(now.lost[0]);
  }, [settled, g, sent]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [note]);

  if (!g || !now) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const { piles, hand, waiting, lost } = now;
  const fits = (c: CardId | null) => (live && c ? [0, 1].filter((i) => piles[i] && speedFits(c, piles[i]!.card)) : []);
  const choice = picked && hand.includes(picked) && fits(picked).length ? picked : null;
  const canPlay = hand.some((c) => fits(c).length);

  const play = (card: CardId, pile: number) => {
    const on = piles[pile]!.card;
    const p = { card, pile, on };
    const saw = seen.current;
    seen.current = null;
    setPicked(null);
    if (saw && !saw.includes(on)) return beaten(p);
    setNote(null);
    setSent([...waiting, p]);
    sendRules?.({ type: 'speed', ...p });
  };
  const tap = (card: CardId, slot: number) => {
    const at = Date.now();
    if (tapped.current.slot === slot && at - tapped.current.at < DOUBLE_TAP_MS) return;
    tapped.current = { slot, at };
    const where = fits(card);
    if (where.length === 1) return play(card, where[0]!);
    if (!where.length) return setNote({ text: `${cardText(card)} doesn’t fit either pile` });
    setPicked(card === choice ? null : card);
  };

  const flipping = live && g.step === 'flip';
  const starting = !g.piles[0];
  const status =
    g.step === 'over' ? 'Game over'
    : !live ? 'Paused'
    : flipping && starting ? `Get ready. First cards in ${count}`
    : flipping ? `Nobody can play. ${g.stuck ? 'New' : 'Reshuffled'} cards in ${count}`
    : note ? note.text
    : !slots ? 'They play at the same time. First to finish wins'
    : choice ? `${cardText(choice)} fits both piles. Tap the pile you want`
    : canPlay ? `Play a card one higher or lower${count <= WARN_SECONDS ? `. New cards in ${count}` : ''}`
    : `No plays for you, wait${count <= WARN_SECONDS ? `. New cards in ${count}` : ''}`;

  const leftText = (n: number) => `${n} card${n === 1 ? '' : 's'} left`;
  const mineLeft = (g.left[viewer] ?? 0) - waiting.length;
  /** My face-down pile still has cards: a played card's slot shows the next one's back until the room deals it. */
  const pileLeft = slots ? (g.left[viewer] ?? 0) - slots.filter(Boolean).length : 0;
  const from = (spot: string) => (started.current ? spot : undefined);

  const stuck = (i: number) => (
    <div className="sp-pile">
      <div className="sp-place" data-spot={`stuck-${i}`} role="img" aria-label={`Stuck pile: ${g.stuck} cards`}>
        {g.stuck > 0 && <CardFace card={HIDDEN} />}
      </div>
      <span>If stuck · {g.stuck}</span>
    </div>
  );
  const pile = (i: number) => {
    const top = piles[i];
    const mine = waiting.find((p) => p.card === top?.card);
    return (
      <div className={`sp-pile${choice && fits(choice).includes(i) ? ' pick' : ''}`} data-spot={`pile-${i}`}>
        <Pile
          top={top?.card ?? null}
          label={i ? 'Right pile' : 'Left pile'}
          from={from(mine ? `slot-${mine.slot}` : top?.by ? `seat-${top.by}` : `stuck-${i}`)}
          onTap={!!choice && fits(choice).includes(i) && (() => play(choice, i))}
        />
      </div>
    );
  };

  return (
    <div className="table fb speed">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <p className="sp-key">One higher or lower, any suit. A goes on K or 2</p>
      </PartyTop>
      {g.order.filter((s) => s !== viewer).map((s) => (
        <section key={s} className="sp-them" aria-label={`${name(s)}'s cards`}>
          <span className="sp-name">{name(s)}</span>
          <span className="sp-backs" data-spot={`seat-${s}`} aria-hidden="true">
            {Array.from({ length: Math.min(5, g.left[s]!) }, (_, i) => (
              <CardFace key={i} card={HIDDEN} />
            ))}
          </span>
          <strong>{leftText(g.left[s]!)}</strong>
        </section>
      ))}

      <div className="sp-middle">
        {stuck(0)}
        {pile(0)}
        {pile(1)}
        {stuck(1)}
        {flipping && (
          <span key={count} className="sp-count" aria-hidden="true">
            {count}
          </span>
        )}
      </div>

      <StatusLine className={canPlay ? 'go' : ''}>{status}</StatusLine>

      {slots && (
        <section className="sp-mine" aria-label="Your cards">
          <p className="sp-me">
            <span className="sp-back" data-spot={`seat-${viewer}`} aria-hidden="true">
              {pileLeft > 0 && <CardFace card={HIDDEN} />}
            </span>
            <span className="sp-name">You</span>
            <strong>{leftText(mineLeft)}</strong>
          </p>
          <div className="sp-hand" onPointerDown={() => (seen.current = piles.map((p) => p?.card))}>
            {hand.map((id, i) => (
              <div key={i} className="sp-place" data-spot={`slot-${i}`}>
                {id ? (
                  <SpeedCard
                    key={id}
                    id={id}
                    label={`Your card ${i + 1}`}
                    picked={id === choice}
                    from={from(lost.some((p) => p.card === id) ? `pile-${lost.find((p) => p.card === id)!.pile}` : `seat-${viewer}`)}
                    onTap={live && !flipping && (() => tap(id, i))} // nothing shows which cards fit: spotting them is the game
                  />
                ) : (
                  slots[i] && pileLeft > 0 && <CardFace card={HIDDEN} />
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** Game over: the cards each player still had, the winner first. */
export function SpeedStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.speed;
  if (g?.step !== 'over') return null;
  const rows = [...g.order].sort((a, b) => g.left[a]! - g.left[b]!).map((s) => [s, seatName(snap, viewer, s), `${g.left[s]} left`] as const);
  return (
    <>
      <p>{g.order.length > 1 ? 'First to play all 20 cards wins.' : 'The other player left.'}</p>
      <Standings rows={rows} ranked />
    </>
  );
}
