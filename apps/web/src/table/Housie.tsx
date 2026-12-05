'use client';
import type { GameDef, HousiePrize, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';
import { seatName } from './model';
import { RulesSheet } from './Rules';

/** Housie (the housie pattern) gets this screen instead of the card table. */
export const isHousie = (def: GameDef) => typeof def.turn === 'object' && def.turn.pattern === 'housie';

export const PRIZE_NAME: Record<string, string> = {
  line1: 'First line', line2: 'Second line', line3: 'Third line', corners: 'Four corners', full1: 'Full house 1', full2: 'Full house 2', full3: 'Full house 3',
};

/** A 3×9 ticket. `marked` numbers get a stamp; `hit`/`need` colour a ticket being checked. Tapping a number calls onTap. */
function Ticket({ ticket, marked = [], hit, need, onTap, label }: { ticket: number[][]; marked?: number[]; hit?: number[]; need?: number[]; onTap?: (n: number) => void; label: string }) {
  return (
    <div className="hs-ticket" role="grid" aria-label={label}>
      {ticket.map((row, r) => (
        <div key={r} className="hs-row" role="row">
          {row.map((n, c) =>
            n ? (
              <button
                key={c}
                type="button"
                role="gridcell"
                className={`hs-cell${marked.includes(n) ? ' marked' : ''}${need?.includes(n) ? (hit ? (hit.includes(n) ? ' hit' : ' miss') : ' need') : ''}`}
                aria-pressed={onTap ? marked.includes(n) : undefined}
                disabled={!onTap}
                onClick={() => onTap?.(n)}
              >
                {n}
              </button>
            ) : (
              <span key={c} className="hs-cell blank" role="gridcell" />
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/** Prize winners, for the game-over overlay. */
export function HousieWinners({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const h = snap.rules?.housie;
  if (!h) return null;
  return (
    <ul className="fb-standings">
      {h.prizes.map((p) => (
        <li key={p.prize}>
          {PRIZE_NAME[p.prize]} <strong>{p.winner ? seatName(snap, viewer, p.winner) : '—'}</strong>
        </li>
      ))}
    </ul>
  );
}

/**
 * Housie. Players: only their own ticket; tap numbers to mark them (the called numbers are never shown: the host calls
 * them out loud). Host: the number to call, the board of called numbers, and the ticket checker.
 */
export function Housie({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const h = snap.rules?.housie;
  const mine = snap.rules?.tickets?.[viewer];
  const [rules, setRules] = useState(false);
  const [who, setWho] = useState<SeatId | null>(null);
  const [prize, setPrize] = useState<HousiePrize | null>(null);
  if (!h) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const send = (i: RulesIntent) => sendRules?.(i);
  const host = h.host === viewer;
  const called = mine?.called ?? [];
  const last = called.at(-1);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const nextFull = h.prizes.find((p) => p.prize.startsWith('full') && !p.winner);
  const open: [HousiePrize, string][] = [
    ...h.prizes.filter((p) => !p.prize.startsWith('full') && !p.winner).map((p) => [p.prize as HousiePrize, PRIZE_NAME[p.prize]!] as [HousiePrize, string]),
    ...(nextFull ? [['full', PRIZE_NAME[nextFull.prize]!] as [HousiePrize, string]] : []),
  ];
  const check = h.check;

  return (
    <div className="table fb housie">
      <header className="fb-top">
        <ul className="fb-scores" aria-label="Prizes">
          {h.prizes.map((p) => (
            <li key={p.prize} className={p.winner ? 'judge' : ''}>
              <span className="fb-name">{PRIZE_NAME[p.prize]}</span>
              {p.winner && <strong>{name(p.winner)}</strong>}
            </li>
          ))}
        </ul>
        <div className="guide-buttons">
          <button type="button" className="btn icon-btn rules-btn" onClick={() => setRules(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
            ?
          </button>
          {hostMenu}
        </div>
      </header>

      {check && (
        <section className={`nhie-last hs-check${check.ok ? ' ok' : ' bogey'}`} aria-label="Ticket check">
          <strong>
            {check.ok
              ? `✅ ${name(check.seat)} ${check.seat === viewer ? 'win' : 'wins'} ${PRIZE_NAME[check.prize]}!`
              : `❌ Bogey! ${name(check.seat)} ${check.seat === viewer ? 'have' : 'has'} not got ${PRIZE_NAME[check.prize]} yet.`}
          </strong>
          {/* Only the host sees which of the needed numbers were called: players must never learn the called numbers. */}
          <Ticket ticket={check.ticket} need={check.need} hit={host ? check.need.filter((n) => called.includes(n)) : undefined} label={`${name(check.seat)}'s ticket`} />
          <small>{host ? (check.ok ? 'Green = called.' : 'Green = called. Red = needed but not called yet.') : `Outlined: the numbers ${PRIZE_NAME[check.prize]} needs.`}</small>
        </section>
      )}

      {host && (
        <section className="hs-host" aria-label="Host">
          <div className="hs-now">
            <small>{last ? 'Call out:' : 'Tap Next number to start'}</small>
            <output className="hs-number" aria-live="assertive">
              {last ?? '–'}
            </output>
            <small>{called.length} of 90 called</small>
          </div>
          <div className="hs-board" aria-label="Numbers called">
            {Array.from({ length: 90 }, (_, i) => i + 1).map((n) => (
              <span key={n} className={`${called.includes(n) ? 'on' : ''}${n === last ? ' last' : ''}`}>
                {n}
              </span>
            ))}
          </div>
          {!h.over && (
            <div className="hs-checker">
              <strong>Someone shouted? Check their ticket</strong>
              <div className="hs-pick" role="radiogroup" aria-label="Player">
                {players.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={who === s} className={`btn small${who === s ? ' picked' : ''}`} onClick={() => setWho(s)}>
                    {name(s)}
                  </button>
                ))}
              </div>
              <div className="hs-pick" role="radiogroup" aria-label="Prize">
                {open.map(([p, label]) => (
                  <button key={p} type="button" role="radio" aria-checked={prize === p} className={`btn small${prize === p ? ' picked' : ''}`} onClick={() => setPrize(p)}>
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn"
                disabled={!who || !prize || !open.some(([p]) => p === prize)}
                onClick={() => who && prize && (send({ type: 'check', seat: who, prize }), setPrize(null))}
              >
                Check ticket
              </button>
            </div>
          )}
        </section>
      )}

      {mine?.ticket && (
        <section className="hs-mine">
          <p className="fb-status">{host ? 'Your ticket (you are playing too)' : 'Listen to the host. Tap a number on your ticket when it is called. Done a pattern? Shout it!'}</p>
          <Ticket ticket={mine.ticket} marked={mine.marks} onTap={h.over ? undefined : (n) => send({ type: 'mark', n })} label="Your ticket" />
        </section>
      )}
      {!host && !mine?.ticket && <p className="fb-status">You are watching. The host calls the numbers.</p>}

      {host && !h.over && (
        <div className="thumb">
          <button type="button" className="btn primary-btn" disabled={called.length >= 90} onClick={() => send({ type: 'call' })}>
            Next number
          </button>
        </div>
      )}
      {rules && <RulesSheet def={snap.def} onClose={() => setRules(false)} />}
    </div>
  );
}
