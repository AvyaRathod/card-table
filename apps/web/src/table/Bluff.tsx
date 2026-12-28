import type { CardId, Rank, SeatId } from '@cardtable/schema';
import { CHALLENGE_SECONDS } from '@cardtable/rules';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CardFace } from './Card';
import { type Play, RANKS, many, mostCommonRank, rankOf, say } from './bluffPlays';
import { type Challenge, secondsLeft } from './hints';

/** Ticks while mounted, for countdowns. */
export function useNow(ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** The time left on an open claim, as a draining bar with its seconds. */
function Clock({ deadline }: { deadline: number | null }) {
  const now = useNow();
  const [opened] = useState(() => Date.now());
  const left = secondsLeft(deadline ?? opened + CHALLENGE_SECONDS * 1000, now);
  return (
    <span className={`bf-clock${left <= 5 ? ' low' : ''}`}>
      <span className="cd-bar" aria-hidden="true">
        <span style={{ width: `${(left / CHALLENGE_SECONDS) * 100}%` }} />
      </span>
      <span className="cd-left" aria-label={`${left} seconds left`}>
        {left}s
      </span>
    </span>
  );
}

/** The turn timer, when the room has one: m:ss. */
function TurnClock({ deadline }: { deadline: number }) {
  const left = Math.max(0, Math.ceil((deadline - useNow()) / 1000));
  return (
    <span className="bf-turn-clock" aria-label={`${left} seconds left`}>
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  );
}

export type DockMode = 'judge' | 'wait' | 'lead' | 'follow' | 'idle';
/** Buttons change places when the moment changes. A tap meant for the old ones is dropped for this long. */
const SETTLE_MS = 350;

/** Everything you act with, right above your hand: what is happening, how long is left, and two big buttons. It never covers the cards. */
export function BluffDock(p: {
  mode: DockMode;
  /** Headline and second line of the bar. */
  title: ReactNode;
  sub?: ReactNode;
  /** The open claim's deadline (judge / wait), or the turn timer's (lead / follow). */
  deadline: number | null;
  /** The cards picked from your hand, in the order they were tapped. */
  picked: CardId[];
  max: number;
  /** The number the round is fixed to; null when you lead. */
  rank: Rank | null;
  /** The number chosen while leading, if any. */
  chosen: Rank | null;
  onChoose: (r: Rank) => void;
  /** Cards were dropped on the pile before a number was chosen. */
  asking: boolean;
  onPlay: (rank: Rank) => void;
  onPass?: () => void;
  onChallenge: () => void;
  onLetGo: () => void;
}) {
  const since = useRef({ mode: p.mode, at: 0 });
  if (since.current.mode !== p.mode) since.current = { mode: p.mode, at: Date.now() };
  const tap = (f: () => void) => () => {
    if (Date.now() - since.current.at >= SETTLE_MS) f();
  };
  const n = p.picked.length;
  const rank = p.rank ?? p.chosen ?? mostCommonRank(p.picked);
  const lies = rank ? p.picked.filter((id) => rankOf(id) !== rank).length : 0;
  const mine = p.mode === 'lead' || p.mode === 'follow';
  const secret = mine && n > 0 && n <= p.max && lies > 0;
  const row = useRef<HTMLDivElement>(null);
  // The number that fits your cards may be off the end of the row: bring it into view.
  useEffect(() => {
    const el = p.mode === 'lead' && rank ? row.current?.querySelector<HTMLElement>(`[data-rank="${rank}"]`) : null;
    if (el && row.current) row.current.scrollTo?.({ left: el.offsetLeft - row.current.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' });
  }, [p.mode, rank]);

  return (
    <div className={`thumb bf-dock bf-${p.mode}`}>
      {/* The judge bar is a question to answer; the rest only tells. */}
      <div className="bf-bar" role={p.mode === 'judge' ? 'group' : 'status'} aria-label={p.mode === 'judge' ? 'Call bluff?' : p.mode === 'wait' ? 'Bluff call' : 'Turn'}>
        <span className="bf-bar-text">
          <strong>{p.asking && p.mode === 'lead' ? 'What do you say they are?' : p.title}</strong>
          {(secret || p.sub) && (
            <small className={secret ? 'bf-secret' : undefined}>
              {secret ? `${lies === n ? (n === 1 ? 'This is a bluff' : 'All of these are a bluff') : `${lies} of these ${lies === 1 ? 'is' : 'are'} a bluff`} · only you see this` : p.sub}
            </small>
          )}
        </span>
        {(p.mode === 'judge' || p.mode === 'wait') && <Clock key={p.deadline} deadline={p.deadline} />}
        {mine && p.deadline !== null && <TurnClock deadline={p.deadline} />}
      </div>
      {p.mode === 'lead' && (
        <div className={`bf-ranks${p.asking ? ' ask' : ''}`} ref={row} role="group" aria-label="Claim a rank">
          {RANKS.map((r) => (
            <button key={r} type="button" data-rank={r} className="bf-rank" aria-pressed={rank === r} aria-label={`Claim ${say(Math.max(1, n), r)}`} onClick={() => p.onChoose(r)}>
              {r}
            </button>
          ))}
        </div>
      )}
      {p.mode === 'judge' && (
        <div className="bf-buttons">
          <button type="button" className="btn bf-quiet" onClick={tap(p.onLetGo)}>
            Let it go
          </button>
          <button type="button" className="btn bf-call" onClick={tap(p.onChallenge)}>
            Call bluff!
          </button>
        </div>
      )}
      {mine && (
        <div className="bf-buttons">
          {p.onPass && (
            <button type="button" className="btn bf-quiet pass-btn" onClick={tap(p.onPass)}>
              Pass
            </button>
          )}
          <button type="button" className="btn bf-play" disabled={!n || n > p.max || !rank} onClick={tap(() => rank && p.onPlay(rank))}>
            {!n ? `Pick 1–${p.max} cards` : n > p.max ? `${p.max} cards at most` : `Play ${n} as ${many(rank!, n)}`}
          </button>
        </div>
      )}
    </div>
  );
}

/** Under the pile: who put down how many this round, and whether that can even be true. */
export function BluffStory({ plays, claimed, rank, exist, name }: { plays: Play[]; claimed: number; rank: Rank | null; exist: number; name: (s: SeatId) => string }) {
  if (!rank) return <p className="bf-story bf-open">New round</p>;
  const shown = plays.slice(-4);
  return (
    <div className="bf-story" aria-label="This round">
      {shown.length > 0 && (
        <p className="bf-log">
          {plays.length > shown.length && <span aria-hidden="true">… </span>}
          {shown.map((x) => (
            <span key={x.seq}>
              {name(x.seat)} <b>{x.count}</b>
            </span>
          ))}
        </p>
      )}
      <p className={`bf-tally${claimed > exist ? ' over' : ''}`}>{claimed > exist ? `${claimed} claimed · only ${exist} exist` : `${claimed} of ${exist} ${many(rank)} claimed`}</p>
    </div>
  );
}

/** How long the cards take to turn over before the pile moves (the CSS delays in bluff.css follow the same beat). */
export const SWEEP_MS = 1500;

/** A bluff call, played out on the felt: the cards turn over one by one, the verdict is stamped on, the pile goes to its new owner. */
export function BluffReveal({ c, name, viewer, next, dir, onClose }: { c: Challenge; name: (s: SeatId) => string; viewer: SeatId; next: string; dir: { x: number; y: number } | null; onClose: () => void }) {
  const verb = (s: SeatId, you: string, they: string) => (s === viewer ? you : they);
  return (
    <>
      <div className={`bf-reveal ${c.lied ? 'lied' : 'truth'}`} role="alertdialog" aria-label="Bluff call result" onClick={onClose}>
        <p className="bf-said">
          {name(c.claimer)}: “{say(c.cards.length, c.rank)}” · {name(c.caller)} called
        </p>
        {c.cards.length > 0 && (
          <div className="bf-turned" aria-label="The cards played">
            {c.cards.map((id, i) => {
              const ok = !c.rank || rankOf(id) === c.rank;
              return (
                <span key={id} className={`bf-flip ${ok ? 'ok' : 'no'}`} style={{ ['--i' as string]: i }}>
                  <span className="card static">
                    <CardFace card={{ id, faceUp: true }} />
                  </span>
                  <i aria-hidden="true">{ok ? '✓' : '✕'}</i>
                </span>
              );
            })}
          </div>
        )}
        <p className="bf-stamp">{c.lied ? 'Bluff!' : 'Truth!'}</p>
        <p className="bf-took">
          <strong>
            {name(c.taker)} {verb(c.taker, 'pick', 'picks')} up {c.takerCount} {c.takerCount === 1 ? 'card' : 'cards'}
          </strong>
          <span>{next}</span>
        </p>
      </div>
      {dir && (
        <div className="bf-sweep" aria-hidden="true" style={{ ['--vx' as string]: dir.x, ['--vy' as string]: dir.y }}>
          {Array.from({ length: Math.min(6, c.takerCount) }, (_, i) => (
            <span key={i} className="mini-back" style={{ ['--i' as string]: i }} />
          ))}
        </div>
      )}
    </>
  );
}
