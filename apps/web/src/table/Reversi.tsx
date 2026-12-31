'use client';
import type { SeatId } from '@cardtable/schema';
import { REVERSI_SIZE, reversiMoves } from '@cardtable/rules';
import { useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';

/** Reversi (reversi pattern): tap a marked square; the caught discs turn over one after another, outward from it. */
export function Reversi({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const r = snap.rules?.reversi;
  // Discs turn only for a move made in front of you, not on arrival or after a reload.
  const arrived = useRef(r?.last?.n ?? 0);
  const [hint, setHint] = useState<{ turns: number; text: string } | null>(null);
  if (!r) return null;
  const { last } = r;
  const fresh = !!last && last.n !== arrived.current;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const myTurn = live && r.step !== 'over' && !r.late && r.turn === viewer && !!sendRules;
  const open = new Set(myTurn ? reversiMoves(r, viewer) : []);
  const colour = (s: SeatId) => (s === r.order[0] ? 'black' : 'white');
  const discs = (s: SeatId) => r.cells.filter((c) => c === s).length;
  const row = (i: number) => Math.floor(i / REVERSI_SIZE);
  const away = (i: number) => Math.max(Math.abs(row(i) - row(last!.at)), Math.abs((i % REVERSI_SIZE) - (last!.at % REVERSI_SIZE)));

  const winners = snap.rules!.winners;
  const pass = r.passed && `${r.passed === viewer ? 'You' : name(r.passed)} can’t ${r.left?.[r.passed] === 0 ? 'play: no discs left' : 'catch anything'}. `;
  const status =
    r.step === 'over' ? (winners.length > 1 ? 'A draw: the same number of discs.' : winners[0] ? `${name(winners[0])} won the game!` : 'Game over')
    : r.step === 'start' ? (myTurn ? `You are ${colour(viewer)}. Put a disc on one of the four middle squares.` : `Waiting for ${name(r.turn!)} to fill a middle square…`)
    : myTurn ? `${pass ?? ''}${pass ? 'Play again' : 'Your turn'}: tap a marked square to catch ${colour(r.order.find((s) => s !== viewer)!)} discs.`
    : `${pass ?? ''}Waiting for ${name(r.turn!)}${pass ? ' to play again' : ''}…`;

  const tap = (i: number) => {
    if (open.has(i)) return sendRules!({ type: 'disc', at: i });
    setHint({ turns: r.turns, text: r.cells[i] ? 'There is a disc there already. Tap a marked square.' : r.step === 'start' ? 'Start on one of the four middle squares.' : 'A disc there would catch nothing. Tap a marked square.' });
  };

  return (
    <div className="table fb reversi">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Discs">
          {r.order.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={r.turn === s}
              score={discs(s)}
              scoreTitle="Discs"
              badge={
                <>
                  <i className={`rv-key ${colour(s)}`} role="img" aria-label={colour(s)} /> {r.left ? `${r.left[s]} left` : <span aria-hidden="true">{colour(s)}</span>}
                </>
              }
            />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <StatusLine>{myTurn && hint?.turns === r.turns ? hint.text : status}</StatusLine>
      <div className="rv-board" role="group" aria-label="Board">
        {r.cells.map((s, i) => {
          const isLast = last?.at === i;
          const caught = !!last?.turned.includes(i);
          const how = fresh && isLast ? ' land' : fresh && caught ? ' turn' : '';
          return (
            <button
              key={i}
              type="button"
              className={`rv-square${open.has(i) ? ` open ${colour(viewer)}` : ''}`}
              disabled={!myTurn}
              aria-label={`Row ${row(i) + 1}, column ${(i % REVERSI_SIZE) + 1}: ${s ? `${colour(s)}${isLast ? ', the latest disc' : ''}` : open.has(i) ? 'you can play here' : 'empty'}`}
              onClick={() => tap(i)}
            >
              {s && (
                // A new key for each move plays the turning again.
                <span key={how ? last!.n : 'still'} className={`rv-disc ${colour(s)}${how}${isLast ? ' last' : caught ? ' caught' : ''}`} style={how === ' turn' ? { ['--d' as string]: away(i) } : undefined}>
                  <i className="front" />
                  <i className="back" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Game over: discs each. */
export function ReversiStandings({ snap, viewer }: ResultProps) {
  const r = snap.rules?.reversi;
  if (r?.step !== 'over') return null;
  // Someone who left has lost, whatever the board says.
  const seats = r.order.filter((s) => snap.seats.some((x) => x.id === s));
  const discs = (s: SeatId) => r.cells.filter((c) => c === s).length;
  return <Standings ranked rows={[...seats].sort((a, b) => discs(b) - discs(a)).map((s) => [s, seatName(snap, viewer, s), discs(s)] as const)} />;
}
