'use client';
import type { SeatId } from '@cardtable/schema';
import type { ResultProps, ScreenProps } from '../games/registry';
import { MANSION_ART, MANSION_INFO, MANSION_SPOTS } from './mansionBoard';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Standings, StatusLine } from './party';
import { Dice, RaceBoard, useWalk } from './RaceBoard';
import { TurnClock } from './Rounds';

/** One counter per player, in turn order. */
const COLOURS = ['#1f4490', '#b3202c', '#1e7a3c', '#b9871c', '#5b3a86', '#37322b'] as const;

const Counter = ({ colour }: { colour: string }) => (
  <svg className="mh-counter" viewBox="-22 -22 44 44" aria-hidden="true">
    <circle r="20" fill={colour} stroke="#1d1a16" strokeWidth="2" />
    <circle r="15" fill="none" stroke="#fff" strokeWidth="2" />
  </svg>
);

/** The Mansion of Happiness (mansion pattern): throw the die; the counter hops every square, and each stop says what it did. */
export function Mansion({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const m = snap.rules?.mansion;
  const walk = useWalk(m?.last);
  if (!m) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const verb = (s: SeatId, you: string, they: string) => (s === viewer ? `You ${you}` : `${name(s)} ${they}`);
  const title = (n: number) => MANSION_INFO[n]?.title.replace(/^The /, 'the ') ?? `${n}`;
  const counter = (s: SeatId) => <Counter colour={COLOURS[m.seated.indexOf(s) % COLOURS.length]!} />;
  const live = snap.phase === 'playing';
  const myTurn = live && !walk && m.step === 'play' && m.turn === viewer;
  const { last } = m;

  /** What a piece did at one of its stops. */
  const stop = (i: number, l: number) => {
    const { seat, from, legs } = last!.moves[i]!;
    const { to, why } = legs[l]!;
    const at = legs[l - 1]?.to ?? from;
    switch (why) {
      case 'throw': return `${verb(seat, 'threw', 'threw')} ${last!.dice[0]}${MANSION_INFO[to] ? `: ${title(to)}` : ''}.`;
      case 'virtue': return `${title(at)}, a virtue: 6 further, to ${to}.`;
      case 'vice': return `${title(at)}, a vice: back to ${to || 'the start'}.`;
      case 'sent': return to > at ? `On to ${to}.` : `Back to ${title(to)}, ${to}.`;
      case 'crime': return `${title(at)}! Locked in ${title(to)}, ${to}.`;
      case 'guarded': return `Someone is locked in here: back to ${to || 'the start'}.`;
      case 'over': return `${last!.dice[0]} is too much: back to ${to}.`;
      case 'again': return 'Too much a second time: start the game again.';
      case 'swap': return `${verb(seat, 'give', 'gives')} up the place: back to ${to || 'the start'}.`;
      case 'freed': return `${verb(seat, 'are', 'is')} free, and must start the game again.`;
      case 'served': return `${verb(seat, 'have', 'has')} served the time: start the game again.`;
    }
  };
  /** The last throw in one line, for anyone who looked away. */
  const result = () => {
    const move = last?.moves[0];
    if (!move) return 'First to land on 67 wins. Tap a square marked i to see what it does.';
    const at = m.pos[move.seat] ?? 0;
    return `${verb(move.seat, 'threw', 'threw')} ${last!.dice[0]} and ${move.seat === viewer ? 'are' : 'is'} ${at ? `on ${at}` : 'back at the start'}.`;
  };
  const mine = m.locked[viewer];
  const winner = m.step === 'over' && snap.rules?.winners[0];
  const status = walk
    ? walk.rolling ? `${name(walk.seat)} threw the die…` : stop(walk.move, walk.leg)
    : m.step === 'over' ? (winner ? `${name(winner)} won the game!` : 'Game over')
    : myTurn ? 'Your turn: throw the die.'
    : mine !== undefined ? (mine ? `You are locked up: ${mine} more ${mine === 1 ? 'turn' : 'turns'} to miss, then you start again.` : 'You have missed your turns. Next time you start again.')
    : m.turn ? `Waiting for ${name(m.turn)} to throw…` : '';

  return (
    <div className={`table fb race mansion${walk ? ' walking' : ''}`}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Players and their squares">
          {m.order.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={(walk ? walk.seat : m.turn) === s} score={walk?.places[s] ?? m.pos[s] ?? 0} scoreTitle="Square" badge={<>{counter(s)}{!walk && s in m.locked && <span>locked up</span>}</>} />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <div className="race-say">
        {last && <Dice values={last.dice} rolling={walk?.rolling} />}
        <div>
          <StatusLine>{status}</StatusLine>
          {!walk && m.step !== 'over' && <p>{result()}</p>}
        </div>
      </div>
      <RaceBoard art={MANSION_ART} spots={MANSION_SPOTS} info={MANSION_INFO} walk={walk} tokens={m.order.map((s) => ({ seat: s, name: name(s), at: m.pos[s] ?? 0, node: counter(s) }))} />
      {live && (
        <ActionDock>
          <button type="button" className="btn primary-btn" disabled={!myTurn || !sendRules} onClick={() => sendRules?.({ type: 'spin' })}>
            {myTurn || walk || !m.turn ? 'Throw the die' : `${name(m.turn)} throws next`}
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: who got how far. */
export function MansionStandings({ snap, viewer }: ResultProps) {
  const m = snap.rules?.mansion;
  if (m?.step !== 'over') return null;
  return <Standings ranked rows={[...m.order].sort((a, b) => (m.pos[b] ?? 0) - (m.pos[a] ?? 0)).map((s) => [s, seatName(snap, viewer, s), m.pos[s] ?? 0] as const)} />;
}
