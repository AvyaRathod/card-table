'use client';
import { type CSSProperties, useState } from 'react';
import type { SeatId } from '@cardtable/schema';
import { BAGH_EATEN, BAGH_GOATS, baghMoves, baghSide, baghTrapped } from '@cardtable/rules';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';

const PICTURE = { T: '/bagh/tiger.webp', G: '/bagh/goat-1.webp', H: '/bagh/goat-2.webp' } as const;
const CORNERS = [0, 4, 20, 24];
/** The lines, on a board where points are 100 apart: rows, columns, then the diagonals. */
const LINES = `${[0, 1, 2, 3, 4].map((i) => `M50 ${50 + i * 100}H450M${50 + i * 100} 50V450`).join('')}M50 50L450 450M450 50L50 450M250 50L450 250L250 450L50 250Z`;
const xy = (at: number) => ({ x: at % 5, y: Math.floor(at / 5) });
const where = (at: number) => `Row ${xy(at).y + 1}, point ${xy(at).x + 1}`;

/** Bagh Chal (bagh pattern): goats come in one a turn; tigers step or jump. Tap a piece, then a marked point. */
export function BaghChal({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const b = snap.rules?.bagh;
  // What was tapped belongs to one turn: the next move clears it.
  const [tapped, setTapped] = useState<{ turn: number; from: number | null; note: string | null } | null>(null);
  if (!b) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const myTurn = live && b.step === 'play' && b.turn === viewer && !!sendRules;
  const side = baghSide(b, viewer);
  const placing = side === 'goats' && b.left > 0;
  const now = tapped?.turn === b.turns ? tapped : null;
  const from = myTurn ? (now?.from ?? null) : null;
  const banned = (at: number | null, to?: number) => b.banned.some((m) => m.from === at && (to === undefined || m.to === to));
  const moves = myTurn ? baghMoves(b.cells, side, b.left).filter((m) => !banned(m.from, m.to)) : [];
  const targets = new Set(moves.filter((m) => m.from === from).map((m) => m.to));
  const movable = new Set(moves.map((m) => m.from));
  const trapped = baghTrapped(b.cells).length;
  const possessive = (s: SeatId) => (s === viewer ? 'Your' : `${name(s)}’s`);

  const tap = (at: number) => {
    if (!myTurn) return;
    const say = (note: string, piece: number | null = from) => setTapped({ turn: b.turns, from: piece, note });
    const here = b.cells[at];
    if (targets.has(at)) return sendRules!({ type: 'bagh', from, to: at });
    if (from !== null && !here) return say(banned(from, at) ? 'That would bring back a position you have already seen. Pick another point.' : `Too far: one step along a line${side === 'tigers' ? ', or a jump over one goat' : ''}.`);
    if (!here) return say(side === 'tigers' ? 'Tap one of your tigers first.' : 'Tap one of your goats first.');
    if ((here === 'T') !== (side === 'tigers')) return say(side === 'tigers' ? (from === null ? 'That is a goat. Tap one of your tigers.' : 'You can’t land on a goat. Jump over it to the empty point behind.') : 'That is a tiger. You play the goats.');
    if (placing) return say(`No goat can move until all ${BAGH_GOATS} are in. ${b.left} still to come.`);
    if (movable.has(at)) return setTapped(at === from ? null : { turn: b.turns, from: at, note: null });
    say(banned(at) ? 'It could only go back to a position you have already seen. Pick another piece.' : side === 'tigers' ? 'That tiger is trapped: no empty point beside it, and nothing to jump.' : 'That goat has no empty point beside it.', null);
  };

  const goats = b.order.find((s) => s !== b.tigers)!;
  const ended = () => {
    const { winner, why } = b.result!;
    if (winner === 'tigers') return why === 'eaten' ? `${possessive(b.tigers)} tigers ate ${BAGH_EATEN} goats.` : 'No goat can move. The tigers win.';
    return why === 'trapped' ? `${possessive(goats)} goats trapped all 4 tigers.` : 'The tigers could only repeat a position. The goats win.';
  };
  const status =
    b.step === 'over' ? (b.result ? ended() : 'Game over')
    : b.step === 'reveal' ? `${ended()} ${b.result!.winner === 'goats' ? `${b.eaten} eaten. ` : ''}Now swap sides.`
    : now?.note && myTurn ? now.note
    : myTurn && placing ? `Tap an empty point for goat ${BAGH_GOATS - b.left + 1} of ${BAGH_GOATS}.`
    : myTurn && from !== null ? `Now tap a marked point.${moves.some((m) => m.from === from && m.ate !== null) ? ' A red ring eats a goat.' : ''}`
    : myTurn ? (side === 'tigers' ? 'You play the tigers. Tap one to move it.' : 'All goats are in. Tap one to move it.')
    : b.turn ? `Waiting for ${name(b.turn)} to move ${baghSide(b, b.turn) === 'tigers' ? 'a tiger' : b.left ? 'in a goat' : 'a goat'}…` : 'Time ran out…';

  const { last } = b;
  return (
    <div className="table fb bagh">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Players and their sides">
          {b.order.map((s) => {
            const its = baghSide(b, s);
            const ate = b.scores[s] ?? (its === 'tigers' ? b.eaten : 0);
            return <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={b.turn === s} score={ate} scoreTitle="Goats eaten" badge={<><img src={PICTURE[its === 'tigers' ? 'T' : 'G']} alt="" />{its === 'tigers' ? 'Tigers' : 'Goats'}</>} />;
          })}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <ul className="bagh-count" aria-label={b.games > 1 ? `Game ${b.game} of ${b.games}` : 'This game'}>
        <li><strong>{b.left}</strong> goats to come</li>
        <li><strong>{b.eaten}/{BAGH_EATEN}</strong> goats eaten</li>
        <li><strong>{trapped}/4</strong> tigers trapped</li>
      </ul>
      <StatusLine>{status}</StatusLine>
      <div className="bagh-board" role="group" aria-label="Board">
        <svg viewBox="0 0 500 500" aria-hidden="true">
          <path d={LINES} />
          {b.cells.map((_, at) => (
            <circle key={at} className={CORNERS.includes(at) ? 'corner' : ''} cx={50 + xy(at).x * 100} cy={50 + xy(at).y * 100} r={CORNERS.includes(at) ? 22 : 7} />
          ))}
        </svg>
        <div className="bagh-pieces" key={`${b.game}.${b.turns}`} aria-hidden="true">
          {b.cells.map((x, at) => {
            if (!x) return null;
            const came = last?.to === at ? (last.from === null ? ' in' : last.ate === null ? ' step' : ' jump') : '';
            const d = came && last!.from !== null ? { x: xy(last!.from).x - xy(at).x, y: xy(last!.from).y - xy(at).y } : { x: 0, y: 0 };
            const cls = `${x === 'T' ? ' tiger' : ''}${came}${from === at ? ' picked' : ''}${from === null && !placing && movable.has(at) ? ' ready' : ''}`;
            return <img key={at} className={`bagh-piece${cls}`} src={PICTURE[x]} alt="" draggable={false} style={{ left: `${xy(at).x * 20}%`, top: `${xy(at).y * 20}%`, ['--dx' as string]: `${d.x * 100}%`, ['--dy' as string]: `${d.y * 100}%` } as CSSProperties} />;
          })}
          {last?.ate != null && <img className="bagh-piece eaten" src={PICTURE.G} alt="" style={{ left: `${xy(last.ate).x * 20}%`, top: `${xy(last.ate).y * 20}%` }} />}
        </div>
        <div className={`bagh-points${placing ? ' placing' : ''}`}>
          {b.cells.map((x, at) => {
            const to = targets.has(at);
            const eats = to && moves.some((m) => m.from === from && m.to === at && m.ate !== null);
            const what = x ? (x === 'T' ? 'tiger' : 'goat') : 'empty';
            return <button key={at} type="button" className={to ? (eats ? 'to eats' : 'to') : ''} aria-label={`${where(at)}: ${what}${to ? (eats ? ', eat a goat' : ', move here') : ''}`} aria-pressed={x ? from === at : undefined} aria-disabled={!myTurn} onClick={() => tap(at)} />;
          })}
        </div>
      </div>
      {live && b.step === 'reveal' && b.order.includes(viewer) && (
        <ActionDock>
          <button type="button" className="btn primary-btn" onClick={() => sendRules?.({ type: 'done' })}>
            Swap sides and play game 2
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: whose tigers ate how many, or who won the one game. */
export function BaghStandings({ snap, viewer }: ResultProps) {
  const b = snap.rules?.bagh;
  if (b?.step !== 'over') return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const winners = snap.rules!.winners;
  if (b.games === 1 && b.result) {
    const goats = b.order.find((s) => s !== b.tigers)!;
    return <p className="bagh-end">{b.result.winner === 'tigers' ? `The tigers won: ${name(b.tigers)} ate ${b.eaten} goats.` : `The goats won: ${name(goats)} trapped the tigers. ${b.eaten} goats were eaten.`}</p>;
  }
  // A player left before both games were done.
  if (Object.keys(b.scores).length < b.games) return null;
  return (
    <>
      <p className="bagh-end">{winners.length ? 'Goats eaten by each player’s tigers' : 'A draw: both players’ tigers ate the same number of goats.'}</p>
      <Standings ranked rows={[...b.order].sort((p, q) => b.scores[q]! - b.scores[p]!).map((s) => [s, name(s), b.scores[s]!] as const)} />
    </>
  );
}
