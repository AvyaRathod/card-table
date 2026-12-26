'use client';
/**
 * Building blocks the party screens share (Fill the Blank, Truth or Dare, Never Have I Ever, Mafia, Housie, Most Likely To).
 * Each keeps the existing markup and classes (fb-*, thumb), so screens look the same; only what at least two screens use is here.
 */
import type { GameDef, SeatId } from '@cardtable/schema';
import { backdrop } from './backdrop';
import { type ReactNode, useState } from 'react';
import { RulesSheet } from './Rules';

/** The top bar: the players (or prizes) on the left; the rules button, any extra and the host menu on the right. Owns the rules sheet. */
export function PartyTop({ def, hostMenu, extra, className = '', children }: { def: Pick<GameDef, 'id' | 'name' | 'notes'>; hostMenu?: ReactNode; extra?: ReactNode; className?: string; children: ReactNode }) {
  const [rules, setRules] = useState(false);
  return (
    <>
      <header className={`fb-top${className ? ` ${className}` : ''}`}>
        <LeaveButton />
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

/** One player in the top bar: name, an optional score, a role badge and a ✓ once they have acted this step. */
export function PlayerChip({ name, me, lead, out, score, scoreTitle, badge, done }: {
  name: string;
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
  const cls = [me && 'me', lead && 'judge', out && 'mafia-out'].filter(Boolean).join(' ');
  return (
    <li className={cls}>
      <span className="fb-name">{name}</span>
      {score !== undefined && (
        <>
          {' '}
          <strong title={scoreTitle}>{score}</strong>
        </>
      )}
      {badge && <span className="badge">{badge}</span>}
      {done !== undefined && (
        <span className="fb-done" {...(done ? { 'aria-label': done } : { 'aria-hidden': true, style: { visibility: 'hidden' as const } })}>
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
            <button type="button" className={`btn mafia-choice${mine === s ? ' picked' : ''}`} aria-pressed={mine === s} onClick={() => onPick(s)}>
              <span>
                {verb} {name(s)}
              </span>
              {n && <small>{n}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A result list for the game-over box: label and value per row; `ranked` = numbered, best first as given. */
export function Standings({ rows, ranked }: { rows: readonly (readonly [key: string, label: ReactNode, value: ReactNode])[]; ranked?: boolean }) {
  let place = 1;
  const items = rows.map(([key, label, value], i) => {
    // Equal values share a place: 1, 1, 3.
    if (i > 0 && value !== rows[i - 1]![2]) place = i + 1;
    return (
      <li key={key} {...(ranked ? { value: place, className: place === 1 ? 'top' : undefined } : {})}>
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

/** Back to the home page from a game, after a "Leave the game?" check. */
export function LeaveButton() {
  const [ask, setAsk] = useState(false);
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
            <p>You go back to all games. Others keep playing, and you can rejoin with the room code.</p>
            <div className="over-buttons">
              <button type="button" className="btn" onClick={() => setAsk(false)}>
                Stay
              </button>
              <a className="btn primary-btn" href="/">
                Leave
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
