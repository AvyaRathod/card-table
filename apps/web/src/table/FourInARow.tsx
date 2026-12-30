'use client';
import type { SeatId } from '@cardtable/schema';
import { FOUR_COLS, FOUR_ROWS } from '@cardtable/rules';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';

/** Four in a Row (four pattern): tap a column to drop a disc. The two colours also differ by their mark (ring or dot). */
export function FourInARow({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const f = snap.rules?.four;
  if (!f) return null;
  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const myTurn = live && f.step === 'play' && f.turn === viewer;
  const side = (s: SeatId | null) => (s === null ? '' : s === f.order[0] ? ' a' : ' b');
  const winner = f.line && f.cells[f.line[0]!];
  const status =
    winner ? `${name(winner)} got four in a row${f.step === 'over' ? ' and won the game' : ''}!`
    : f.step === 'over' ? 'Game over'
    : f.step === 'reveal' ? 'The board is full: a draw. Nobody scores.'
    : myTurn ? 'Your turn: tap a column to drop your disc.'
    : `Waiting for ${name(f.turn!)}…`;

  return (
    <div className="table fb four">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label={`Rounds won, first to ${f.target}`}>
          {f.order.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={f.turn === s} score={f.wins[s] ?? 0} scoreTitle="Rounds won" badge={<i className={`four-key${side(s)}`} aria-hidden="true" />} />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <StatusLine>{status}</StatusLine>
      <div className={`four-board${myTurn ? ' mine' : ''}`} role="group" aria-label="Board">
        {Array.from({ length: FOUR_COLS }, (_, col) => {
          const cells = Array.from({ length: FOUR_ROWS }, (_, row) => row * FOUR_COLS + col);
          const said = cells.map((i) => f.cells[i]).filter((s): s is SeatId => !!s).reverse().map(name);
          return (
            <button key={col} type="button" className="four-col" disabled={!myTurn || !!f.cells[col]} aria-label={`Column ${col + 1}: ${said.length ? `${said.join(', ')} from the bottom` : 'empty'}`} onClick={() => send({ type: 'drop', col })}>
              {cells.map((i) => (
                <span key={i} className={`four-hole${side(f.cells[i]!)}${f.last === i ? ' last' : ''}${f.line?.includes(i) ? ' win' : ''}`} style={{ ['--row' as string]: Math.floor(i / FOUR_COLS) + 1 }} />
              ))}
            </button>
          );
        })}
      </div>
      {live && f.step === 'reveal' && f.order.includes(viewer) && (
        <ActionDock>
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            Next round
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: rounds won. */
export function FourStandings({ snap, viewer }: ResultProps) {
  const f = snap.rules?.four;
  if (f?.step !== 'over') return null;
  return <Standings ranked rows={[...f.order].sort((a, b) => (f.wins[b] ?? 0) - (f.wins[a] ?? 0)).map((s) => [s, seatName(snap, viewer, s), f.wins[s] ?? 0] as const)} />;
}
