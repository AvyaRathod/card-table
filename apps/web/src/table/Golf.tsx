'use client';
import type { CardId, SeatId } from '@cardtable/schema';
import { GOLF_FLIPS, golfPairs, golfScore } from '@cardtable/rules';
import { type ReactNode, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { CardFace } from './Card';
import { cardText, seatName } from './model';
import { PartyTop, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

const HIDDEN = { hidden: true } as const;

/** One card: a button when it can be tapped now. `label` says where it is ("Your card 3"). */
function GolfCard({ id, label, onTap, className = '' }: { id: CardId | null; label: string; onTap?: (() => void) | false; className?: string }) {
  const face = <CardFace card={id ? { id, faceUp: true } : HIDDEN} />;
  const cls = `gf-card${id ? ' up' : ''}${className}`;
  const text = `${label}: ${id ? cardText(id) : 'face down'}`;
  return onTap ? (
    <button type="button" className={`${cls} tap`} aria-label={text} onClick={onTap}>
      {face}
    </button>
  ) : (
    <span className={cls} role="img" aria-label={text}>
      {face}
    </span>
  );
}

/** The room's turn timer. The screen isn't told its length, so the bar starts full when the turn does. */
function TurnClock({ deadline }: { deadline: number }) {
  const [seconds] = useState(() => Math.max(1, Math.ceil((deadline - Date.now()) / 1000)));
  return <Countdown deadline={deadline} seconds={seconds} label={(n) => `${n}s left`} />;
}

/**
 * Golf (golf pattern): everyone's six cards, the stock and the discard pile. The status line says what to tap, and only
 * what can be tapped now lights up.
 */
export function Golf({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const g = snap.rules?.golf;
  if (!g) return null;
  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const mine = g.grids[viewer];
  const toFlip = (s: SeatId) => GOLF_FLIPS - (g.grids[s] ?? []).filter(Boolean).length;
  const flipping = live && g.step === 'flip' && !!mine && toFlip(viewer) > 0;
  const myTurn = live && g.step === 'play' && g.turn === viewer;
  const choosing = myTurn && !g.drawn;
  const placing = myTurn && !!g.drawn;
  const others = g.order.filter((s) => s !== viewer);
  const waiting = g.order.filter((s) => toFlip(s) > 0).map(name);

  const status =
    g.step === 'over' ? 'Game over'
    : flipping ? `Tap ${toFlip(viewer) === GOLF_FLIPS ? 'any 2 of your cards' : '1 more card'} to turn ${toFlip(viewer) === GOLF_FLIPS ? 'them' : 'it'} up.`
    : g.step === 'flip' ? `Waiting for ${waiting.join(', ')} to turn up 2 cards…`
    : choosing ? `Your turn${g.closer ? ' (your last)' : ''}: take a card from the stock or the discard pile.`
    : placing ? `You took ${cardText(g.drawn!.card)}. Tap the card of yours it replaces.`
    : `${name(g.turn!)} ${g.drawn ? `took ${cardText(g.drawn.card)} and is choosing where it goes…` : 'takes a card…'}`;

  const grid = (s: SeatId, big: boolean): ReactNode => {
    const cards = g.grids[s]!;
    const pairs = golfPairs(cards);
    return (
      <section key={s} className={`gf-seat${big ? ' big' : ''}${g.turn === s ? ' turn' : ''}`} aria-label={s === viewer ? 'Your cards' : `${name(s)}'s cards`}>
        <p className="gf-who">
          <span className="gf-name">{name(s)}</span>
          <strong title="Points in the cards turned up">{golfScore(cards)}</strong>
          {g.closer === s && <span className="badge">All up</span>}
        </p>
        <div className="gf-grid">
          {cards.map((id, i) => (
            <GolfCard
              key={`${i}:${id}`}
              id={id}
              label={`${s === viewer ? 'Your' : `${name(s)}'s`} card ${i + 1}`}
              className={`${pairs.includes(i % 3) ? ' paired' : ''}${!big && g.last?.seat === s && g.last.slot === i ? ' ring' : ''}`}
              onTap={big && ((flipping && !id && (() => send({ type: 'golf', act: 'flip', slot: i }))) || (placing && (() => send({ type: 'golf', act: 'place', slot: i }))))}
            />
          ))}
        </div>
      </section>
    );
  };

  return (
    <div className="table fb golf">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <p className="gf-key">K 0 · 2 is −2 · A 1 · J Q 10 · pair in a column 0</p>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <div className="gf-others">{others.map((s) => grid(s, false))}</div>

      <div className="gf-middle">
        <div className="gf-pile">
          {g.stock > 0 ? <GolfCard id={null} label="Stock" onTap={choosing && (() => send({ type: 'golf', act: 'draw' }))} /> : <span className="gf-gap" />}
          <span>Stock · {g.stock}</span>
        </div>
        <div className="gf-pile">
          {g.discard ? <GolfCard key={g.discard} id={g.discard} label="Discard pile" onTap={choosing && (() => send({ type: 'golf', act: 'take' }))} /> : <span className="gf-gap" />}
          <span>Discard</span>
        </div>
        {g.drawn && (
          <div className="gf-pile gf-drawn">
            <GolfCard id={g.drawn.card} label="Card taken" />
            <span>{g.turn === viewer ? 'You took' : `${name(g.turn!)} took`}</span>
          </div>
        )}
      </div>

      <StatusLine>{status}</StatusLine>
      {mine && grid(viewer, true)}
      {g.closer && g.step === 'play' && (
        <p className="gf-last">
          {name(g.closer)} {g.closer === viewer ? 'have' : 'has'} every card up: one last turn for everyone else.
        </p>
      )}
    </div>
  );
}

/** Game over: totals, lowest first, with each player's cards. */
export function GolfStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.golf;
  if (g?.step !== 'over') return null;
  const rows = g.order
    .map((s) => [s, golfScore(g.grids[s] ?? [])] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([s, n]) => [s, `${seatName(snap, viewer, s)}: ${(g.grids[s] ?? []).map((c) => c && cardText(c)).join(' ')}`, n] as const);
  return (
    <>
      <p>Lowest total wins.</p>
      <Standings rows={rows} ranked />
    </>
  );
}
