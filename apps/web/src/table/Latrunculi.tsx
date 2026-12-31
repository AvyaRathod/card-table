'use client';
import { type CSSProperties, useState } from 'react';
import type { RulesView, SeatId } from '@cardtable/schema';
import { LAT_QUIET, LAT_SIZE, latAgain, latAll, latHeld, latLeft, latMoves } from '@cardtable/rules';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';

type Lat = NonNullable<RulesView['latrunculi']>;
/** Say so when this few moves are left before the game stops for want of a capture. */
const HURRY = 20;

/** A soldier: the first player's are light, the other's red. A prisoner shows his back, behind bars. */
const Man = ({ side, captive, className = '', style }: { side: string; captive?: boolean; className?: string; style?: CSSProperties }) => (
  <span className={`lt-man ${side}${captive ? ' captive' : ''} ${className}`} style={style} aria-hidden="true">
    <span />
  </span>
);

/** Why the game stopped, for the last status line and the results page. */
const ending = (l: Lat, name: (s: SeatId) => string, shared: boolean) => {
  const most = shared ? 'You took the same number, so you share the win.' : 'Whoever took more soldiers wins.';
  if (l.why === 'last') return `${l.order.filter((s) => latLeft(l.cells, s) < 2).map(name).join('')} had one soldier left.`;
  if (l.why === 'stuck') return `${l.order.filter((s) => !latAll(l, s).length).map(name).join(' and ')} can’t move. ${most}`;
  if (l.why === 'quiet') return `${LAT_QUIET} moves without a capture. ${most}`;
  return l.why === 'left' ? 'The other player left.' : '';
};

/** Latrunculi (latrunculi pattern): place soldiers, then tap one and a marked square. */
export function Latrunculi({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const l = snap.rules?.latrunculi;
  // Both belong to one turn: a new turn starts clean.
  const [pick, setPick] = useState<{ turn: number; at: number | null; note: string } | null>(null);
  if (!l) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const side = (s: SeatId) => (s === l.order[0] ? 'light' : 'red');
  const foe = l.order.find((s) => s !== viewer)!;
  const live = snap.phase === 'playing' && l.step !== 'over';
  const myTurn = live && l.turn === viewer && !l.wait && !!sendRules;
  const mine = pick?.turn === l.turns ? pick : null;
  const from = myTurn && l.step === 'play' ? (mine?.at ?? null) : null;
  const goes = (at: number) => latMoves(l, at, l.simple).filter((to) => !latAgain(l.trail[viewer] ?? [], at, to));
  const open = new Set(from === null ? [] : goes(from));
  const held = latHeld(l, viewer);
  const { last } = l;
  const send = (act: 'place' | 'fill' | 'take' | 'move', at?: number, to?: number) => sendRules?.({ type: 'latrunculi', act, ...(at !== undefined && { at }), ...(to !== undefined && { to }) });
  const say = (note: string, at: number | null = null) => setPick({ turn: l.turns, at, note });

  const tap = (at: number) => {
    const who = l.cells[at];
    if (l.step === 'place') return who ? say('That square is taken. Tap an empty one.') : send('place', at);
    if (l.step === 'take') return held.includes(at) ? send('take', at) : say('First tap one of your prisoners, behind bars.');
    if (from !== null && open.has(at)) return send('move', from, at);
    if (at === from) return setPick(null);
    if (!who) return say(from === null ? 'Tap one of your soldiers first.' : 'He can’t go there. Tap a marked square.', from);
    if (who !== viewer) return say(l.captives.includes(at) ? 'Your prisoner. He is taken away when your next turn starts.' : `That is ${name(who)}’s soldier. Tap one of yours.`, from);
    if (l.captives.includes(at)) return say('He is a prisoner and can’t move. Trap one of his two guards to free him.');
    if (!latMoves(l, at, l.simple).length) return say('He is boxed in: no empty square to go to.');
    if (!goes(at).length) return say('He has gone there and back twice. Move someone else.');
    say('', at);
  };

  /** What just happened, in words. */
  const news = () => {
    if (!last || !live || l.step === 'place') return '';
    const me = last.seat === viewer;
    const n = last.trapped.length;
    const soldiers = (k: number) => (k === 1 ? 'soldier' : `${k} soldiers`);
    const out: string[] = [];
    if (last.freed.length && last.kind === 'move') out.push(last.freed.length > 1 ? 'Prisoners are free again.' : 'A prisoner is free again.');
    if (l.simple && n) out.push(me ? `You took ${n === 1 ? 'a soldier' : soldiers(n)}.` : `${name(last.seat)} took your ${soldiers(n)}.`);
    else if (n) out.push(me ? `You trapped ${n === 1 ? 'a soldier' : soldiers(n)}.` : `Your ${soldiers(n)} ${n === 1 ? 'is' : 'are'} trapped! Trap a guard now to save ${n === 1 ? 'him' : 'them'}.`);
    if (!l.simple) for (const g of last.gone) out.push(g.seat === viewer ? `${name(foe)} took your captured soldier away.` : 'Your prisoner is taken away.');
    if (LAT_QUIET - l.quiet <= HURRY) out.push(`No captures for a while: the game stops in ${LAT_QUIET - l.quiet} moves.`);
    return out.join(' ');
  };
  const winners = snap.rules!.winners;
  const status =
    l.step === 'over' ? `${winners.length > 1 ? 'You share the win.' : winners[0] ? `${name(winners[0])} won!` : 'Game over.'} ${ending(l, name, winners.length > 1)}`
    : mine?.note ? mine.note
    : l.step === 'place' ? (l.fill.includes(viewer) ? 'Your soldiers are being placed for you.' : myTurn ? `Tap an empty square. ${l.hand[viewer]} soldiers to place.` : `Waiting for ${name(l.turn!)} to place a soldier…`)
    : !myTurn ? (l.turn ? `Waiting for ${name(l.turn)} to move…` : '')
    : l.step === 'take' ? `You hold ${held.length} prisoners. Tap the one to take away, then move.`
    : from !== null ? 'Tap a marked square to move him there.'
    : 'Your turn: tap a soldier.';
  const line = news();

  return (
    <div className="table fb latrunculi">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Soldiers left">
          {l.order.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={l.turn === s}
              score={latLeft(l.cells, s) + l.hand[s]!}
              scoreTitle="Soldiers left"
              badge={<><Man side={side(s)} /> {l.taken[s]} taken</>}
            />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <StatusLine>{status}</StatusLine>
      <p className="lt-news" aria-live="polite">{line}</p>
      <div className={`lt-board${myTurn ? ' mine' : ''}`} role="group" aria-label="Board" key={snap.deckHash}>
        {l.cells.map((who, at) => {
          const captive = l.captives.includes(at);
          const came = last?.kind === 'move' && last.to === at;
          const gone = last?.gone.find((g) => g.at === at);
          const can = myTurn && (l.step === 'take' ? held.includes(at) : l.step === 'play' && from === null && who === viewer && goes(at).length > 0);
          const what = who ? `${who === viewer ? 'your' : `${name(who)}’s`} soldier${captive ? ', a prisoner' : ''}` : 'empty';
          return (
            <button
              key={at}
              type="button"
              disabled={!myTurn}
              className={`lt-cell${at === from ? ' from' : ''}${open.has(at) ? ' open' : ''}${can ? ' can' : ''}${last?.from === at || last?.to === at ? ' last' : ''}`}
              aria-label={`Row ${Math.floor(at / LAT_SIZE) + 1}, column ${(at % LAT_SIZE) + 1}: ${what}${open.has(at) ? ', he can go here' : ''}`}
              aria-pressed={at === from}
              onClick={() => tap(at)}
            >
              {who && (
                <Man
                  key={came || last?.trapped.includes(at) || last?.freed.includes(at) || (last?.kind === 'place' && last.to === at) ? last!.n : 'man'}
                  side={side(who)}
                  captive={captive}
                  className={came ? 'came' : last?.trapped.includes(at) || last?.freed.includes(at) ? 'turned' : last?.kind === 'place' && last.to === at ? 'put' : ''}
                  {...(came && { style: { '--dx': (last.from! % LAT_SIZE) - (at % LAT_SIZE), '--dy': Math.floor(last.from! / LAT_SIZE) - Math.floor(at / LAT_SIZE) } as CSSProperties })}
                />
              )}
              {gone && <Man key={`gone${last!.n}`} side={side(gone.seat)} captive={!l.simple} className="gone" />}
            </button>
          );
        })}
      </div>
      {live && l.step === 'place' && !l.fill.includes(viewer) && l.hand[viewer]! > 0 && (
        <ActionDock>
          <button type="button" className="btn" disabled={l.wait || !sendRules} onClick={() => send('fill')}>
            Place the rest for me
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: soldiers taken, the winner first, and why it ended. */
export function LatrunculiStandings({ snap, viewer }: ResultProps) {
  const l = snap.rules?.latrunculi;
  if (l?.step !== 'over') return null;
  const winners = snap.rules!.winners;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  return (
    <>
      <p>{ending(l, name, winners.length > 1)}</p>
      <Standings rows={l.order.filter((s) => snap.seats.some((x) => x.id === s)).sort((a, b) => Number(winners.includes(b)) - Number(winners.includes(a))).map((s) => [s, name(s), `${l.taken[s]} taken`] as const)} />
    </>
  );
}
