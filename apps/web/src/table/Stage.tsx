'use client';
/**
 * The "stage" look shared by the hidden-role games (Imposter, The Lobbyist, Mafia): a covered secret card, a full-screen beat between
 * steps and a grid of players to vote for. Art is our own.
 */
import type { SeatId } from '@cardtable/schema';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { hueOf, initials } from './model';

/** A figure in a hat and dark glasses, in one of three coats. */
export function Figure({ coat = '#232a36', hat = '#11151d', size = 96 }: { coat?: string; hat?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      <path d="M14 96c2-22 16-32 34-32s32 10 34 32z" fill={coat} />
      <path d="M40 66l8 14 8-14z" fill="#fff" opacity=".85" />
      <circle cx="48" cy="44" r="20" fill="#f0b98d" />
      <path d="M29 33c0-16 8-24 19-24s19 8 19 24z" fill={hat} />
      <rect x="16" y="30" width="64" height="8" rx="4" fill={hat} />
      <g fill="#17131f">
        <rect x="31" y="40" width="14" height="10" rx="4" />
        <rect x="51" y="40" width="14" height="10" rx="4" />
        <rect x="44" y="42" width="8" height="3" />
      </g>
      <path d="M41 56q7 4 14 0" fill="none" stroke="#7a3f2a" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export const Trio = () => (
  <div className="st-trio">
    <Figure coat="#e9e4f5" hat="#f6f2ff" size={88} />
    <Figure size={124} />
    <Figure coat="#b8323a" hat="#5c1a20" size={88} />
  </div>
);

/** A secret kept under a cover until its owner taps or swipes it up. Give it a `key` so it covers again for the next person. */
export function SecretCover({ name, ask, children }: { name: string; ask: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const from = useRef(0);
  if (open) return <div className="st-secret">{children}</div>;
  return (
    <>
      <button
        type="button"
        className="st-cover"
        onClick={() => setOpen(true)}
        onTouchStart={(e) => (from.current = e.touches[0]!.clientY)}
        onTouchEnd={(e) => from.current - e.changedTouches[0]!.clientY > 40 && setOpen(true)}
      >
        <strong className="st-name">{name}</strong>
        <Trio />
        <span className="st-swipe" aria-hidden="true">↑</span>
        <span className="st-ask">{ask}</span>
      </button>
    </>
  );
}

/** A beat between steps: fills the screen, then fades by itself (CSS). It never blocks a tap. Change `key` to replay. */
export const Flash = ({ icon, title, sub }: { icon?: string; title: string; sub?: string }) => (
  <div className="st-flash" aria-hidden="true">
    {icon && <span className="st-emoji">{icon}</span>}
    <strong>{title}</strong>
    {sub && <span>{sub}</span>}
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
              <span className="avatar" aria-hidden="true" style={{ ['--hue' as string]: hueOf(name(s)) }}>
                {initials(name(s))}
              </span>
              <span className="st-pick-name">{name(s)}</span>
              {n && <small>{n}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
