'use client';
// Hearts table parts: the round strip and the 3-card pass. Scores, round summary and final standings are the generic
// multi-round parts (./Rounds): Hearts points are negative, so the highest total is the best.
import { type CardId, type RulesView, type SeatId, type Snapshot, parseCardId } from '@cardtable/schema';
import { useState } from 'react';
import { cardText, handRef, isVisible } from './model';

export type Hearts = NonNullable<RulesView['hearts']>;

const WHERE = { left: 'to the left', right: 'to the right', across: 'across' } as const;
const SUIT_ORDER = 'CDSH';
const RANK_ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const sortKey = (id: CardId) => {
  const c = parseCardId(id);
  return SUIT_ORDER.indexOf(c.suit ?? '') * 20 + RANK_ORDER.indexOf(c.rank);
};
const red = (id: CardId) => ['H', 'D'].includes(parseCardId(id).suit ?? '');

/** "Pass 3 to the left" / "No passing this round", and where you are against the target. */
export const passLine = (h: Hearts) => (h.pass === 'none' ? 'No passing this round' : `Pass 3 ${WHERE[h.pass]}`);

/** The header strip: "Round 2 · Pass 3 to the right · Game ends at −100", and the cards you were passed. */
export function HeartsStrip({ snap, viewer, h }: { snap: Snapshot; viewer: SeatId; h: Hearts }) {
  const rv = snap.rules!;
  const got = rv.received?.[viewer];
  return (
    <div className="kt-strip jd-strip" role="status" aria-label="Round">
      <span className="kt-item">
        Round <strong>{rv.round}</strong>
      </span>
      <span className="kt-item">{passLine(h)}</span>
      <span className="kt-item kt-muted">Highest score wins · ends at −{h.target}</span>
      {got && rv.phase !== 'bid' && <span className="kt-item">You got {got.map(cardText).join(' ')}</span>}
    </div>
  );
}

/** Pick 3 of your cards and pass them. After passing: who the table is waiting for. */
export function HeartsPass({ snap, viewer, h, onPass }: { snap: Snapshot; viewer: SeatId; h: Hearts; onPass: (cards: CardId[]) => void }) {
  const [picked, setPicked] = useState<CardId[]>([]);
  const ref = handRef(snap, viewer);
  const cards = (ref ? (snap.zones[`${ref.zone}@${viewer}`]?.cards ?? []) : []).filter(isVisible).map((c) => c.id);
  const mine = [...cards].sort((a, b) => sortKey(a) - sortKey(b));
  if (h.passed.includes(viewer)) {
    const waiting = snap.seats.filter((s) => s.plays && !h.passed.includes(s.id)).map((s) => (s.id === viewer ? 'you' : s.name));
    return (
      <p className="jd-bid-head" role="status">
        Passed. Waiting for {waiting.join(', ')}…
      </p>
    );
  }
  const toggle = (id: CardId) => setPicked(picked.includes(id) ? picked.filter((c) => c !== id) : picked.length < 3 ? [...picked, id] : [...picked.slice(1), id]);
  return (
    <div className="kt-pop" role="dialog" aria-label="Pass 3 cards">
      <p className="kt-pop-head">{passLine(h)}</p>
      <p className="kt-pop-sub">Pick the 3 cards you want to get rid of. Everyone passes at once.</p>
      <div className="kt-row hearts-pass">
        {mine.map((id) => (
          <button key={id} type="button" className={`chip kt-card${red(id) ? ' red' : ''}`} aria-pressed={picked.includes(id)} onClick={() => toggle(id)}>
            {cardText(id)}
          </button>
        ))}
      </div>
      <button type="button" className="btn primary-btn kt-confirm" disabled={picked.length !== 3} onClick={() => onPass(picked)}>
        {picked.length === 3 ? `Pass ${picked.map(cardText).join(', ')}` : `Pick ${3 - picked.length} more`}
      </button>
    </div>
  );
}
