'use client';
import type { BattleShip, RulesView, SeatId } from '@cardtable/schema';
import { BATTLE_SHIPS, BATTLE_SIZE, fleetProblem, shipCells } from '@cardtable/rules';
import { type ReactNode, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, StatusLine } from './party';
import { TurnClock } from './Rounds';

type Sea = NonNullable<RulesView['battle']>['seas'][string];
const CELLS = Array.from({ length: BATTLE_SIZE ** 2 }, (_, i) => i);
/** "B7": the row's letter, then the column. */
const square = (c: number) => `${'ABCDEFGHIJ'[Math.floor(c / BATTLE_SIZE)]}${(c % BATTLE_SIZE) + 1}`;
const list = (xs: string[]) => xs.join(' and ');

/** `s` moved back onto the board if it runs off it. */
function fit({ at, down }: BattleShip, i: number): BattleShip {
  const last = BATTLE_SIZE - BATTLE_SHIPS[i]!.length;
  const [row, col] = [Math.floor(at / BATTLE_SIZE), at % BATTLE_SIZE];
  return { at: (down ? Math.min(row, last) : row) * BATTLE_SIZE + (down ? col : Math.min(col, last)), down };
}

/** A random legal fleet to start from (only a suggestion: the player sends it, and the rules check it). */
export function randomFleet(): BattleShip[] {
  for (;;) {
    const ships = BATTLE_SHIPS.map((_, i) => fit({ at: Math.floor(Math.random() * CELLS.length), down: Math.random() < 0.5 }, i));
    if (!fleetProblem(ships)) return ships;
  }
}

/** A 10×10 sea. `onTap` makes the open squares buttons. */
function Board({ label, small, ships = [], shots = [], picked = [], held, bad, last = [], onTap }: {
  label: string;
  small?: boolean;
  /** Ships to draw, with their number. */
  ships?: readonly (BattleShip & { ship: number })[];
  shots?: Sea['shots'];
  picked?: readonly number[];
  /** The ship being moved. */
  held?: number | null;
  /** Squares where ships overlap. */
  bad?: ReadonlySet<number>;
  /** The latest shots. */
  last?: readonly number[];
  onTap?: ((cell: number) => void) | false;
}) {
  const at = new Map(ships.flatMap((s) => shipCells(s, s.ship)!.map((c, k, all) => [c, `ship ${s.down ? 'down' : 'across'}${k ? '' : ' bow'}${k === all.length - 1 ? ' stern' : ''}${held === s.ship ? ' held' : ''}`] as const)));
  const hits = new Map(shots.map((s) => [s.cell, s.hit]));
  return (
    <div className={`sb-board${small ? ' small' : ''}`} role="group" aria-label={label}>
      {CELLS.map((c) => {
        const hit = hits.get(c);
        const cls = `sb-cell ${at.get(c) ?? ''}${hit === undefined ? '' : hit ? ' hit' : ' miss'}${picked.includes(c) ? ' aim' : ''}${bad?.has(c) ? ' bad' : ''}${last.includes(c) ? ' last' : ''}`;
        const said = `${square(c)}${hit === undefined ? '' : hit ? ': hit' : ': miss'}${at.has(c) ? ', ship' : ''}`;
        return onTap && hit === undefined ? (
          <button key={c} type="button" className={cls} aria-label={said} aria-pressed={picked.includes(c)} onClick={() => onTap(c)} />
        ) : (
          <span key={c} className={cls} role="img" aria-label={said} />
        );
      })}
    </div>
  );
}

/** The five ships; the sunk ones are crossed out. */
const Fleet = ({ sunk, held, onPick }: { sunk: readonly number[]; held?: number | null; onPick?: (i: number) => void }) => (
  <ul className="sb-fleet" aria-label="Ships">
    {BATTLE_SHIPS.map((s, i) => {
      const bar = (
        <>
          <span className="sb-bar" aria-hidden="true">{'■'.repeat(s.length)}</span> {s.name}
        </>
      );
      return (
        <li key={s.name} className={sunk.includes(i) ? 'sunk' : ''}>
          {onPick ? (
            <button type="button" className={`btn small${held === i ? ' primary-btn' : ''}`} aria-pressed={held === i} onClick={() => onPick(i)}>
              {bar}
            </button>
          ) : (
            <span>
              {bar}
              {sunk.includes(i) && <span className="sr-only"> (sunk)</span>}
            </span>
          )}
        </li>
      );
    })}
  </ul>
);

const numbered = (ships: readonly BattleShip[]) => ships.map((s, ship) => ({ ...s, ship }));

/** Placing the fleet: starts from a random legal one, so a player in a hurry only taps Ready. */
function Place({ saved, waiting, onReady }: { saved: BattleShip[] | undefined; waiting: string; onReady: (ships: BattleShip[]) => void }) {
  const [ships, setShips] = useState<BattleShip[]>(() => saved ?? randomFleet());
  const [held, setHeld] = useState<number | null>(null);
  const [editing, setEditing] = useState(!saved);
  const change = (i: number, s: BattleShip) => setShips(ships.map((x, k) => (k === i ? fit(s, i) : x)));
  const all = ships.flatMap((s, i) => shipCells(s, i)!);
  const bad = new Set(all.filter((c, i) => all.indexOf(c) !== i));
  if (!editing)
    return (
      <>
        <StatusLine>Your ships are set. Waiting for {waiting} to place theirs…</StatusLine>
        <Board label="Your sea" ships={numbered(ships)} />
        <ActionDock>
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            Move ships
          </button>
        </ActionDock>
      </>
    );
  return (
    <>
      <StatusLine>{bad.size ? 'Two ships overlap. Move one of them.' : held === null ? 'Hide your ships. Tap a ship to move it, or tap Ready.' : `Tap where the ${BATTLE_SHIPS[held]!.name} should start.`}</StatusLine>
      <Board
        label="Your sea"
        ships={numbered(ships)}
        held={held}
        bad={bad}
        onTap={(c) => {
          const on = ships.findIndex((s, i) => i !== held && shipCells(s, i)!.includes(c));
          if (held === null || on >= 0) return setHeld(on >= 0 ? on : null);
          change(held, { ...ships[held]!, at: c });
        }}
      />
      <Fleet sunk={[]} held={held} onPick={(i) => setHeld(held === i ? null : i)} />
      <div className="sb-tools">
        <button type="button" className="btn" disabled={held === null} onClick={() => change(held!, { ...ships[held!]!, down: !ships[held!]!.down })}>
          Turn it
        </button>
        <button type="button" className="btn" onClick={() => (setShips(randomFleet()), setHeld(null))}>
          Shuffle
        </button>
      </div>
      <ActionDock>
        <button type="button" className="btn primary-btn" disabled={bad.size > 0} onClick={() => (onReady(ships), setHeld(null), setEditing(false))}>
          Ready
        </button>
      </ActionDock>
    </>
  );
}

/** Taking aim: pick the squares, then Fire, so a slip of the thumb costs nothing. */
function Aim({ sea, need, who, last, onFire }: { sea: Sea; need: number; who: string; last: readonly number[]; onFire: (cells: number[]) => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const tap = (c: number) => setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : need === 1 ? [c] : [...picked, c].slice(-need));
  return (
    <>
      <Board label={`${who} sea`} shots={sea.shots} ships={sea.sunk} picked={picked} last={last} onTap={tap} />
      <ActionDock>
        <button type="button" className="btn primary-btn" disabled={picked.length !== need} onClick={() => onFire(picked)}>
          {picked.length === need ? `Fire at ${picked.map(square).join(', ')}` : need === 1 ? 'Pick a square' : `Pick ${need - picked.length} more`}
        </button>
      </ActionDock>
    </>
  );
}

/** Sea Battle (battle pattern): place your ships, then fire at the other sea. Your own fleet never leaves your phone's view. */
export function SeaBattle({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const b = snap.rules?.battle;
  if (!b) return null;
  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const playing = b.order.includes(viewer);
  const me = playing ? viewer : b.order[0]!;
  const foe = b.order.find((s) => s !== me);
  const [mine, theirs] = [b.seas[me], foe ? b.seas[foe] : undefined];
  if (!mine || !theirs || !foe) return null;
  const whose = (s: SeatId) => (s === viewer ? 'Your' : `${name(s)}’s`);
  const myTurn = live && b.step === 'fire' && b.turn === viewer;
  const fleet = snap.rules?.fleets?.[viewer] ?? mine.fleet;
  const l = b.last;
  const told = l && `${name(l.seat)} fired at ${l.cells.map(square).join(', ')}: ${l.cells.length === 1 ? (l.hits ? 'hit' : 'miss') : `${l.hits} hit${l.hits === 1 ? '' : 's'}`}${l.sunk.length ? `. ${list(l.sunk.map((i) => BATTLE_SHIPS[i]!.name))} sunk!` : '.'}`;
  let body: ReactNode;
  if (b.step === 'place' && playing) body = <Place saved={fleet} waiting={name(foe)} onReady={(ships) => send({ type: 'fleet', ships })} />;
  else if (b.step === 'place') body = <StatusLine>Both players are hiding their ships…</StatusLine>;
  else
    body = (
      <>
        <StatusLine>
          {b.step === 'over' ? 'Game over' : myTurn ? `Your turn: ${b.shots === 1 ? 'pick a square' : `pick ${b.shots} squares`} on ${name(foe)}’s sea.` : `${name(b.turn!)} ${b.turn === viewer ? 'are' : 'is'} taking aim…`}
        </StatusLine>
        {told && <p className="sb-told" aria-live="polite">{told}</p>}
        <h2 className="sb-title">{whose(foe)} sea</h2>
        {myTurn ? (
          <Aim key={b.turns} sea={theirs} need={b.shots} who={whose(foe)} last={l?.seat === viewer ? l.cells : []} onFire={(cells) => send({ type: 'fire', cells })} />
        ) : (
          <Board label={`${whose(foe)} sea`} shots={theirs.shots} ships={theirs.fleet ? numbered(theirs.fleet) : theirs.sunk} last={l?.seat === me ? l.cells : []} />
        )}
        <Fleet sunk={theirs.sunk.map((s) => s.ship)} />
        <h2 className="sb-title">{whose(me)} sea</h2>
        <Board small label={`${whose(me)} sea`} shots={mine.shots} ships={fleet ? numbered(fleet) : mine.sunk} last={l?.seat === foe ? l.cells : []} />
      </>
    );
  return (
    <div className="table fb sea">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <ul className="fb-scores" aria-label="Ships afloat">
          {b.order.map((s) => (
            <PlayerChip key={s} name={name(s)} me={s === viewer} lead={b.turn === s} score={b.seas[s]!.afloat} scoreTitle="Ships afloat" done={b.step === 'place' && b.ready.includes(s) && 'ready'} />
          ))}
        </ul>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      {body}
    </div>
  );
}

/** Game over: both seas, every ship shown. */
export function SeaBattleResult({ snap, viewer }: ResultProps) {
  const b = snap.rules?.battle;
  if (b?.step !== 'over') return null;
  return (
    <div className="sb-result">
      {b.order.map((s) => (
        <div key={s}>
          <p>
            {seatName(snap, viewer, s)}: {b.seas[s]!.afloat} afloat
          </p>
          <Board small label={`${seatName(snap, viewer, s)}: sea`} shots={b.seas[s]!.shots} ships={numbered(b.seas[s]!.fleet ?? [])} />
        </div>
      ))}
    </div>
  );
}
