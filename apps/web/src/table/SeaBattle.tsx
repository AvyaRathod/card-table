'use client';
import type { BattleShip, RulesView, SeatId } from '@cardtable/schema';
import { BATTLE_SHIPS, BATTLE_SIZE, fleetProblem, shipArea, shipCells } from '@cardtable/rules';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, StatusLine } from './party';
import { TurnClock } from './Rounds';
import { Missile, Ship } from './SeaShips';
import { missileSound, saveSound, soundOn, unlockAudio } from './sound';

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

/** Seconds a missile is in the air, and between the missiles of one salvo. The marks it leaves appear as it lands. */
const FLIGHT = 0.65;
const GAP = 0.14;
/** The latest shots, to play out on the sea they hit: `n` tells one salvo from the next. */
type Strike = { n: number; cells: readonly number[]; sunk: readonly number[]; from: 'below' | 'above' };
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A 10×10 sea. `onTap` makes the open squares buttons. */
function Board({ label, small, ships = [], shots = [], picked = [], held, bad, last = [], strike, onTap }: {
  label: string;
  small?: boolean;
  /** Ships to draw, with their number. */
  ships?: readonly (BattleShip & { ship: number })[];
  shots?: Sea['shots'];
  picked?: readonly number[];
  /** The ship being moved. */
  held?: number | null;
  /** Squares where ships overlap or touch. */
  bad?: ReadonlySet<number>;
  /** The latest shots. */
  last?: readonly number[];
  strike?: Strike | false;
  onTap?: ((cell: number) => void) | false;
}) {
  const at = new Set(ships.flatMap((s) => shipCells(s, s.ship)!));
  const hits = new Map(shots.map((s) => [s.cell, s.hit]));
  const lands = (i: number) => FLIGHT + i * GAP;
  const end = strike ? lands(strike.cells.length - 1) : 0;
  const cleared = new Set(strike ? ships.filter((s) => strike.sunk.includes(s.ship)).flatMap((s) => shipArea(s, s.ship)) : []);
  // The big seas have a row and a column of labels before the squares.
  const o = small ? 1 : 2;
  const place = (c: number, w = 1, h = 1) => ({ gridArea: `${Math.floor(c / BATTLE_SIZE) + o} / ${(c % BATTLE_SIZE) + o} / span ${h} / span ${w}` });
  return (
    <div className={`sb-board${small ? ' small' : ''}`} role="group" aria-label={label}>
      {!small &&
        CELLS.slice(0, BATTLE_SIZE).map((i) => (
          <Fragment key={i}>
            <span className="sb-axis" aria-hidden="true" style={{ gridArea: `1 / ${i + o}` }}>
              {i + 1}
            </span>
            <span className="sb-axis" aria-hidden="true" style={{ gridArea: `${i + o} / 1` }}>
              {'ABCDEFGHIJ'[i]}
            </span>
          </Fragment>
        ))}
      {CELLS.map((c) => {
        const hit = hits.get(c);
        const shot = strike ? strike.cells.indexOf(c) : -1;
        const delay = shot >= 0 ? lands(shot) : cleared.has(c) && hit === false ? end + 0.3 : null;
        const cls = `sb-cell${at.has(c) ? ' ship' : ''}${hit === undefined ? '' : hit ? ' hit' : ' miss'}${picked.includes(c) ? ' aim' : ''}${bad?.has(c) ? ' bad' : ''}${last.includes(c) ? ' last' : ''}${delay === null ? '' : ' fresh'}`;
        const said = `${square(c)}${hit === undefined ? '' : hit ? ': hit' : ': miss'}${at.has(c) ? ', ship' : ''}`;
        const style = { ...place(c), ...(delay === null ? {} : { ['--at' as string]: `${delay}s` }) };
        return onTap && hit === undefined ? (
          <button key={c} type="button" className={cls} style={style} aria-label={said} aria-pressed={picked.includes(c)} onClick={() => onTap(c)} />
        ) : (
          <span key={c} className={cls} style={style} role="img" aria-label={said} />
        );
      })}
      {ships.map((s) => {
        const { length } = BATTLE_SHIPS[s.ship]!;
        const sunk = shipCells(s, s.ship)!.every((c) => hits.get(c));
        const fresh = strike && strike.sunk.includes(s.ship);
        return (
          <Ship key={s.ship} ship={s.ship} down={s.down} className={`${held === s.ship ? ' held' : ''}${sunk ? ' sunk' : ''}${fresh ? ' fresh' : ''}`} style={{ ...place(s.at, s.down ? 1 : length, s.down ? length : 1), ...(fresh ? { ['--at' as string]: `${end}s` } : {}) }} />
        );
      })}
      {strike &&
        strike.cells.map((c, i) => (
          <span key={`${strike.n}:${c}`} className={`sb-strike ${strike.from}${hits.get(c) ? ' boom' : ''}`} aria-hidden="true" style={{ ...place(c), ['--in' as string]: `${i * GAP}s`, ['--at' as string]: `${lands(i)}s` }}>
            <Missile />
            <i />
            <i />
          </span>
        ))}
    </div>
  );
}

/** The five ships; the sunk ones are crossed out. */
const Fleet = ({ sunk, held, onPick }: { sunk: readonly number[]; held?: number | null; onPick?: (i: number) => void }) => (
  <ul className="sb-fleet" aria-label="Ships">
    {BATTLE_SHIPS.map((s, i) => {
      const bar = (
        <>
          <Ship ship={i} style={{ width: s.length * 13, height: 13 }} /> {s.name}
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
  // A ship is in a bad place when another one is on it or right next to it.
  const bad = new Set(ships.flatMap((s, i) => (ships.some((x, k) => k !== i && shipArea(x, k).some((c) => shipCells(s, i)!.includes(c))) ? shipCells(s, i)! : [])));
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
      <StatusLine>{bad.size ? 'Ships can’t touch, not even at a corner. Move one of the red ones.' : held === null ? 'Hide your ships. Tap a ship to move it, or tap Ready.' : `Tap where the ${BATTLE_SHIPS[held]!.name} should start.`}</StatusLine>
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

/** Their sea. On your turn, pick the squares, then Fire, so a slip of the thumb costs nothing. */
function Target({ turn, need, onFire, ...sea }: { turn: number; need: number; onFire: ((cells: number[]) => void) | false } & Omit<Parameters<typeof Board>[0], 'picked' | 'onTap'>) {
  const [aim, setAim] = useState<{ turn: number; cells: number[] }>({ turn, cells: [] });
  const picked = onFire && aim.turn === turn ? aim.cells : []; // a new turn starts with nothing picked
  const tap = (c: number) => setAim({ turn, cells: picked.includes(c) ? picked.filter((x) => x !== c) : need === 1 ? [c] : [...picked, c].slice(-need) });
  return (
    <>
      <Board {...sea} picked={picked} onTap={onFire && tap} />
      {onFire && (
        <ActionDock>
          <button type="button" className="btn primary-btn" disabled={picked.length !== need} onClick={() => onFire(picked)}>
            {picked.length === need ? `Fire at ${picked.map(square).join(', ')}` : need === 1 ? 'Pick a square' : `Pick ${need - picked.length} more`}
          </button>
        </ActionDock>
      )}
    </>
  );
}

/** Sea Battle (battle pattern): place your ships, then fire at the other sea. Your own fleet never leaves your phone's view. */
export function SeaBattle({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const b = snap.rules?.battle;
  const [sound, setSound] = useState(true);
  useEffect(() => {
    setSound(soundOn());
    addEventListener('pointerdown', unlockAudio);
    return () => removeEventListener('pointerdown', unlockAudio);
  }, []);
  // Every shot adds squares to a sea, so their count names the latest salvo. The one already there on arrival is not replayed.
  const n = b ? Object.values(b.seas).reduce((t, s) => t + s.shots.length, 0) : 0;
  const seen = useRef(n);
  const heard = useRef(n);
  useEffect(() => {
    if (heard.current === n) return;
    heard.current = n;
    if (n && b?.last && soundOn()) missileSound(b.last.sunk.length ? 'sunk' : b.last.hits ? 'hit' : 'miss', calm() ? 0 : FLIGHT);
  }, [n]);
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
  const told = l && `${name(l.seat)} fired at ${l.cells.map(square).join(', ')}: ${l.cells.length === 1 ? (l.hits ? 'hit' : 'miss') : `${l.hits} hit${l.hits === 1 ? '' : 's'}`}${l.sunk.length ? `. ${list(l.sunk.map((i) => BATTLE_SHIPS[i]!.name))} sunk!` : '.'}${b.step === 'fire' && !b.salvo && l.hits && b.turn === l.seat ? (l.seat === viewer ? ' Fire again!' : ' They fire again.') : ''}`;
  const strikeOn = (s: SeatId): Strike | false => !!l && l.seat !== s && n !== seen.current && !calm() && { n, cells: l.cells, sunk: l.sunk, from: s === me ? 'above' : 'below' };
  let body: ReactNode;
  if (b.step === 'place' && playing) body = <Place saved={fleet} waiting={name(foe)} onReady={(ships) => send({ type: 'fleet', ships })} />;
  else if (b.step === 'place') body = <StatusLine>Both players are hiding their ships…</StatusLine>;
  else
    body = (
      <>
        <StatusLine>
          {b.step === 'over' ? 'Game over' : myTurn ? `Your turn: ${b.shots === 1 ? 'pick a square' : `pick ${b.shots} squares`} on ${name(foe)}’s sea.` : `${name(b.turn!)} ${b.turn === viewer ? 'are' : 'is'} taking aim…`}
        </StatusLine>
        <p className="sb-told" aria-live="polite">
          {told && (
            <span key={n} className={n !== seen.current ? 'fresh' : ''} style={{ ['--at' as string]: `${FLIGHT + (l!.cells.length - 1) * GAP}s` }}>
              {told}
            </span>
          )}
        </p>
        <h2 className="sb-title">{whose(foe)} sea · {theirs.afloat} afloat</h2>
        <Target turn={b.turns} need={b.shots} onFire={myTurn && ((cells) => send({ type: 'fire', cells }))} label={`${whose(foe)} sea`} shots={theirs.shots} ships={theirs.fleet ? numbered(theirs.fleet) : theirs.sunk} last={l?.seat === me ? l.cells : []} strike={strikeOn(foe)} />
        <Fleet sunk={theirs.sunk.map((s) => s.ship)} />
        <h2 className="sb-title">{whose(me)} sea</h2>
        <Board small label={`${whose(me)} sea`} shots={mine.shots} ships={fleet ? numbered(fleet) : mine.sunk} last={l?.seat === foe ? l.cells : []} strike={strikeOn(me)} />
      </>
    );
  return (
    <div className="table fb sea">
      <PartyTop
        def={snap.def}
        hostMenu={hostMenu}
        extra={
          <button type="button" className="btn icon-btn" aria-pressed={sound} aria-label="Sound" title={sound ? 'Sound on' : 'Sound off'} onClick={() => (saveSound(!sound), setSound(!sound))}>
            {sound ? '🔊' : '🔇'}
          </button>
        }
      >
        <PlayerStrip label="Ships afloat">
          {b.order.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={b.turn === s} score={b.seas[s]!.afloat} scoreTitle="Ships afloat" done={b.step === 'place' && b.ready.includes(s) && 'ready'} />
          ))}
        </PlayerStrip>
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
