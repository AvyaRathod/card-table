'use client';
import { Avatar } from '../avatar/Avatar';
import { type CardId, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { boomFits } from '@cardtable/rules';
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { CardFace } from './Card';
import { cardText, seatName, sortedOrder } from './model';
import { PartyTop, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';
import { missileSound, soundOn, unlockAudio } from './sound';

type Boom = NonNullable<RulesView['boom']>;

const SUIT = { S: 'spade', H: 'heart', D: 'diamond', C: 'club' } as const;
const RANK: Record<string, string> = { A: 'ace', K: 'king', Q: 'queen', J: 'jack' };
/** What the starting card asks for: "hearts or 7", and as a move "a heart or a 7". */
function toMatch(start: CardId): { label: string; move: string } {
  const c = parseCardId(start);
  const [suit, rank] = [SUIT[c.suit!], RANK[c.rank] ?? c.rank];
  return { label: `${suit}s or ${rank}`, move: `a ${suit} or ${c.rank === 'A' || c.rank === '8' ? 'an' : 'a'} ${rank}` };
}
const count = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLY_MS = 450;

/**
 * Cards fly to where they are now: a played one from its owner's hand (or name), a drawn one from the pile, one by one.
 * Every `data-fly` element is a place; a new one with a `data-from` starts at that place.
 */
function useFlyIn(root: RefObject<HTMLElement | null>, b: Boom | undefined, viewer: SeatId) {
  const last = useRef<{ viewer: SeatId; spots: Map<string, DOMRect> } | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !b) return;
    const places = [...el.querySelectorAll<HTMLElement>('[data-fly]')];
    const at = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      return new DOMRect(r.x + scrollX, r.y + scrollY, r.width, r.height);
    };
    if (!el.animate || calm()) return;
    const was = last.current;
    const spots = new Map(places.map((e) => [e.dataset.fly!, at(e)]));
    last.current = { viewer, spots };
    // The first look, or another player's view (the phone was passed on): nothing moved.
    if (!was || was.viewer !== viewer) return;
    const fresh = places.filter((e) => e.dataset.from && !was.spots.has(e.dataset.fly!));
    const drawn = fresh.filter((e) => e.dataset.from === 'pile');
    for (const e of fresh) {
      const from = was.spots.get(e.dataset.fly!.replace('mid:', 'hand:')) ?? was.spots.get(e.dataset.from!);
      const to = spots.get(e.dataset.fly!)!;
      if (!from || !to.width) continue;
      const start = `translate(${from.x + from.width / 2 - to.x - to.width / 2}px, ${from.y + from.height / 2 - to.y - to.height / 2}px)`;
      e.animate([{ transform: start, opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.9 }, { transform: 'none' }], {
        duration: FLY_MS,
        delay: Math.max(0, drawn.indexOf(e)) * Math.min(160, 2000 / drawn.length),
        easing: 'cubic-bezier(.3,.1,.2,1)',
        fill: 'backwards',
      });
    }
  }, [root, b, viewer]);
}

/** Go Boom (boom pattern): the card to match, what was played on it, the draw pile, and your hand with only what fits lit. */
export function GoBoom({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const b = snap.rules?.boom;
  const table = useRef<HTMLDivElement>(null);
  useFlyIn(table, b, viewer);
  useEffect(() => {
    addEventListener('pointerdown', unlockAudio);
    return () => removeEventListener('pointerdown', unlockAudio);
  }, []);
  // Someone went out while we watched (not a finished game opened again, nor one that ended because players left).
  const [boom, setBoom] = useState(false);
  const step = useRef(b?.step);
  useEffect(() => {
    const ended = b?.step === 'over' && step.current === 'play' && b.counts[snap.rules!.winners[0]!] === 0;
    step.current = b?.step;
    setBoom(ended);
    if (ended && soundOn()) missileSound('hit', calm() ? 0 : FLY_MS / 1000);
  }, [b?.step]);
  if (!b) return null;

  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const hand = sortedOrder(snap.rules!.hands?.[viewer] ?? [], 'suit');
  const myTurn = live && b.step === 'play' && b.turn === viewer;
  const fits = (id: CardId) => myTurn && boomFits(id, b.start);
  const mustDraw = myTurn && !hand.some(fits);
  const me = b.order.indexOf(viewer);
  const others = [...b.order.slice(me + 1), ...b.order.slice(0, Math.max(0, me))];
  const match = b.start && toMatch(b.start);
  const starter = b.played.find((p) => p.card === b.start)?.seat;
  const winner = snap.rules!.winners[0];

  const status =
    b.step === 'over' ? (winner && b.counts[winner] === 0 ? `${name(winner)} ${winner === viewer ? 'have' : 'has'} no cards left` : 'Game over')
    : b.step === 'won' ? (b.best ? `${name(b.best)} won the hand` : `${name(b.turn!)} ${b.turn === viewer ? 'start' : 'starts'} the next hand`)
    : mustDraw ? 'Nothing fits. Tap the pile to draw'
    : myTurn ? (match ? `Play ${match.move}` : 'Start the hand with any card')
    : !b.turn ? 'Dealing…'
    : b.start ? `Waiting for ${name(b.turn)}` : `${name(b.turn)} starts the hand`;

  const pile = (
    <>
      {b.stock > 0 ? <CardFace card={{ hidden: true }} /> : <span className="gb-gap" />}
      <span>{b.stock ? count(b.stock) : 'Pile empty'}</span>
    </>
  );
  const highest = (s: SeatId | undefined) => !!s && b.best === s && <span className="gb-best">{b.step === 'won' ? 'Won' : 'Highest'}</span>;

  return (
    <div className="table fb go-boom" ref={table}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <p className="gf-key">First to run out of cards wins</p>
      </PartyTop>
      {live && b.step === 'play' && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <ul className="gb-others" aria-label="Other players" style={{ '--n': others.length } as CSSProperties}>
        {others.map((s) => (
          <li key={s} className={b.turn === s ? 'turn' : undefined} data-fly={`seat:${s}`}>
            <Avatar name={name(s)} seat={s} small />
            <strong>{name(s)}</strong>
            <span>{b.drew[s] ? `Drew ${b.drew[s]}, has ${b.counts[s]}` : count(b.counts[s]!)}</span>
            {Array.from({ length: Math.min(b.drew[s] ?? 0, 10) }, (_, i) => (
              <i key={i} className="gb-ghost" aria-hidden="true" data-fly={`ghost:${s}:${i}`} data-from="pile">
                <CardFace card={{ hidden: true }} />
              </i>
            ))}
          </li>
        ))}
      </ul>

      <section className={`gb-mid gb-${b.step}`} aria-label="This hand">
        <div className="gb-lead">
          <div className="gb-pile" data-fly="pile">
            {mustDraw ? (
              <button type="button" className="tap" aria-label={`Draw pile, ${count(b.stock)}: draw until a card fits`} onClick={() => send({ type: 'boom', act: 'draw' })}>
                {pile}
              </button>
            ) : (
              pile
            )}
          </div>
          <figure className="gb-start" aria-label="Card to match">
            {b.start ? (
              <div key={b.start} className="gb-play" data-fly={`mid:${b.start}`} data-from={`seat:${starter}`}>
                <CardFace card={{ id: b.start, faceUp: true }} />
              </div>
            ) : (
              <span className="gb-gap" />
            )}
            <figcaption>
              <span>Match this</span>
              <strong>{match ? match.label : 'No card yet'}</strong>
              {starter && <span className="gb-name">{name(starter)}</span>}
              {highest(starter)}
            </figcaption>
          </figure>
        </div>
        <ul className="gb-played" aria-label="Played to this hand">
          {b.played
            .filter((p) => p.card !== b.start)
            .map((p) => (
              <li key={p.card}>
                <div className="gb-play" data-fly={`mid:${p.card}`} data-from={`seat:${p.seat}`}>
                  <CardFace card={{ id: p.card, faceUp: true }} />
                </div>
                <span className="gb-name">{name(p.seat)}</span>
                {highest(p.seat)}
              </li>
            ))}
        </ul>
        {boom && (
          <p className="gb-boom" aria-hidden="true">
            Boom
          </p>
        )}
      </section>

      <div className="gb-say">
        <StatusLine className={myTurn ? 'gb-you' : ''}>{status}</StatusLine>
        {!!b.skipped.length && (
          <p className="gb-skip" role="status">
            The pile is empty, {b.skipped.map((s) => (s === viewer ? 'you' : name(s))).join(' and ')} {b.skipped.length === 1 && b.skipped[0] !== viewer ? 'skips' : 'skip'}
          </p>
        )}
      </div>

      {me >= 0 && (
        <section className="gb-mine" aria-label="Your cards">
          <p>{hand.length ? `Your ${count(hand.length)}` : 'No cards left'}</p>
          <ul className={`gb-hand${myTurn ? ' turn' : ''}`} style={{ '--n': Math.max(2, hand.length) } as CSSProperties}>
            {hand.map((id) => (
              <li key={id} data-fly={`hand:${id}`} data-from="pile">
                {fits(id) ? (
                  <button type="button" className="tap" aria-label={`Play ${cardText(id)}`} onClick={() => send({ type: 'boom', act: 'play', card: id })}>
                    <CardFace card={{ id, faceUp: true }} />
                  </button>
                ) : (
                  <CardFace card={{ id, faceUp: true }} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Game over: who went out, then the others by cards left. */
export function GoBoomStandings({ snap, viewer }: ResultProps) {
  const b = snap.rules?.boom;
  if (!b) return null;
  const rows = [...b.order].sort((x, y) => b.counts[x]! - b.counts[y]!).map((s) => [s, seatName(snap, viewer, s), b.counts[s]!] as const);
  return (
    <>
      <p>Cards left:</p>
      <Standings rows={rows} ranked />
    </>
  );
}
