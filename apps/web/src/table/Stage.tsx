'use client';
/**
 * The "stage" look shared by the hidden-role games (Imposter, The Lobbyist, Mafia): a covered secret card, a full-screen beat between
 * steps and a grid of players to vote for. Art is our own.
 */
import { Avatar } from '../avatar/Avatar';
import type { SeatId } from '@cardtable/schema';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/** Who is under the hat: art in public/imposter, drawn for this app. */
export const Figure = ({ who, size = 200 }: { who: 'imposter' | 'white' | 'civilian'; size?: number }) => <img className="st-figure" src={`/imposter/${who}.svg`} width={size} height={Math.round((size * 340) / 300)} alt="" />;
export const Trio = () => <img className="st-trio" src="/imposter/crew.svg" width={600} height={441} alt="" />;

/** How far the cover can go up, as a part of the screen's height, and how much of that counts as having looked. */
const LIFT = 0.42;
const LOOKED = 0.6;

/**
 * A secret under a card that covers the screen's upper part. The card goes up with the finger (or while Enter or Space is held) and
 * falls back the moment it is let go. `action` appears once its owner has looked (at once with `before`: they have already). Give it a `key` so it starts again for the next person.
 */
export function SecretCover({ name, ask, again, children, action, before = false }: { before?: boolean; name: string; ask: string; again: string; children: ReactNode; action: ReactNode }) {
  const from = useRef<number | null>(null);
  const [up, setUp] = useState(0);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(before);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const max = () => innerHeight * LIFT;
  const lift = (px: number) => {
    const y = Math.max(0, Math.min(max(), px));
    setUp(y);
    if (y >= max() * LOOKED) setSeen(true);
  };
  const drop = () => {
    clearTimeout(timer.current);
    from.current = null;
    setHeld(false);
    setUp(0);
  };
  const isKey = (key: string) => key === 'Enter' || key === ' ';
  return (
    <div className="st-lift">
      <div className="st-secret" role="status">
        {up > 0 && children}
      </div>
      <button
        type="button"
        className={`st-cover${held ? ' held' : ''}`}
        style={{ transform: `translateY(${-up}px)` }}
        aria-label={`${name}. ${ask}`}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          from.current = e.clientY;
          setHeld(true);
        }}
        onPointerMove={(e) => from.current !== null && lift(from.current - e.clientY)}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (!isKey(e.key)) return;
          e.preventDefault();
          if (!e.repeat) lift(max());
        }}
        onKeyUp={(e) => {
          if (!isKey(e.key)) return;
          e.preventDefault();
          drop();
        }}
        onBlur={drop}
        onClick={(e) => {
          // A screen reader's or switch's press: it can't hold, so the card stays up long enough to read.
          if (e.detail) return;
          lift(max());
          clearTimeout(timer.current);
          timer.current = setTimeout(drop, 5000);
        }}
      >
        <strong className="st-name">{name}</strong>
        <Trio />
        <span className="st-swipe" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M6 14l6-6 6 6M6 20l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Swipe up
        </span>
      </button>
      <div className="st-foot">
        <p>{seen ? again : ask}</p>
        {seen && action}
      </div>
    </div>
  );
}

/** A beat between steps: fills the screen, then fades by itself (CSS). It never blocks a tap. Change `key` to replay. */
export const Flash = ({ icon, title, sub, count }: { icon?: string; title: string; sub?: string; /** Count 3, 2, 1 under it. */ count?: boolean }) => (
  <div className={`st-flash${count ? ' counting' : ''}`} aria-hidden="true">
    {icon && <span className="st-emoji">{icon}</span>}
    <strong>{title}</strong>
    {sub && <span>{sub}</span>}
    {count && (
      <span className="st-count">
        <b>3</b>
        <b>2</b>
        <b>1</b>
      </span>
    )}
  </div>
);

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The discussion clock. `until` is the server's end time; on one phone there is none, so it counts from when it appeared. */
export function Ring({ until, seconds }: { until: number | null; seconds: number }) {
  const [end] = useState(() => Date.now() + seconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.min(seconds, Math.ceil(((until ?? end) - now) / 1000)));
  return (
    <div className="st-ring" style={{ ['--left' as string]: `${(left / seconds) * 360}deg` }}>
      <span role="timer">{clock(left)}</span>
    </div>
  );
}

export function VoteGrid({ players, verb, mine, name, onPick, note }: { players: SeatId[]; verb: string; mine?: SeatId | null; name: (s: SeatId) => string; onPick: (s: SeatId) => void; note?: (s: SeatId) => string | null }) {
  return (
    <ul className="st-grid" aria-label={verb}>
      {players.map((s) => {
        const n = note?.(s);
        return (
          <li key={s}>
            <button type="button" className={`st-pick${mine === s ? ' picked' : ''}`} aria-pressed={mine === s} aria-label={`${verb} ${name(s)}`} onClick={() => onPick(s)}>
              <Avatar name={name(s)} seat={s} />
              <span className="st-pick-name">{name(s)}</span>
              {n && <small>{n}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
