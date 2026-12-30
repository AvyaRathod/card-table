'use client';
import { barsOf, useChart } from './Result';
import type { HousiePrize, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings } from './party';

export const PRIZE_NAME: Record<string, string> = {
  line1: 'First line', line2: 'Second line', line3: 'Third line', corners: 'Four corners', full1: 'Full house 1', full2: 'Full house 2', full3: 'Full house 3',
  bingo1: 'First Bingo', bingo2: 'Second Bingo',
};
/** Prize labels for a game: Bingo has one full house. */
const prizeName = (prizes: { prize: string }[], p: string) => (p === 'full1' && prizes.length === 3 ? 'Full house' : PRIZE_NAME[p]!);

/**
 * A 3×9 ticket, or a 5×5 Bingo card (B I N G O across the top, a free centre). `marked` numbers get a stamp;
 * `hit`/`need` colour a ticket being checked. Tapping a number calls onTap.
 */
function Ticket({ ticket, marked = [], hit, need, onTap, label }: { ticket: number[][]; marked?: number[]; hit?: number[]; need?: number[]; onTap?: (n: number) => void; label: string }) {
  const bingo = ticket.length === 5;
  return (
    <div className={`hs-ticket${bingo ? ' bingo' : ''}`} role="grid" aria-label={label}>
      {bingo && (
        <div className="hs-row hs-head" aria-hidden>
          {[...'BINGO'].map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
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
            ) : bingo ? (
              <span key={c} className="hs-cell free marked" role="gridcell">
                FREE
              </span>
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
  // The chart: who took the most prizes.
  const won: Record<SeatId, number> = {};
  for (const p of h?.prizes ?? []) if (p.winner) won[p.winner] = (won[p.winner] ?? 0) + 1;
  useChart(barsOf(Object.entries(won).sort((a, b) => b[1] - a[1]).map(([s, n]) => ({ who: [{ seat: s, name: seatName(snap, viewer, s) }], value: `${n} ${n === 1 ? 'prize' : 'prizes'}` }))));
  if (!h) return null;
  return (
    <Standings rows={h.prizes.map((p) => [p.prize, prizeName(h.prizes, p.prize), p.winner ? seatName(snap, viewer, p.winner) : '—'])} />
  );
}

/**
 * Housie. Players: only their own ticket; tap numbers to mark them (the called numbers are never shown: the host calls
 * them out loud). Host: the number to call, the board of called numbers, and the ticket checker.
 */
export function Housie({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const h = snap.rules?.housie;
  const mine = snap.rules?.tickets?.[viewer];
  const [who, setWho] = useState<SeatId | null>(null);
  const [prize, setPrize] = useState<HousiePrize | null>(null);
  if (!h) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const send = (i: RulesIntent) => sendRules?.(i);
  const host = h.host === viewer;
  const called = mine?.called ?? [];
  const last = called.at(-1);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const balls = h.prizes[0]?.prize.startsWith('bingo') ? 75 : 90;
  // Full houses and Bingos are claimed as a group: the check goes to the next one still open.
  const grouped = (g: 'full' | 'bingo') => {
    const next = h.prizes.find((p) => p.prize.startsWith(g) && !p.winner);
    return next ? [[g, prizeName(h.prizes, next.prize)] as [HousiePrize, string]] : [];
  };
  const open: [HousiePrize, string][] = [
    ...grouped('bingo'),
    ...h.prizes.filter((p) => !p.prize.startsWith('full') && !p.prize.startsWith('bingo') && !p.winner).map((p) => [p.prize as HousiePrize, PRIZE_NAME[p.prize]!] as [HousiePrize, string]),
    ...grouped('full'),
  ];
  const check = h.check;

  return (
    <div className="table fb housie">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Prizes">
          {h.prizes.map((p) => (
            <PlayerChip key={p.prize} name={prizeName(h.prizes, p.prize)} lead={!!p.winner} score={p.winner ? name(p.winner) : undefined} />
          ))}
        </PlayerStrip>
      </PartyTop>

      {check && (
        <section className={`nhie-last hs-check${check.ok ? ' ok' : ' bogey'}`} aria-label="Ticket check">
          <strong>
            {check.ok
              ? `✅ ${name(check.seat)} ${check.seat === viewer ? 'win' : 'wins'} ${prizeName(h.prizes, check.prize)}!`
              : `❌ Bogey! ${name(check.seat)} ${check.seat === viewer ? 'have' : 'has'} not got ${prizeName(h.prizes, check.prize)} yet.`}
          </strong>
          {/* Only the host sees which of the needed numbers were called: players must never learn the called numbers. */}
          <Ticket ticket={check.ticket} need={check.need} hit={host ? check.need.filter((n) => called.includes(n)) : undefined} label={`${name(check.seat)}'s ticket`} />
          <small>{host ? (check.ok ? 'Green = called.' : 'Green = called. Red = needed but not called yet.') : `Outlined: the numbers ${prizeName(h.prizes, check.prize)} needs.`}</small>
        </section>
      )}

      {host && (
        <section className="hs-host" aria-label="Host">
          <div className="hs-now">
            <small>{last ? 'Call out:' : 'Tap Next number to start'}</small>
            <output className="hs-number" aria-live="assertive">
              {last}
            </output>
            <small>{called.length} of {balls} called</small>
          </div>
          <div className="hs-board" aria-label="Numbers called">
            {Array.from({ length: balls }, (_, i) => i + 1).map((n) => (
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
        <ActionDock>
          <button type="button" className="btn primary-btn" disabled={called.length >= balls} onClick={() => send({ type: 'call' })}>
            {called.length >= balls ? 'All numbers are out: end the game in the host menu' : 'Next number'}
          </button>
        </ActionDock>
      )}
    </div>
  );
}
