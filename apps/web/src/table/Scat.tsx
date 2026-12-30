'use client';
import { Avatar } from '../avatar/Avatar';
import type { CardId, RulesView, SeatId } from '@cardtable/schema';
import { SCAT_REVEAL_SECONDS, scatBest, scatPoints } from '@cardtable/rules';
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { CardFace } from './Card';
import { cardText, seatName } from './model';
import { PointsKey } from './PointsKey';
import { ActionDock, PartyTop, Standings, StatusLine, useFollow } from './party';
import { Countdown, TurnClock } from './Rounds';
import { turnChime, unlockAudio } from './sound';

type Game = NonNullable<RulesView['scat']>;

const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' } as const;
const points = (n: number) => (n % 1 ? `${Math.floor(n)}½` : String(n));
const list = (names: string[]) => new Intl.ListFormat('en').format(names);
/** "Asha loses", "You lose", "Asha and Ravi lose". */
const does = (names: string[], one: string, many: string) => `${list(names)} ${names.length === 1 && names[0] !== 'You' ? one : many}`;

/** One card: a button when it can be tapped now. */
function ScatCard({ id, label, onTap }: { id: CardId | null; label: string; onTap?: (() => void) | false }) {
  const face = <CardFace card={id ? { id, faceUp: true } : { hidden: true }} />;
  const text = `${label}: ${id ? cardText(id) : 'face down'}`;
  const at = id ? { 'data-card': id } : {};
  return onTap ? (
    <button type="button" className="sc-card tap" aria-label={text} onClick={onTap} {...at}>
      {face}
    </button>
  ) : (
    <span className="sc-card" role="img" aria-label={text} {...at}>
      {face}
    </span>
  );
}

/** Lives left as filled dots, lost ones hollow. */
const Lives = ({ g, seat }: { g: Game; seat: SeatId }) => {
  const n = g.lives[seat] ?? 0;
  return (
    <span className="sc-lives" role="img" aria-label={`${n} ${n === 1 ? 'life' : 'lives'} left`}>
      {Array.from({ length: g.max }, (_, i) => (
        <i key={i} className={i < n ? 'on' : ''} />
      ))}
    </span>
  );
};

type Spot = { x: number; y: number; w: number };

/** Cards move from where they were: a pile to a hand or a player, a hand or a player to the discard pile. Nothing moves for people who asked for less motion. */
function useMoves(root: RefObject<HTMLElement | null>, last: Game['last'], me: SeatId) {
  const prev = useRef<{ me: SeatId; n: number; hand: Map<string, Spot | null> } | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const o = el.getBoundingClientRect();
    const at = (e: Element | null | undefined): Spot | null => {
      const r = e?.getBoundingClientRect();
      return r?.width ? { x: r.left - o.left, y: r.top - o.top, w: r.width } : null;
    };
    const hand = [...el.querySelectorAll<HTMLElement>('.sc-hand [data-card]')];
    const was = prev.current;
    prev.current = { me, n: last?.n ?? 0, hand: new Map(hand.map((e) => [e.dataset.card!, at(e)])) };
    // The first look, or another player's view (test mode passes the phone): nothing moved.
    if (!was || was.me !== me || !last || last.n <= was.n || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const [stock, discard] = [...el.querySelectorAll('.sc-pile > :first-child')];
    const box = at(el.querySelector(`[data-seat="${CSS.escape(last.seat)}"]`));
    const seat = box && { x: box.x + box.w / 2 - 14, y: box.y, w: 28 };
    const timing = { duration: 420, easing: 'cubic-bezier(.3,.1,.2,1)' };
    const fly = (e: Element | undefined, from: Spot | null | undefined) => {
      const to = at(e);
      if (from && to) e!.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w})`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], timing);
    };
    const pile = at(last.took ? discard : stock);
    if (last.out) fly(discard, was.hand.get(last.out) ?? seat);
    else if (last.seat === me) fly(hand.at(-1), pile);
    else if (pile && seat) el.querySelector('.sc-ghost')?.animate([pile, seat].map((s) => ({ opacity: 1, transform: `translate(${s.x}px, ${s.y}px) scale(${s.w / pile.w})` })), timing);
  });
}

/** The end of a round: everyone's cards face up, lowest first, who lost a life, and when the next round starts. */
function Shown({ g, name }: { g: Game; name: (s: SeatId) => string }) {
  const { hands, lost } = g.shown!;
  const rows = Object.entries(hands).map(([s, cards]) => ({ s, cards, best: scatBest(cards) })).sort((a, b) => a.best.score - b.best.score);
  return (
    <ul className="sc-shown" aria-label="Everyone’s cards" style={{ '--n': rows.length } as CSSProperties}>
      {rows.map(({ s, cards, best }) => (
        <li key={s} className={lost.includes(s) ? 'lost' : ''}>
          <p className="sc-line">
            <Avatar name={name(s)} seat={s} />
            <strong className="sc-name">{name(s)}</strong>
            <Lives g={g} seat={s} />
          </p>
          <div className="sc-cards">
            {cards.map((c) => (
              <span key={c} className={best.counts.includes(c) ? 'counts' : ''}>
                <ScatCard id={c} label={best.counts.includes(c) ? 'Counts' : 'Does not count'} />
              </span>
            ))}
          </div>
          <p className="sc-line">
            <strong>{points(best.score)}</strong>
            {lost.includes(s) && <span className="sc-lost">{g.lives[s] ? 'Loses a life' : 'Out of lives'}</span>}
          </p>
        </li>
      ))}
    </ul>
  );
}

/**
 * Scat (scat pattern): the other players and their lives, the two piles, your three cards with what they add up to, and
 * Knock. Between rounds every hand is on show.
 */
export function Scat({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const g = snap.rules?.scat;
  const root = useRef<HTMLDivElement>(null);
  /** The turn in which Knock was tapped: it asks once more before it counts. */
  const row = useFollow<HTMLUListElement>('.turn');
  const [asking, setAsking] = useState<number | null>(null);
  const live = snap.phase === 'playing';
  const myTurn = live && g?.step === 'play' && g.turn === viewer;
  useMoves(root, g?.last ?? null, viewer);
  useEffect(() => {
    addEventListener('pointerdown', unlockAudio);
    return () => removeEventListener('pointerdown', unlockAudio);
  }, []);
  useEffect(() => {
    if (myTurn) turnChime(); // silent until the first tap on the page
  }, [myTurn]);
  if (!g) return null;

  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const hand = snap.rules!.hands?.[viewer] ?? [];
  const best = scatBest(hand);
  const choosing = myTurn && !g.taken;
  const knocking = choosing && !g.knocker && asking === g.turns;
  const i = g.order.indexOf(viewer);
  const others = [...g.order.slice(i + 1), ...g.order.slice(0, Math.max(0, i))];
  const knocked = g.knocker ? `${name(g.knocker)} knocked. ` : '';
  const gm = snap.seats.find((s) => s.id === viewer)?.role === 'gm';

  let status = 'Dealing…';
  if (g.step === 'over') status = `${does(snap.rules!.winners.map(name), 'wins', 'win')} the game!`;
  else if (g.shown) status = g.shown.won.length ? `${does(g.shown.won.map(name), 'has', 'have')} 31!` : `${knocked}Here are all the cards`;
  else if (knocking) status = `Knock with ${points(best.score)}? Everyone else gets one last turn`;
  else if (choosing) status = g.knocker ? `${knocked}Your last turn: take a card` : 'Take a card, or knock to end the round';
  else if (myTurn) status = `${g.knocker ? 'Your last turn. ' : ''}Tap a card to discard`;
  else if (g.turn) {
    const took = g.taken === 'discard' && g.last?.took ? `took ${cardText(g.last.took)}` : 'drew from the stock';
    status = g.taken ? `${knocked}${name(g.turn)} ${took} and is choosing a discard…` : g.knocker ? `${knocked}${name(g.turn)} has a last turn…` : `${name(g.turn)} is taking a card…`;
  }

  if (g.shown) {
    const { hands, lost } = g.shown;
    const tied = new Set(Object.values(hands).map((h) => scatBest(h).score)).size === 1;
    const [hurt, out] = [lost.filter((s) => g.lives[s]).map(name), lost.filter((s) => !g.lives[s]).map(name)];
    const result = [hurt.length && does(hurt, 'loses a life', 'lose a life'), out.length && does(out, 'is out', 'are out'), !lost.length && tied && 'All tied: nobody loses a life'];
    return (
      <div className="table fb scat" ref={root}>
        <PartyTop def={snap.def} hostMenu={hostMenu}>
          <p className="sc-key">Round {snap.rules!.round}</p>
        </PartyTop>
        <StatusLine>
          {status}
          <span className="sc-result">{result.filter(Boolean).join('. ')}</span>
        </StatusLine>
        {live && g.step === 'reveal' && <Countdown key={snap.rules!.round} deadline={turnAt} seconds={SCAT_REVEAL_SECONDS} label={(n) => `Round ${snap.rules!.round + 1} deals in ${n}s`} />}
        <Shown g={g} name={name} />
        {live && g.step === 'reveal' && gm && (
          <ActionDock>
            <button type="button" className="btn primary-btn" onClick={() => send({ type: 'nextRound' })}>
              Next round
            </button>
          </ActionDock>
        )}
      </div>
    );
  }

  return (
    <div className="table fb scat" ref={root}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <div className="sc-key">
          <p>
            Round {snap.rules!.round} · <strong>Aim for 31 in one suit</strong>
          </p>
          <PointsKey label="Ace 11. King, queen and jack 10 each. Three of a kind 30½" items={[[['A'], '11'], [['K', 'Q', 'J'], '10'], [['7', '7', '7'], '30½']]} />
        </div>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <ul className="sc-others" aria-label="Other players" ref={row}>
        {others.map((s) => (
          <li key={s} data-seat={s} className={g.turn === s ? 'turn' : g.lives[s] ? '' : 'out'}>
            <Avatar name={name(s)} seat={s} />
            <strong className="sc-name">{name(s)}</strong>
            <Lives g={g} seat={s} />
            <small>{!g.lives[s] ? 'Out' : g.knocker === s ? 'Knocked' : g.turn === s ? (g.knocker ? 'Last turn' : 'Playing') : g.left.includes(s) ? 'To play' : g.knocker ? 'Done' : 'Waiting'}</small>
          </li>
        ))}
      </ul>

      <div className="sc-middle">
        <div className="sc-pile">
          {g.stock > 0 ? <ScatCard id={null} label="Stock" onTap={choosing && (() => send({ type: 'scat', act: 'draw' }))} /> : <span className="sc-gap" />}
          <span>Stock · {g.stock}</span>
        </div>
        <div className="sc-pile">
          {g.discard ? <ScatCard key={g.discard} id={g.discard} label="Discard pile" onTap={choosing && (() => send({ type: 'scat', act: 'take' }))} /> : <span className="sc-gap" />}
          <span>Discard</span>
        </div>
      </div>

      <div className="sc-mine">
        <StatusLine>{status}</StatusLine>
        {hand.length > 0 ? (
          <>
            <ul key={snap.rules!.round} className="sc-hand" aria-label="Your cards">
              {hand.map((c) => (
                <li key={c} className={best.counts.includes(c) ? 'counts' : ''}>
                  <ScatCard id={c} label="Your card" onTap={myTurn && !!g.taken && (() => send({ type: 'scat', act: 'discard', card: c }))} />
                  <span>{!best.counts.includes(c) ? '+0' : best.suit ? `+${scatPoints(c)}` : '✓'}</span>
                </li>
              ))}
            </ul>
            <p className="sc-line sc-score">
              <span>
                {g.taken && myTurn ? 'Best three' : 'Your score'}: <strong>{points(best.score)}</strong> {best.suit ? `in ${SUIT_NAME[best.suit]}` : 'for three of a kind'}
              </span>
              <Lives g={g} seat={viewer} />
            </p>
            {/* Not yet sits where Knock was, so a double tap never knocks. */}
            <div className="sc-knock">
              {choosing && !g.knocker && (
                <>
                  <button type="button" className="btn" onClick={() => setAsking(knocking ? null : g.turns)}>
                    {knocking ? 'Not yet' : 'Knock'}
                  </button>
                  {knocking ? (
                    <button type="button" className="btn primary-btn" onClick={() => send({ type: 'scat', act: 'knock' })}>
                      Yes, knock
                    </button>
                  ) : (
                    <span>Ends the round. Everyone else gets one last turn</span>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <p className="sc-watch">{g.order.includes(viewer) ? 'You are out of lives. Stay and watch who wins' : 'You are watching this game'}</p>
        )}
      </div>

      {g.last && !g.last.out && g.last.seat !== viewer && (
        <div className="sc-ghost" aria-hidden="true">
          <CardFace card={g.last.took ? { id: g.last.took, faceUp: true } : { hidden: true }} />
        </div>
      )}
    </div>
  );
}

/** Game over: the last player in first, then the others by how long they lasted. */
export function ScatStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.scat;
  if (!g) return null;
  const lives = (s: SeatId) => g.lives[s] ?? 0;
  const rows = [...g.order]
    .sort((a, b) => lives(b) - lives(a) || (g.out[b] ?? 0) - (g.out[a] ?? 0))
    .map((s) => [s, seatName(snap, viewer, s), lives(s) ? `${lives(s)} ${lives(s) === 1 ? 'life' : 'lives'} left` : `Out in round ${g.out[s]}`] as const);
  return <Standings rows={rows} ranked />;
}
