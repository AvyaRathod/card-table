'use client';
import type { SeatId } from '@cardtable/schema';
import { GOOSE_END } from '@cardtable/rules';
import type { ResultProps, ScreenProps } from '../games/registry';
import { GOOSE_ART, GOOSE_INFO, GOOSE_SPOTS } from './gooseBoard';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { Dice, RaceBoard, useWalk } from './RaceBoard';
import { TurnClock } from './Rounds';

/** One scarf per player, in turn order. */
const SCARVES = ['red', 'blue', 'green', 'gold', 'purple', 'black'] as const;

/** The goose ("Gans", Rijksmuseum, CC0) in a player's scarf. */
export const GooseToken = ({ scarf }: { scarf: string }) => (
  <span className={`goose-token ${scarf}`} aria-hidden="true">
    <img src="/goose/goose.webp" alt="" draggable={false} />
    <svg viewBox="0 0 792 799">
      <path d="M196 214C250 250 300 330 352 330C330 372 300 392 262 398C240 360 196 320 158 292Z" />
      <path d="M150 120C176 150 210 158 240 150L252 232C206 286 132 300 78 276C74 246 92 214 122 196C142 178 152 150 150 120Z" />
      <path className="fold" d="M140 188C172 214 212 214 244 194M104 236C150 262 204 250 246 214" />
    </svg>
  </span>
);

/** Goose (goose pattern): throw two dice; the goose hops every square, and each stop says what it did. */
export function Goose({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const g = snap.rules?.goose;
  const walk = useWalk(g?.last);
  if (!g) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const are = (s: SeatId) => (s === viewer ? 'You are' : `${name(s)} is`);
  const scarf = (s: SeatId) => SCARVES[g.scarves.indexOf(s) % SCARVES.length]!;
  const live = snap.phase === 'playing';
  const myTurn = live && !walk && g.step === 'play' && g.turn === viewer;
  const { last } = g;
  const move = last?.moves[0];
  const total = last ? last.dice[0]! + last.dice[1]! : 0;

  /** What is happening at this stop. */
  const story = () => {
    const leg = move!.legs[walk!.leg]!;
    if (walk!.rolling) return `${name(move!.seat)} threw the dice…`;
    switch (leg.why) {
      case 'throw': return `${name(move!.seat)} threw ${total}.`;
      case 'dice': return `${last!.dice.join(' and ')} on the first throw: straight to ${leg.to}!`;
      case 'goose': return `A goose! On by ${total} more.`;
      case 'back': return `Too many: back ${GOOSE_END - leg.to} from ${GOOSE_END}.`;
      case 'bridge': return 'The bridge: across to 12.';
      case 'maze': return 'Lost in the maze: back to 30.';
      case 'death': return 'Death: back to square 1.';
    }
  };
  /** How the last throw ended, for anyone who looked away. */
  const result = () => {
    if (!last || !move) return 'First to land on 63 wins. Tap a square marked i to see what it does.';
    const { seat } = move;
    if (!g.order.includes(seat)) return 'The dice move on.';
    const at = move.legs.at(-1)!.to;
    const trap = at === 31 ? 'the well' : 'the prison';
    const more =
      at === 19 ? ` and ${seat === viewer ? 'miss' : 'misses'} a turn`
      : at === 31 || at === 52 ? (last.freed ? `, in ${trap}. ${are(last.freed)} free` : `, in ${trap}`)
      : '';
    return `${are(seat)} on ${at}${more}.${last.opened ? ' Nobody could move, so everyone is let out.' : ''}`;
  };
  const place = (s: SeatId) => (g.pos[s] === 31 ? 'the well' : 'prison');
  const status = walk
    ? story()
    : g.step === 'over' ? (snap.rules?.winners[0] ? `${name(snap.rules.winners[0])} won the game!` : 'Game over')
    : myTurn ? 'Your turn: throw the dice.'
    : g.stuck.includes(viewer) ? `You are in ${place(viewer)} until someone else lands there.`
    : g.turn ? `Waiting for ${name(g.turn)} to throw…` : '';

  return (
    <div className={`table fb race goose${walk ? ' walking' : ''}`}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Players and their squares">
          {g.order.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={(walk ? walk.seat : g.turn) === s}
              score={walk?.places[s] ?? g.pos[s] ?? 0}
              scoreTitle="Square"
              badge={<><GooseToken scarf={scarf(s)} />{!walk && g.stuck.includes(s) && <span>{place(s)}</span>}{!walk && g.resting.includes(s) && <span>rests</span>}</>}
            />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <div className="race-say">
        {last && <Dice values={last.dice} rolling={walk?.rolling} />}
        <div>
          <StatusLine>{status}</StatusLine>
          {!walk && g.step !== 'over' && <p>{result()}</p>}
        </div>
      </div>
      <RaceBoard art={GOOSE_ART} spots={GOOSE_SPOTS} info={GOOSE_INFO} walk={walk} tokens={g.order.map((s) => ({ seat: s, name: name(s), at: g.pos[s] ?? 0, node: <GooseToken scarf={scarf(s)} /> }))} />
      {live && (
        <ActionDock>
          <button type="button" className="btn primary-btn" disabled={!myTurn || !sendRules} onClick={() => sendRules?.({ type: 'spin' })}>
            {myTurn || walk || !g.turn ? 'Throw the dice' : `${name(g.turn)} throws next`}
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: who got how far. */
export function GooseStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.goose;
  if (g?.step !== 'over') return null;
  return <Standings ranked rows={[...g.order].sort((a, b) => (g.pos[b] ?? 0) - (g.pos[a] ?? 0)).map((s) => [s, seatName(snap, viewer, s), g.pos[s] ?? 0] as const)} />;
}
