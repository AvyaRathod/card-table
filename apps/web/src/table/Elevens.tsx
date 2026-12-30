'use client';
import { Avatar } from '../avatar/Avatar';
import type { CardId, RulesView, SeatId } from '@cardtable/schema';
import { parseCardId } from '@cardtable/schema';
import { elevensLocked, elevensTakes } from '@cardtable/rules';
import { type CSSProperties, type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { TEST_MODE } from '../testMode';
import { CardFace } from './Card';
import { cardText, seatName } from './model';
import { PointsKey } from './PointsKey';
import { PartyTop, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';
import type { Spot } from './useFlights';

type View = NonNullable<RulesView['elevens']>;
const HIDDEN = { hidden: true } as const;
const NONE: readonly CardId[] = [];
const rankOf = (id: CardId) => parseCardId(id).rank;
const face = (id: CardId) => <CardFace card={{ id, faceUp: true }} />;
/** "9♠", "4♣ and 5♥", "A♣, 2♦ and 8♥". */
const cardList = (ids: readonly CardId[]) => (ids.length < 2 ? ids.map(cardText).join() : `${ids.slice(0, -1).map(cardText).join(', ')} and ${cardText(ids.at(-1)!)}`);
/** With more ways than this, there are no buttons yet: tapping centre cards narrows them down. */
const MAX_BUTTONS = 4;
const plural = (n: number) => `${n} card${n === 1 ? '' : 's'}`;

/** A card in the air: through `stops` (`at` = when, 0 to 1). */
type Flight = { id: CardId; stops: { at: number; spot: Spot }[]; delay: number; ms: number };
/** A capture: the card meets what it takes, then all of them go to the pile. */
const TAKE_MS = 1300;
const MOVE_MS = 450;

/** What moved in the last play: a card laid down or taken with others, then new cards from the deck. Nothing moves for people who asked for less motion. */
function useCardFlights(root: RefObject<HTMLElement | null>, g: View | undefined, hand: readonly CardId[], me: SeatId) {
  const was = useRef<{ me: SeatId; last: CardId | undefined; spots: Map<string, Spot> } | null>(null);
  const keys = useRef(0);
  const [flights, setFlights] = useState<(Flight & { key: number })[]>([]);
  const land = useCallback((key: number) => setFlights((f) => f.filter((x) => x.key !== key)), []);

  // Every render: the places cards had just before a play are where they fly from.
  useLayoutEffect(() => {
    const el = root.current;
    if (!g || !el) return;
    const o = el.getBoundingClientRect();
    const spots = new Map([...el.querySelectorAll<HTMLElement>('[data-spot]')].map((e): [string, Spot] => {
      const r = e.getBoundingClientRect();
      return [e.dataset.spot!, { x: r.left - o.left, y: r.top - o.top, w: r.width }];
    }));
    const old = was.current;
    was.current = { me, last: g.last?.card, spots };
    // The first look, or another player's view (pass and play): nothing moved.
    if (!old || old.me !== me || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const next: Flight[] = [];
    let after = 0;
    if (g.last && g.last.card !== old.last) {
      const { seat, card, took } = g.last;
      const from = old.spots.get(card) ?? spots.get(`pile:${seat}`);
      const pile = spots.get(`pile:${seat}`);
      const to = spots.get(card);
      const first = old.spots.get(took[0] ?? '');
      if (from && to) next.push({ id: card, stops: [{ at: 0, spot: from }, { at: 1, spot: to }], delay: 0, ms: MOVE_MS });
      else if (from && pile && first) {
        const meet = { x: first.x + first.w * 0.25, y: first.y + first.w * 0.5, w: first.w };
        for (const id of took) {
          const at = old.spots.get(id);
          if (at) next.push({ id, stops: [{ at: 0, spot: at }, { at: 0.65, spot: at }, { at: 1, spot: pile }], delay: 0, ms: TAKE_MS });
        }
        next.push({ id: card, stops: [{ at: 0, spot: from }, { at: 0.35, spot: meet }, { at: 0.65, spot: meet }, { at: 1, spot: pile }], delay: 0, ms: TAKE_MS });
      }
      after = took.length ? TAKE_MS : MOVE_MS;
    }
    const deck = spots.get('deck')!;
    const dealt = [...g.centre, ...hand].filter((c) => c && c !== g.last?.card && !old.spots.has(c)) as CardId[];
    dealt.forEach((id, i) => next.push({ id, stops: [{ at: 0, spot: deck }, { at: 1, spot: spots.get(id)! }], delay: after + i * 80, ms: MOVE_MS }));
    if (!next.length) return;
    // A card in the air is not in its place yet.
    for (const f of next) el.querySelector(`[data-spot="${CSS.escape(f.id)}"]`)?.animate([{ opacity: 0 }, { opacity: 0 }], f.delay + f.ms);
    setFlights((all) => [...all, ...next.map((f) => ({ ...f, key: ++keys.current }))]);
  });
  return { flights, land };
}

function Fly({ f, onLand }: { f: Flight & { key: number }; onLand: (key: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frames = f.stops.map(({ at, spot }) => ({ offset: at, transform: `translate(${spot.x}px, ${spot.y}px) scale(${spot.w / 96})`, easing: 'cubic-bezier(.3,.1,.2,1)' }));
    const a = ref.current!.animate(frames, { duration: f.ms, delay: f.delay, fill: 'both' });
    a.onfinish = () => onLand(f.key);
    return () => a.cancel();
  }, [f, onLand]);
  return (
    <div ref={ref} className="el-fly">
      {face(f.id)}
    </div>
  );
}

/** Elevens (elevens pattern): tap a card and the centre shows what it takes; the button says what will happen. */
export function Elevens({ snap, viewer, sendRules, hostMenu, turnAt = null, local }: ScreenProps) {
  /** The card tapped, and the turn it was tapped in (a turn can run out). */
  const [sel, setSel] = useState<{ card: CardId; turn: number } | null>(null);
  /** Centre cards picked to narrow down several ways. */
  const [picked, setPicked] = useState<CardId[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const g = snap.rules?.elevens;
  const hand = snap.rules?.hands?.[viewer] ?? NONE;
  const { flights, land } = useCardFlights(root, g, hand, viewer);
  if (!g) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const myTurn = snap.phase === 'playing' && g.step === 'play' && g.turn === viewer;
  const card = myTurn && sel?.turn === g.turns ? sel.card : null;
  const locked = (c: CardId) => elevensLocked(g.centre, hand, c);
  const stopped = !!card && locked(card);
  const all = card ? elevensTakes(g.centre, card) : [];
  const ways = all.filter((w) => picked.every((c) => w.includes(c)));
  const taken = ways.flat();
  const up = g.centre.filter((c) => c !== null);
  const choose = (c: CardId | null) => {
    setSel(c ? { card: c, turn: g.turns } : null);
    setPicked([]);
  };
  const play = (take: CardId[]) => {
    choose(null);
    sendRules?.({ type: 'elevens', card: card!, take });
  };

  const royal = card && { Q: 'queen', K: 'king' }[rankOf(card) as string];
  const status =
    g.step === 'over' ? (up.length ? 'Game over. Cards left in the centre belong to nobody.' : 'Game over')
    : g.step === 'deal' ? 'Dealing…'
    : !myTurn ? (local && !TEST_MODE ? `Pass the phone to ${name(g.turn!)}, who taps their name at the top.` : `Waiting for ${name(g.turn!)} to play a card…`)
    : !card ? 'Your turn: tap a card in your hand.'
    : stopped ? `No ${royal} in the centre for this ${royal} to take. Tap another card.`
    : ways.length > MAX_BUTTONS ? `${cardText(card)} can take many ways. Tap the centre cards you want.`
    : ways.length > 1 ? `${cardText(card)} can take more than one way. Pick one.`
    : rankOf(card) === 'J' ? (up.length ? 'A jack takes the whole centre.' : 'The centre is empty, so your jack stays there.')
    : royal ? (ways.length ? `A ${royal} takes a ${royal}.` : `No ${royal} to take, and you have nothing else to play. It stays in the centre.`)
    : ways.length ? `${cardList([card, ...ways[0]!])} make 11.`
    : `Nothing makes 11 with ${cardText(card)}. It stays in the centre.`;

  const { last } = g;
  const lastMove =
    !last ? 'Make 11 with these cards'
    : !last.took.length ? `${name(last.seat)} laid down ${cardText(last.card)}`
    : rankOf(last.card) === 'J' ? `${name(last.seat)} swept ${plural(last.took.length)} with ${cardText(last.card)}`
    : `${name(last.seat)} took ${cardList(last.took)} with ${cardText(last.card)}`;
  const cols = g.centre.length <= 8 ? 4 : g.centre.length <= 18 ? 6 : 7;

  return (
    <div className="table fb elevens" ref={root}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <div className="el-key">
          <PointsKey label="Make 11, an ace is 1. Queen takes queen, king takes king, a jack takes all. Most cards wins" items={[[['7', '4'], '= 11'], [['A'], '1'], [['Q', 'Q'], 'pair'], [['K', 'K'], 'pair'], [['J'], 'takes all']]} />
        </div>
      </PartyTop>
      {snap.phase === 'playing' && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <ul className="el-seats" aria-label="Cards collected">
        {g.order.map((s) => (
          <li key={s} className={`el-seat${g.turn === s ? ' turn' : ''}`}>
            <Avatar name={name(s)} seat={s} small />
            <span className="el-name">{name(s)}</span>
            <span className="el-pile" role="img" aria-label={`${plural(g.won[s]!)} collected`}>
              <span className={`el-back${g.won[s] ? '' : ' none'}`} data-spot={`pile:${s}`}>
                {g.won[s]! > 0 && <CardFace card={HIDDEN} />}
              </span>
              {g.won[s]}
            </span>
          </li>
        ))}
      </ul>

      <section className="el-table" aria-label="Centre">
        <div className="el-head">
          <p aria-live="polite">{lastMove}</p>
          <span className="el-deck">
            <span className={`el-back${g.stock ? '' : ' none'}`} data-spot="deck" aria-hidden="true">
              {g.stock > 0 && <CardFace card={HIDDEN} />}
            </span>
            Deck {g.stock}
          </span>
        </div>
        <ul className="el-centre" aria-label="Face-up cards" style={{ '--cols': cols } as CSSProperties}>
          {g.centre.map((c, i) =>
            c ? (
              <li key={c} data-spot={c} className={taken.includes(c) ? 'hit' : card ? 'off' : ''}>
                {all.length > 1 && taken.includes(c) ? (
                  <button type="button" className={`el-card${picked.includes(c) ? ' chosen' : ''}`} aria-pressed={picked.includes(c)} onClick={() => setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c])}>
                    {face(c)}
                  </button>
                ) : (
                  face(c)
                )}
              </li>
            ) : (
              <li key={i} className="gap" aria-hidden="true" />
            ),
          )}
        </ul>
      </section>

      <div className="el-bottom">
        <StatusLine>{status}</StatusLine>
        {g.step !== 'over' && (
          <>
            <div className="el-ways">
              {card && !stopped && !ways.length && (
                <button type="button" className="btn primary-btn" onClick={() => play([])}>
                  Lay it down
                </button>
              )}
              {ways.length <= MAX_BUTTONS && ways.map((w) => (
                <button key={w.join()} type="button" className="btn primary-btn" onClick={() => play(w)}>
                  {rankOf(card!) === 'J' && w.length > 1 ? `Sweep all ${w.length}` : `Take ${cardList(w)}`}
                </button>
              ))}
            </div>
            <ul className="el-hand" aria-label="Your hand">
              {hand.map((c) => (
                <li key={c} data-spot={c}>
                  <button type="button" className={`el-card${card === c ? ' picked' : ''}${myTurn && locked(c) ? ' locked' : myTurn && !card ? ' can' : ''}`} disabled={!myTurn} aria-pressed={card === c} onClick={() => choose(card === c ? null : c)}>
                    {face(c)}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="el-air" aria-hidden="true">
        {flights.map((f) => (
          <Fly key={f.key} f={f} onLand={land} />
        ))}
      </div>
    </div>
  );
}

/** Game over: cards collected, most first. */
export function ElevensStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.elevens;
  if (g?.step !== 'over') return null;
  const rows = [...g.order].sort((a, b) => g.won[b]! - g.won[a]!).map((s) => [s, `${seatName(snap, viewer, s)}:`, plural(g.won[s]!)] as const);
  return (
    <>
      <p>Most cards wins.</p>
      <Standings rows={rows} ranked />
    </>
  );
}
