'use client';
import type { CardId, GameDef, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { REDRAWS } from '@cardtable/rules';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cardText } from './FillBlank';
import { hueOf, initials, isVisible, seatName } from './model';
import { RulesSheet } from './Rules';

/** Truth or Dare (the spin pattern) gets this screen instead of the card table. */
export const isTruthOrDare = (def: GameDef) => typeof def.turn === 'object' && def.turn.pattern === 'spin';

/** How long the bottle spins; results show when it stops. */
export const SPIN_MS = 2600;

/** A glass bottle, neck up (thin end = neck, thick end = base). */
export function Bottle({ className = '' }: { className?: string }) {
  return (
    <svg className={`bottle ${className}`} viewBox="0 0 40 120" aria-hidden="true">
      <defs>
        <linearGradient id="glass" x1="0" x2="1">
          <stop offset="0" stopColor="#0d5c3a" />
          <stop offset="0.35" stopColor="#3fbf7f" />
          <stop offset="1" stopColor="#0a4a2e" />
        </linearGradient>
      </defs>
      <rect x="15" y="2" width="10" height="7" rx="2" fill="#d9b765" />
      <path d="M16 9h8v26c0 6 10 10 10 20v57a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6V55c0-10 10-14 10-20z" fill="url(#glass)" stroke="rgba(0,0,0,.35)" />
      <rect x="9" y="62" width="22" height="26" rx="3" fill="#f4efe0" opacity="0.9" />
      <path d="M11 58v50" stroke="rgba(255,255,255,.45)" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** The bottle's rotation: from wherever it is, 3 full turns plus whatever lands the neck on `angle`. */
const landOn = (from: number, angle: number) => from - (from % 360) + 3 * 360 + (((angle % 360) + 360) % 360);

/**
 * Truth or Dare: players around a circle, the bottle in the middle (neck = asks, base = answers). One clear action at
 * a time in the thumb dock: Spin, Truth/Dare (answerer), Ask (asker, from 5 secret options), Done (asker) or Pass.
 * `local` = one phone passed around: every role acts from this screen.
 */
export function TruthOrDare({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const t = snap.rules?.spin;
  const [rules, setRules] = useState(false);
  const [sel, setSel] = useState<CardId | null>(null);
  // Rotation and which spin it shows; results stay hidden until the bottle stops.
  const [rot, setRot] = useState(() => t?.angle ?? 0);
  const [landed, setLanded] = useState(t?.spins ?? 0);
  const shown = useRef(t?.spins ?? 0);
  useEffect(() => {
    if (!t || t.spins === shown.current) return;
    shown.current = t.spins;
    setRot((r) => landOn(r, t.angle));
    const id = setTimeout(() => setLanded(t.spins), typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SPIN_MS);
    return () => clearTimeout(id);
  }, [t?.spins, t?.angle]);
  useEffect(() => setSel(null), [t?.step, t?.redraws]);
  if (!t) return null;

  const def = snap.def;
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator');
  const n = players.length;
  const name = (s: SeatId | null) => seatName(snap, viewer, s);
  const spinning = t.step === 'spinning' || t.spins !== landed;
  const step = spinning ? 'spinning' : t.step;
  const gm = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const asker = t.asker === viewer;
  const answerer = t.answerer === viewer;
  const kind = t.dare ? 'Dare' : 'Truth';
  const options = asker && step === 'pick' ? (snap.zones[`hand@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id) : [];
  const send = (i: RulesIntent) => sendRules?.(i);
  const is = (s: SeatId | null) => (s === viewer ? 'are' : 'is');

  const status =
    step === 'spin' ? (snap.turn === viewer || gm ? 'Tap Spin' : `${name(snap.turn)} ${is(snap.turn)} spinning next`)
    : step === 'spinning' ? 'Spinning…'
    : step === 'choose' ? (answerer ? 'Truth or dare?' : `${name(t.answerer)}: truth or dare?`)
    : step === 'pick' ? (asker ? `Pick a ${kind.toLowerCase()} for ${name(t.answerer)}` : `${name(t.asker)} ${is(t.asker)} picking a ${kind.toLowerCase()}…`)
    : '';

  return (
    <div className={`table tod${options.length ? ' picking' : ''}`}>
      <header className="fb-top tod-top">
        <span className="tod-key">
          <b>Neck</b> asks · <b className="base">Base</b> answers
        </span>
        <div className="guide-buttons">
          <button type="button" className="btn icon-btn rules-btn" onClick={() => setRules(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
            ?
          </button>
          {hostMenu}
        </div>
      </header>

      <div className="tod-stage">
        <div className="tod-circle" aria-label="Players">
          {players.map((p, i) => {
            const a = (i * 2 * Math.PI) / n;
            const role = step !== 'spinning' && step !== 'spin' ? (p.id === t.asker ? 'asks' : p.id === t.answerer ? 'answers' : '') : '';
            return (
              <div key={p.id} className={`tod-seat ${role}${p.id === viewer ? ' me' : ''}`} style={{ left: `${50 + 41 * Math.sin(a)}%`, top: `${50 - 41 * Math.cos(a)}%` }}>
                <span className="avatar" aria-hidden="true" style={{ ['--hue' as string]: hueOf(p.name) }}>
                  {initials(p.name)}
                </span>
                <span className="tod-name">{p.id === viewer ? 'You' : p.name}</span>
                {role && <span className="badge">{role === 'asks' ? 'Asks' : 'Answers'}</span>}
                {!!t.passes[p.id] && <small className="tod-passes">{t.passes[p.id]} pass{t.passes[p.id]! > 1 ? 'es' : ''}</small>}
              </div>
            );
          })}
          <div className="tod-spinner" style={{ transform: `rotate(${rot}deg)` }}>
            <Bottle />
          </div>
        </div>

        <div className="tod-panel">
          {step === 'perform' && t.prompt ? (
            <section className={`fb-card tod-prompt${t.dare ? ' dare' : ''}`} aria-label={kind}>
              <small>
                {kind} for {name(t.answerer)}
              </small>
              {cardText(def, t.prompt)}
            </section>
          ) : (
            <p className="fb-status tod-status" aria-live="polite">
              {status}
            </p>
          )}
          {options.length > 0 && (
            <ul className="tod-options" aria-label={`${kind} options`}>
              {options.map((id) => (
                <li key={id}>
                  <button type="button" className={`fb-card fb-answer${sel === id ? ' picked' : ''}`} aria-pressed={sel === id} onClick={() => setSel(id)}>
                    {cardText(def, id)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="thumb">
        {step === 'spin' && (snap.turn === viewer || gm) && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'spin' })}>
            Spin
          </button>
        )}
        {step === 'choose' && answerer && (
          <>
            <button type="button" className="btn tod-truth" onClick={() => send({ type: 'choose', dare: false })}>
              Truth
            </button>
            <button type="button" className="btn primary-btn tod-dare" onClick={() => send({ type: 'choose', dare: true })}>
              Dare
            </button>
          </>
        )}
        {step === 'pick' && asker && (
          <>
            <button type="button" className="btn" disabled={t.redraws >= REDRAWS} onClick={() => send({ type: 'redraw' })}>
              Shuffle ({REDRAWS - t.redraws})
            </button>
            <button type="button" className="btn primary-btn" disabled={!sel} onClick={() => sel && send({ type: 'ask', card: sel })}>
              Ask
            </button>
          </>
        )}
        {step === 'perform' && (answerer || asker) && (
          <button type="button" className="btn" onClick={() => send({ type: 'pass' })}>
            {answerer ? 'Pass' : `${name(t.answerer)} passed`}
          </button>
        )}
        {step === 'perform' && asker && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            Done
          </button>
        )}
      </div>
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
    </div>
  );
}
