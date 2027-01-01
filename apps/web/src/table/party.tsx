'use client';
/**
 * Building blocks the party screens share (Fill the Blank, Truth or Dare, Never Have I Ever, Mafia, Housie, Most Likely To).
 * Each keeps the existing markup and classes (fb-*, thumb), so screens look the same; only what at least two screens use is here.
 */
import type { GameDef, SeatId } from '@cardtable/schema';
import { backdrop } from './backdrop';
import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import { barsOf, useChart, useResultPage } from './Result';
import { RulesSheet } from './Rules';

/** The top bar: leave and the game's name on the left; any extra, the rules button and the host menu on the right; the players (a PlayerStrip) on a line below. Owns the rules sheet. */
export function PartyTop({ def, hostMenu, extra, className = '', children }: { def: Pick<GameDef, 'id' | 'name' | 'notes'>; hostMenu?: ReactNode; extra?: ReactNode; className?: string; children: ReactNode }) {
  const [rules, setRules] = useState(false);
  return (
    <>
      <header className={`fb-top${className ? ` ${className}` : ''}`}>
        <LeaveButton />
        <span className="fb-game">{def.name}</span>
        {children}
        <div className="guide-buttons">
          {extra}
          <button type="button" className="btn icon-btn rules-btn" onClick={() => setRules(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
            ?
          </button>
          {hostMenu}
        </div>
      </header>
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
    </>
  );
}

/** Keeps a sideways-scrolling row on its highlighted item: when that becomes another one, the row (never the page) moves to it. */
export function useFollow<T extends HTMLElement>(lead: string) {
  const row = useRef<T>(null);
  const shown = useRef(-1);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const now = [...el.children].findIndex((c) => c.matches(lead));
    if (now === shown.current) return;
    const first = shown.current === -1;
    shown.current = now;
    const item = el.children[now] as HTMLElement | undefined;
    if (!item) return;
    const still = first || matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo?.({ left: item.offsetLeft - (el.clientWidth - item.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' });
  });
  return row;
}

/**
 * Everyone in the game, on one line of its own under the top bar. It never wraps: a long table scrolls sideways, and it moves
 * by itself to whoever is highlighted (the one whose turn it is) when that changes.
 */
export function PlayerStrip({ label, children }: { label: string; children: ReactNode }) {
  const strip = useFollow<HTMLUListElement>('.judge');
  return (
    <ul ref={strip} className="fb-scores" aria-label={label} tabIndex={0}>
      {children}
    </ul>
  );
}

/** One player in the strip: their picture, name below, an optional score, a role badge and a ✓ once they have acted this step. Without a `seat` (a prize) it is a plain pill. */
export function PlayerChip({ name, seat, me, lead, out, score, scoreTitle, badge, done }: {
  name: string;
  seat?: SeatId;
  me?: boolean;
  /** Highlighted (the judge, the asker). */
  lead?: boolean;
  /** Out of the game (greyed). */
  out?: boolean;
  score?: ReactNode;
  scoreTitle?: string;
  badge?: ReactNode;
  /** Acted this step: the ✓ and what it means to a screen reader. */
  done?: string | false;
}) {
  const cls = [seat && 'face', me && 'me', lead && 'judge', out && 'mafia-out'].filter(Boolean).join(' ');
  return (
    <li className={cls}>
      {seat && <Avatar name={name} seat={seat} />}
      <span className="fb-name">{name}</span>
      {score !== undefined && (
        <>
          {' '}
          <strong title={scoreTitle}>{score}</strong>
        </>
      )}
      {badge && <span className="badge">{badge}</span>}
      {done && (
        <span className="fb-done" aria-label={done}>
          ✓
        </span>
      )}
    </li>
  );
}

/** Who everyone is waiting on: their names, or a count once that would not fit on a line. */
export const waitingOn = (seats: readonly SeatId[], name: (s: SeatId) => string) => (seats.length <= 3 ? seats.map(name).join(', ') : `${seats.length} more`);

/** What is happening now, read out to screen readers as it changes. */
export const StatusLine = ({ className = '', children }: { className?: string; children: ReactNode }) => (
  <p className={`fb-status${className ? ` ${className}` : ''}`} aria-live="polite">
    {children}
  </p>
);

/** The card everyone is answering (a prompt, a statement). */
export const PromptCard = ({ label, className = 'fb-prompt', children }: { label: string; className?: string; children: ReactNode }) => (
  <section className={`fb-card ${className}`} aria-label={label}>
    {children}
  </section>
);

/** A tappable answer card: picked shows pressed. */
export const ChoiceCard = ({ picked, disabled, onPick, children }: { picked: boolean; disabled?: boolean; onPick: () => void; children: ReactNode }) => (
  <button type="button" className={`fb-card fb-answer${picked ? ' picked' : ''}`} disabled={disabled} aria-pressed={picked} onClick={onPick}>
    {children}
  </button>
);

/** The thumb dock: the screen's action buttons, within reach at the bottom. */
export const ActionDock = ({ children }: { children: ReactNode }) => <div className="thumb">{children}</div>;

/** Pick one player (a vote, a night target): your pick shows pressed; `note` adds a line under a player (e.g. who else picked them). */
export function PlayerVote({ players, verb, mine, name, onPick, note }: { players: SeatId[]; verb: string; mine: SeatId | null; name: (s: SeatId) => string; onPick: (s: SeatId) => void; note?: (s: SeatId) => string | null }) {
  return (
    <ul className="mafia-choices" aria-label={verb}>
      {players.map((s) => {
        const n = note?.(s);
        return (
          <li key={s}>
            <button type="button" className={`btn mafia-choice${mine === s ? ' picked' : ''}`} aria-pressed={mine === s} aria-label={[`${verb} ${name(s)}`, n].filter(Boolean).join(', ')} onClick={() => onPick(s)}>
              <Avatar name={name(s)} seat={s} small />
              <span>{name(s)}</span>
              {n && <small>{n}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** key = the seat (else any id), label, value, and for a team its name and who is on it. */
type StandingsRow = readonly [key: string, label: ReactNode, value: ReactNode, team?: { name: string; seats: readonly string[] }];
/**
 * A result list: label and value per row; `ranked` = numbered, best first as given. On the leaderboard page a ranked
 * list also draws the chart on top, and players get their picture.
 */
export function Standings({ rows, ranked }: { rows: readonly StandingsRow[]; ranked?: boolean }) {
  const names = useResultPage()?.names ?? {};
  useChart(
    ranked
      ? barsOf(
          rows.map(([key, label, value, team]) => ({
            who: (team?.seats ?? [key]).filter((s) => names[s]).map((s) => ({ seat: s, name: s === key && typeof label === 'string' ? label : names[s]! })),
            title: team?.name,
            value: typeof value === 'number' ? value : String(value),
          })),
        )
      : null,
  );
  let place = 1;
  const items = rows.map(([key, label, value], i) => {
    // Equal values share a place: 1, 1, 3.
    if (i > 0 && value !== rows[i - 1]![2]) place = i + 1;
    return (
      <li key={key} {...(ranked ? { value: place, className: place === 1 ? 'top' : undefined } : {})}>
        {names[key] && <Avatar name={names[key]} seat={key} small />}
        {label} <strong>{value}</strong>
      </li>
    );
  });
  return ranked ? <ol className="fb-standings">{items}</ol> : <ul className="fb-standings">{items}</ul>;
}

/** A two-sided question card's text ("first|second": Would You Rather, Hot Seat) as its two choices. */
export function twoChoices(text: string): [string, string] {
  const [a = '…', b = '…'] = text.split('|');
  return [a, b];
}

/** The last round's outcome, kept on screen until the next one. */
export const Recap = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="nhie-last" aria-label={label}>
    {children}
  </section>
);

/** In a game night, for everyone but the host: gives up the seat, after a check. */
export const LeaveNight = createContext<(() => void) | undefined>(undefined);

/** In a game night, the host too: out of the game and its room, which stays shut until the game ends. */
export const LeaveGame = createContext<(() => void) | undefined>(undefined);

/** Back to the home page from a game, after a "Leave the game?" check. */
export function LeaveButton() {
  const [ask, setAsk] = useState(false);
  const leaveGame = useContext(LeaveGame);
  return (
    <>
      <button type="button" className="btn icon-btn leave-btn" aria-label="Leave game" title="Leave game" onClick={() => setAsk(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {ask && (
        <div className="overlay leave-overlay" {...backdrop(() => setAsk(false))}>
          <div className="overlay-box leave-box" role="dialog" aria-modal="true" aria-label="Leave the game?">
            <h2>Leave the game?</h2>
            <p>{leaveGame ? 'The others play on without you, and you can’t come back until this game ends.' : 'You go back to all games. Others keep playing, and you can rejoin with the room code.'}</p>
            <div className="over-buttons">
              <button type="button" className="btn" onClick={() => setAsk(false)}>
                Stay
              </button>
              {leaveGame ? (
                <button type="button" className="btn primary-btn" onClick={leaveGame}>
                  Leave
                </button>
              ) : (
                <a className="btn primary-btn" href="/">
                  Leave
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
