'use client';
import { KRIEG_CELLS, KRIEG_KINDS, KRIEG_MISSIONS, KRIEG_ORDERS, KRIEG_ROADS, KRIEG_TURNS, KRIEG_UNITS, type KriegGround, kriegGoals, kriegGround, kriegLate, kriegReach, kriegRoute } from '@cardtable/rules';
import type { KriegKind, KriegNews, KriegOrder, RulesView, SeatId } from '@cardtable/schema';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { KriegBlock, KriegMap, colOf, rowOf } from './KriegMap';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, StatusLine } from './party';
import { TurnClock } from './Rounds';

type Mine = NonNullable<RulesView['kriegMine']>[string];
type Side = 'blue' | 'red';
type Piece = { key: string; at: number; side: Side; kind: KriegKind | null; strength?: number; old?: boolean; held?: boolean; label: string };
const CELLS = Array.from({ length: KRIEG_CELLS }, (_, c) => c);

const ref = (c: number) => `${'ABCDEFG'[colOf(c)]}${rowOf(c) + 1}`;
const NAMES: Record<number, string> = { 36: 'Erlenau', 40: 'Lindhof', 59: 'Haselhof', 17: 'Rabenhof', 52: 'Fox Hill', 53: 'Fox Hill', 23: 'Crow Hill', 24: 'Crow Hill', 43: 'the west bridge', 33: 'the east bridge', 38: 'the ford' };
/** "the ford (D6)", or just "C9". */
const place = (c: number) => (NAMES[c] ? `${NAMES[c]} (${ref(c)})` : ref(c));
const GROUND: Record<KriegGround, { title: string; text: string }> = {
  open: { title: 'Open ground', text: 'Nothing to hide behind. Troops here are seen from 2 squares away.' },
  wood: { title: 'A wood', text: 'Ends the move, and guns can’t go in. Troops here are seen only from next door, and are harder to hit.' },
  hill: { title: 'A hill', text: 'From up here you see 3 squares. Troops here are harder to hit.' },
  village: { title: 'A village', text: 'Troops here are seen only from next door, and are harder to hit.' },
  bridge: { title: 'A bridge', text: 'The dry way over the river. The road runs across it.' },
  ford: { title: 'The ford', text: 'Shallow water: you can cross, but you stop here for the turn.' },
  river: { title: 'The river', text: 'Too deep. Cross at a bridge or the ford.' },
};
const ARMS: Record<KriegKind, string> = {
  infantry: 'Goes 1 square, 2 on a road. Fires at enemies next door.',
  cavalry: 'Goes 2 squares, 3 on a road. Doesn’t fire: charge by riding into the enemy’s square.',
  guns: 'Go 1 square, 2 on a road. Fire up to 3 squares, but only if they stay put. Never into a wood.',
  general: 'Goes 2 squares, 3 on a road. Never fights. Units more than 4 squares away get orders a turn late.',
};
const some = (k: KriegKind | null) => (k === null ? 'Someone' : { infantry: 'Infantry', cavalry: 'Cavalry', guns: 'Guns', general: 'The General' }[k]);
const spot = (c: number): CSSProperties => ({ ['--c' as string]: colOf(c), ['--r' as string]: rowOf(c) });

/** The map with blocks on it. Blocks sharing a square stand side by side. */
function Field({ pieces, marks = {}, arrows = [], onTap, children }: { pieces: readonly Piece[]; marks?: Record<number, string>; arrows?: readonly { from: number; to: number; kind: string }[]; onTap?: (c: number) => void; children?: ReactNode }) {
  const say = (c: number) => [place(c), GROUND[kriegGround(c)].title.toLowerCase(), ...pieces.filter((p) => p.at === c).map((p) => p.label), marks[c]?.includes('go') && 'can go here'].filter(Boolean).join(', ');
  const point = (c: number) => `${colOf(c) * 100 + 50} ${rowOf(c) * 100 + 50}`;
  return (
    <div className="kg-field">
      <KriegMap />
      <div className="kg-squares">
        {CELLS.map((c) => (onTap ? <button key={c} type="button" className={`kg-square ${marks[c] ?? ''}`} aria-label={say(c)} onClick={() => onTap(c)} /> : <span key={c} className={`kg-square ${marks[c] ?? ''}`} />))}
      </div>
      <svg className="kg-arrows" viewBox="0 0 700 1100" aria-hidden="true">
        <defs>
          <marker id="kg-tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" />
          </marker>
        </defs>
        {arrows.map((a, i) => (
          <path key={i} className={a.kind} d={`M${point(a.from)}L${point(a.to)}`} markerEnd="url(#kg-tip)" />
        ))}
      </svg>
      {pieces.map((p) => {
        const here = pieces.filter((x) => x.at === p.at);
        return (
          <span key={p.key} className={`kg-piece${here.length > 1 ? ` of${Math.min(here.length, 5)}` : ''}${p.old ? ' old' : ''}${p.held ? ' held' : ''}`} style={{ ...spot(p.at), ['--i' as string]: here.indexOf(p) }}>
            <KriegBlock side={p.side} kind={p.kind} strength={p.strength} />
          </span>
        );
      })}
      {children}
    </div>
  );
}

/** One line of the umpire's report, in plain words. */
function tell(n: KriegNews) {
  const me = KRIEG_UNITS[n.unit]!.name;
  const target = n.kind ? some(n.kind).toLowerCase() : 'someone';
  switch (n.what) {
    case 'blocked': return `${me} could not move: the way was full.`;
    case 'hit': return `${me} fired at ${target} at ${place(n.at!)}: a hit!`;
    case 'missed': return `${me} fired at ${target} at ${place(n.at!)} and missed.`;
    case 'struck': return `${me} came under fire and lost ${n.n} strength.`;
    case 'gone': return `${me} is gone. Last seen at ${place(n.at!)}.`;
    case 'won': return `Charge at ${place(n.at!)}: you won, ${n.dice!.join(' to ')}. The enemy falls back.`;
    case 'beaten': return `Charge at ${place(n.at!)}: you lost, ${n.dice!.join(' to ')}, and fall back.`;
    case 'tie': return `Charge at ${place(n.at!)}: ${n.dice!.join(' all, ').replace(/, \d+$/, '')}. Both sides lose 1 and fight on.`;
    case 'reached': return 'The enemy reached your General! All your orders this turn will be late.';
  }
}

export function Kriegsspiel({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const k = snap.rules?.krieg;
  const mine = snap.rules?.kriegMine?.[viewer];
  const [draft, setDraft] = useState<{ turn: number; orders: KriegOrder[] } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [looked, setLooked] = useState<number | null>(null);
  const [goals, setGoals] = useState(false);
  const turn = k?.turn;
  const report = useRef<HTMLElement>(null);
  // A new turn: put the unit down and bring the report into view (on a small phone the player is down at the map).
  useEffect(() => {
    setPicked(null);
    setLooked(null);
    // The mission is open to start with, then folds away for the map.
    setGoals(turn === 1);
    report.current?.closest('.krieg')?.scrollIntoView?.({ block: 'start' });
  }, [turn]);
  const square = mine && picked !== null ? mine.units[picked]?.at : looked;
  // The dock grows with the card: keep the tapped square clear of it.
  useEffect(() => {
    if (typeof square === 'number') document.querySelectorAll('.krieg .kg-square')[square]?.scrollIntoView?.({ block: 'nearest' });
  }, [square]);
  if (!k) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const red = k.order[1] === viewer;
  const [side, theirs]: [Side, Side] = red ? ['red', 'blue'] : ['blue', 'red'];
  const sent = k.sent.includes(viewer);
  const planning = live && !!mine && !!sendRules && k.step === 'orders' && !sent;
  const other = k.order.find((s) => s !== viewer);
  const orders = draft?.turn === k.turn ? draft.orders : (mine?.orders ?? []);
  const give = (next: KriegOrder[]) => {
    setDraft({ turn: k.turn, orders: next });
    sendRules?.({ type: 'orders', orders: next, send: false });
  };
  const units = (mine?.units ?? []).flatMap((u, i) => (u ? [{ ...u, i, ...KRIEG_UNITS[i]! }] : []));
  const unit = units.find((u) => u.i === picked);
  const reach = unit && planning ? kriegReach(unit.kind, unit.at) : null;
  const order = unit && orders.find((o) => o.unit === unit.i);
  const full = orders.length >= KRIEG_ORDERS && !order;
  const late = (i: number) => kriegLate(mine!.units, i, mine!.reached);
  const goalSquares = mine && goals ? kriegGoals(mine.mission, red) : [];

  const to = (dest: number) => {
    if (!unit || full) return;
    // Told to stay where it already is, with nowhere else to go: no order needed.
    const idle = dest === unit.at && unit.to === unit.at && unit.next === null;
    give([...orders.filter((o) => o.unit !== unit.i), ...(idle ? [] : [{ unit: unit.i, to: dest }])]);
    setPicked(null);
  };
  const tap = (c: number) => {
    const here = units.filter((u) => u.at === c);
    if (unit && planning && c !== unit.at && !full && kriegRoute(unit.kind, unit.at, c)) return (setLooked(null), to(c));
    // Its own square again: the next block standing there, if any.
    const next = here[(here.findIndex((u) => u.i === picked) + 1) % (here.length || 1)];
    setPicked(next && next.i !== picked ? next.i : null);
    setLooked(next ? null : c);
  };

  const marks: Record<number, string> = {};
  const mark = (c: number, m: string) => (marks[c] = `${marks[c] ?? ''} ${m}`);
  for (const c of goalSquares) mark(c, 'goal');
  if (reach && !full) for (const c of reach.keys()) mark(c, mine!.foes.some((f) => f.at === c && !f.age) ? 'go charge' : 'go');
  if (looked !== null) mark(looked, 'looked');
  const pieces: Piece[] = [
    ...units.map((u) => ({ key: `u${u.i}`, at: u.at, side, kind: u.kind, strength: u.strength, held: u.i === picked, label: `your ${u.name}` })),
    ...(mine?.foes ?? []).map((f, i) => ({ key: `f${i}`, at: f.at, side: theirs, kind: f.kind, old: f.age > 0, label: `${f.age ? 'last seen here: ' : ''}enemy, ${some(f.kind).toLowerCase()}` })),
  ];
  const arrows = units.flatMap((u) => {
    const o = orders.find((x) => x.unit === u.i);
    const dest = o?.to ?? u.next ?? u.to;
    return dest === u.at ? [] : [{ from: u.at, to: dest, kind: o ? 'new' : 'kept' }];
  });

  const status =
    k.step === 'over' ? 'The battle is over.'
    : !mine ? (k.step === 'deal' ? 'The armies are taking their places…' : 'Both commanders are writing their orders…')
    : sent || k.step === 'rolling' ? `Orders sent. Waiting for ${other ? name(other) : 'the other side'}…`
    : unit && full ? 'You have given all three orders. Take one back to change it.'
    : unit ? `Tap where ${unit.name} should go. Marked squares: there this turn.`
    : orders.length >= KRIEG_ORDERS ? 'Three orders given. Send them.'
    : orders.length ? 'Tap another unit, or send your orders.'
    : 'Tap one of your units to give it an order.';

  const waiting = (mine?.news ?? []).filter((n) => n.what === 'late').map((n) => KRIEG_UNITS[n.unit]!.name);
  const foe = mine?.foes.find((f) => f.at === looked);
  const dest = unit && (order?.to ?? unit.next ?? unit.to);
  const mission = mine && KRIEG_MISSIONS[mine.mission]!;
  return (
    <div className="table fb krieg">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label="Commanders">
          {k.order.map((s, i) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} badge={<span className={`kg-side ${i ? 'red' : 'blue'}`}>{i ? 'Red' : 'Blue'}</span>} done={k.step === 'orders' && k.sent.includes(s) && 'orders sent'} />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <div className="kg-head">
        {mission && (
          <div className="kg-mission">
            <strong>Secret mission: {mission.title}</strong>
            <button type="button" className="btn small" aria-expanded={goals} onClick={() => setGoals(!goals)}>
              {goals ? 'Hide' : 'Show on the map'}
            </button>
            {goals && <p>{mission.text}</p>}
          </div>
        )}
        {mine && (k.turn > 1 ? (
          <section className="kg-report" ref={report} aria-live="polite">
            <h2>The umpire’s report</h2>
            <ul>
              {mine.news.filter((n) => n.what !== 'late').map((n, i) => <li key={i}>{tell(n)}</li>)}
              {mine.foes.filter((f) => !f.age).map((f, i) => <li key={`f${i}`}>{f.kind ? `${some(f.kind)} in sight at ${place(f.at)}.` : `Dust at ${place(f.at)}: someone is there.`}</li>)}
              {!mine.news.some((n) => n.what !== 'late') && !mine.foes.some((f) => !f.age) && <li>All quiet. No enemy in sight.</li>}
              {waiting.length > 0 && <li>Orders arrive next turn for {waiting.join(', ')}.</li>}
            </ul>
          </section>
        ) : (
          <section className="kg-report">
            <p>
              <strong>You are {red ? 'Red, along the top edge' : 'Blue, along the bottom edge'}.</strong> Tap a block to see what it is. Dots are its strength.
            </p>
          </section>
        ))}
      </div>
      <Field pieces={pieces} marks={marks} arrows={arrows} onTap={tap} />
      <ActionDock>
        <p className="kg-turn">Turn {Math.min(k.turn, KRIEG_TURNS)} of {KRIEG_TURNS}</p>
        <StatusLine>{status}</StatusLine>
        {(unit || looked !== null) && <section className="kg-card" aria-live="polite">
          {unit ? (
            <>
              <h2>
                <KriegBlock side={side} kind={unit.kind} strength={unit.strength} /> {unit.name}
                {unit.kind !== 'general' && <small>strength {unit.strength} of {KRIEG_KINDS[unit.kind].strength}</small>}
              </h2>
              <p>{ARMS[unit.kind]}</p>
              {dest !== undefined && dest !== unit.at && <p><strong>Going to {place(dest)}.</strong>{(kriegRoute(unit.kind, unit.at, dest)?.turns ?? 1) > 1 && ` That takes ${kriegRoute(unit.kind, unit.at, dest)!.turns} turns.`}</p>}
              {planning && unit.i !== 8 && late(unit.i) && <p>{mine!.reached ? 'The enemy got to your General' : 'Far from your General'}: a new order arrives next turn.</p>}
              {planning && (
                <div className="kg-acts">
                  {order ? (
                    <button type="button" className="btn small" onClick={() => give(orders.filter((o) => o.unit !== unit.i))}>Take this order back</button>
                  ) : dest !== unit.at && !full && (
                    <button type="button" className="btn small" onClick={() => to(unit.at)}>Stay here instead</button>
                  )}
                  <button type="button" className="btn small" onClick={() => setPicked(null)}>Close</button>
                </div>
              )}
            </>
          ) : looked !== null ? (
            <>
              <h2>{NAMES[looked] ? `${place(looked)}`.replace(/^the/, 'The') : `${GROUND[kriegGround(looked)].title} (${ref(looked)})`}</h2>
              {foe && <p><strong>{foe.age ? `${some(foe.kind)}, seen here ${foe.age === 1 ? 'last turn' : 'two turns ago'}.` : foe.kind ? `Enemy ${some(foe.kind).toLowerCase().replace('the general', 'General')}.` : 'Someone is here, too far off to say who.'}</strong></p>}
              <p>{GROUND[kriegGround(looked)].text}{KRIEG_ROADS.has(looked) && kriegGround(looked) !== 'bridge' && ' A road runs through: troops that stay on it go 1 square further.'}</p>
            </>
          ) : null}
        </section>}
        {planning && !unit && orders.length > 0 && (
          <ul className="kg-orders" aria-label="Your orders">
            {orders.map((o) => (
              <li key={o.unit}>
                <button type="button" className="btn small" aria-label={`Take back: ${KRIEG_UNITS[o.unit]!.name} to ${ref(o.to)}`} onClick={() => give(orders.filter((x) => x !== o))}>
                  {KRIEG_UNITS[o.unit]!.name} → {ref(o.to)} ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {live && mine && !unit && (
          <button type="button" className="btn primary-btn" disabled={!planning} onClick={() => sendRules!({ type: 'orders', orders, send: true })}>
            {!planning ? 'Orders sent' : orders.length ? `Send orders (${orders.length} of ${KRIEG_ORDERS})` : 'Send no new orders'}
          </button>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: both missions, and the whole battle again with both armies in view. */
export function KriegResult({ snap, viewer }: ResultProps) {
  const k = snap.rules?.krieg;
  const [n, setN] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = (k?.result?.frames.length ?? 1) - 1;
  useEffect(() => {
    if (!playing) return;
    if (n >= last) return setPlaying(false);
    const t = setTimeout(() => setN(n + 1), 1300);
    return () => clearTimeout(t);
  }, [playing, n, last]);
  if (!k?.result) return null;
  const { missions, done, frames } = k.result;
  const f = frames[n]!;
  const pieces: Piece[] = k.order.flatMap((s, side) => f.units[s]!.flatMap((u, i) => (u ? [{ key: `${s}${i}`, at: u.at, side: side ? ('red' as const) : ('blue' as const), kind: KRIEG_UNITS[i]!.kind, strength: u.strength, label: KRIEG_UNITS[i]!.name }] : [])));
  return (
    <div className="kg-result">
      <ul className="kg-missions">
        {k.order.map((s, i) => (
          <li key={s}>
            <span className={`kg-side ${i ? 'red' : 'blue'}`}>{i ? 'Red' : 'Blue'}</span>
            <p>
              <strong>{seatName(snap, viewer, s)}: {KRIEG_MISSIONS[missions[s]!]!.title}. {done.includes(s) ? 'Done ✓' : 'Not done'}</strong>
              <br />
              {KRIEG_MISSIONS[missions[s]!]!.text}
            </p>
          </li>
        ))}
      </ul>
      <h2>The whole battle</h2>
      <div className="kg-player">
        <button type="button" className="btn" disabled={!n} onClick={() => (setPlaying(false), setN(n - 1))}>Back</button>
        <button type="button" className="btn primary-btn" onClick={() => (n >= last && setN(0), setPlaying(!playing))}>{playing ? 'Pause' : 'Play it back'}</button>
        <button type="button" className="btn" disabled={n >= last} onClick={() => (setPlaying(false), setN(n + 1))}>Next</button>
      </div>
      <p className="kg-when" aria-live="polite">{n ? `After turn ${n} of ${last}` : 'Before the battle'}{f.shots.length > 0 && ` · ${f.shots.length} ${f.shots.length === 1 ? 'shot' : 'shots'}, ${f.shots.filter((x) => x.hit).length} hit`}{f.charges.length > 0 && ` · ${f.charges.length} ${f.charges.length === 1 ? 'charge' : 'charges'}`}</p>
      <Field pieces={pieces} arrows={f.shots.map((x) => ({ from: x.from, to: x.at, kind: x.hit ? 'shot hit' : 'shot' }))}>
        {f.charges.map((c) => <span key={c.at} className="kg-clash" style={spot(c.at)} aria-hidden="true">⚔</span>)}
      </Field>
    </div>
  );
}
