'use client';
import { SAME_LOCK_MS, SAME_SECONDS, sameMatch, sameSymbols } from '@cardtable/rules';
import type { RulesView, SeatId } from '@cardtable/schema';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { PartyTop, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';
import { SAME_ART, SameSymbol, sameSpots } from './SameArt';

type Same = NonNullable<RulesView['same']>;
type News = NonNullable<Same['last']> & { n: number };
/** How long the last take stays in the status line. */
const NEWS_MS = 2500;
/** After the centre card changes, taps are ignored this long: a finger already on its way meant the old card. */
const FRESH_MS = 500;
/** The taken card stays this long with its match ringed, then flies. */
const HOLD_MS = 300;
const FLY_MS = 400;

const nameOf = (symbol: number) => SAME_ART[symbol]![0];

/** A round card. With `onTap` its pictures are buttons; `ring` marks one of them (the match just found, or a wrong tap). */
function Disc({ card, onTap, ring, wrong, off }: { card: number; onTap?: (symbol: number) => void; ring?: number | null; wrong?: boolean; off?: boolean }) {
  const spots = sameSpots(card);
  return (
    <div className={`ss-disc${off ? ' off' : ''}`}>
      {sameSymbols(card).map((s, i) => {
        const { x, y, w, turn } = spots[i]!;
        const at = { left: `${x - w / 2}%`, top: `${y - w / 2}%`, width: `${w}%`, rotate: `${turn}deg` };
        const cls = `ss-pic${ring === s ? (wrong ? ' wrong' : ' match') : ''}`;
        return onTap ? (
          <button key={s} type="button" className={cls} style={at} aria-label={nameOf(s)} aria-disabled={off} onClick={() => onTap(s)}>
            <SameSymbol n={s} />
          </button>
        ) : (
          <span key={s} className={cls} style={at} role="img" aria-label={nameOf(s)}>
            <SameSymbol n={s} />
          </span>
        );
      })}
    </div>
  );
}

/** Same Same (same pattern): the centre card and yours, as big as the screen allows. Everyone taps at once. */
export function SameSame(props: ScreenProps) {
  const g = props.snap.rules?.same;
  return g?.n ? <Race {...props} g={g} /> : null;
}

function Race({ snap, viewer, sendRules, hostMenu, turnAt = null, g }: ScreenProps & { g: Same }) {
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const mine = g.tops[viewer];
  const misses = g.misses[viewer] ?? 0;
  const over = g.step === 'over';
  const live = snap.phase === 'playing' && !over;

  // What changed since the last look: a card went (news), or a tap of yours was wrong (locked).
  const [seen, setSeen] = useState({ n: g.n, misses });
  const [news, setNews] = useState<News | null>(over && g.last ? { ...g.last, n: g.n } : null);
  const [locked, setLocked] = useState(false);
  const [tapped, setTapped] = useState<{ card: number; symbol: number } | null>(null);
  if (seen.n !== g.n || seen.misses !== misses) {
    setSeen({ n: g.n, misses });
    if (seen.n !== g.n && g.last) setNews({ ...g.last, n: g.n });
    if (misses > seen.misses) setLocked(true);
  }
  useEffect(() => {
    if (!news || over) return;
    const t = setTimeout(() => setNews(null), NEWS_MS);
    return () => clearTimeout(t);
  }, [news, over]);
  useEffect(() => {
    if (!locked) return;
    const t = setTimeout(() => setLocked(false), SAME_LOCK_MS);
    return () => clearTimeout(t);
  }, [locked]);

  const root = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const fresh = useRef(0);
  useEffect(() => void (fresh.current = Date.now()), [g.n]);
  // The card that went flies from the centre to whoever took it.
  useLayoutEffect(() => {
    const [el, card] = [root.current, ghost.current];
    if (!news || !el || !card?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const own = news.seat === viewer ? el.querySelector('.ss-mine .ss-disc') : null;
    const to = (own ?? (news.seat === null ? null : el.querySelector(`[data-seat="${CSS.escape(news.seat)}"]`)))?.getBoundingClientRect();
    const from = card.getBoundingClientRect();
    const end = to
      ? `translate(${to.x + to.width / 2 - from.x - from.width / 2}px, ${to.y + to.height / 2 - from.y - from.height / 2}px) scale(${own ? to.width / from.width : 0.12})`
      : 'scale(0.6)';
    const timing = { duration: HOLD_MS + FLY_MS, easing: 'ease-in-out' };
    const hold = HOLD_MS / timing.duration;
    card.animate([{ opacity: 1 }, { opacity: 1, transform: 'none', offset: hold }, { opacity: own ? 1 : 0.2, transform: end }], timing);
    own?.animate([{ opacity: 0 }, { opacity: 0 }], timing);
  }, [news, viewer]);

  const tap = (symbol: number) => {
    if (!live || locked || g.centre === null || Date.now() - fresh.current < FRESH_MS) return;
    setTapped({ card: g.centre, symbol });
    sendRules?.({ type: 'same', card: g.centre, symbol });
  };
  // A card nobody took: the picture this player was looking for.
  const found = news && (news.symbol ?? (mine === undefined ? null : sameMatch(news.card, mine)));
  const what = found === null ? '' : nameOf(found);
  const status =
    locked && live ? 'Not on both cards. Wait 2 seconds…'
    : news?.seat === viewer ? `You got it: ${what}!`
    : news?.seat ? `${name(news.seat)} ${tapped?.card === news.card ? 'was faster' : 'got it'}: ${what}`
    : news ? `Nobody found it in time.${what ? ` It was the ${what}.` : ''}`
    : over ? 'Game over'
    : mine === undefined ? 'Everyone is looking for the picture their card shares with the centre card.'
    : 'Find the one picture that is on both cards. Tap it!';
  const cardsLeft = g.left + (g.centre === null ? 0 : 1);

  return (
    <div className="table fb same" ref={root}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <div className="ss-left">
          <strong>{cardsLeft === 1 ? 'Last card' : `${cardsLeft || 'No'} cards left`}</strong>
          {live && <Countdown key={g.n} deadline={turnAt} seconds={SAME_SECONDS} label={(n) => `New card in ${n}s`} />}
        </div>
      </PartyTop>
      <ul className="ss-players" aria-label="Cards each player has" data-many={g.order.length > 4 || undefined} style={{ '--cols': Math.ceil(g.order.length / 2) } as CSSProperties}>
        {g.order.map((s) => (
          <li key={s} data-seat={s} className={`${s === viewer ? 'me' : ''}${news?.seat === s ? ' got' : ''}`}>
            <span>{name(s)}</span>
            <strong>{g.won[s]}</strong>
          </li>
        ))}
      </ul>
      <div className={`ss-status${locked && live ? ' wait' : ''}`}>
        {found !== null && !(locked && live) && <SameSymbol n={found} />}
        <StatusLine>{status}</StatusLine>
      </div>
      <div className="ss-play">
        <div className="ss-pair">
          <section className="ss-spot" aria-label="Centre card">
            <h2>{over ? 'Last card' : 'Centre card'}</h2>
            {g.centre === null ? g.last && <Disc card={g.last.card} ring={found} /> : <Disc key={g.n} card={g.centre} onTap={mine === undefined ? undefined : tap} off={locked} ring={locked ? tapped?.symbol : null} wrong />}
            {news && !over && (
              <div className="ss-ghost" ref={ghost} key={`gone-${news.n}`} aria-hidden="true">
                <Disc card={news.card} ring={found} />
              </div>
            )}
          </section>
          {mine !== undefined && (
            <section className="ss-spot ss-mine" aria-label="Your card">
              <h2>Your card</h2>
              <Disc card={mine} onTap={tap} off={locked} ring={locked ? tapped?.symbol : null} wrong />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Game over: cards held, most first. */
export function SameStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.same;
  if (g?.step !== 'over') return null;
  const rows = [...g.order].sort((a, b) => g.won[b]! - g.won[a]!).map((s) => [s, seatName(snap, viewer, s), `${g.won[s]} card${g.won[s] === 1 ? '' : 's'}`] as const);
  return <Standings rows={rows} ranked />;
}
