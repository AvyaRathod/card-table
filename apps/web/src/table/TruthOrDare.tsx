'use client';
import type { CardId, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { REDRAWS } from '@cardtable/rules';
import { type PointerEvent as RPointer, type ReactNode, useEffect, useRef, useState } from 'react';
import { cardText } from './FillBlank';
import { hueOf, initials, isVisible, seatName } from './model';
import { ActionDock, ChoiceCard, PartyTop, PromptCard, StatusLine } from './party';
import { type Sample, releaseAction, releaseSpeed, turnDelta } from './flick';

/** How long the bottle spins; results show when it stops. */
export const SPIN_MS = 2600;

/** A glass bottle, neck up (thin end = neck, thick end = base). */
export function Bottle({ className = '' }: { className?: string }) {
  return (
    <svg className={`bottle ${className}`} viewBox="0 0 40 120" aria-hidden="true">
      <defs>
        <linearGradient id="glass" x1="0" x2="1">
          <stop offset="0" stopColor="#17302b" />
          <stop offset="0.35" stopColor="#2d4f47" />
          <stop offset="1" stopColor="#0f241f" />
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
  const [sel, setSel] = useState<CardId | null>(null);
  // Flick: the bottle follows the finger; `mode` decides how it moves (free drag, slow settle back, or the normal spin).
  const spinner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; acc: number; travelled: number; base: number; samples: Sample[] } | null>(null);
  const [mode, setMode] = useState<'idle' | 'drag' | 'settle'>('idle');
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settling.current), []);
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
  // Only the player whose spin it is can flick. The server still decides where the bottle lands.
  const canSpin = step === 'spin' && (snap.turn === viewer || gm);
  const angleAt = (e: { clientX: number; clientY: number }) => {
    const r = spinner.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const onDown = (e: RPointer<HTMLDivElement>) => {
    if (!canSpin) return;
    clearTimeout(settling.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { last: angleAt(e), acc: 0, travelled: 0, base: rot, samples: [{ a: 0, t: performance.now() }] };
    setMode('drag');
  };
  const onMove = (e: RPointer<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !canSpin) return; // the host may spin while a finger is still on the bottle
    const a = angleAt(e);
    const delta = turnDelta(d.last, a);
    d.last = a;
    d.acc += delta;
    d.travelled += Math.abs(delta);
    d.samples = [...d.samples.slice(-10), { a: d.acc, t: performance.now() }];
    setRot(d.base + d.acc);
  };
  const settle = (base: number) => {
    setMode('settle');
    setRot(base);
    settling.current = setTimeout(() => setMode('idle'), 420);
  };
  const onUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (!canSpin) return setMode('idle');
    if (releaseAction(releaseSpeed(d.samples, performance.now()), d.travelled) === 'spin') {
      setMode('idle');
      send({ type: 'spin' });
    } else settle(d.base);
  };
  const onCancel = () => {
    const d = drag.current;
    drag.current = null;
    if (d && canSpin) settle(d.base);
    else setMode('idle');
  };
  const is = (s: SeatId | null) => (s === viewer ? 'are' : 'is');

  const status =
    step === 'spin' ? (snap.turn === viewer || gm ? 'Flick the bottle, or tap Spin' : `${name(snap.turn)} ${is(snap.turn)} spinning next`)
    : step === 'spinning' ? 'Spinning…'
    : step === 'choose' ? (answerer ? 'Truth or dare?' : `${name(t.answerer)}: truth or dare?`)
    : step === 'pick' ? (asker ? `Pick a ${kind.toLowerCase()} for ${name(t.answerer)}` : `${name(t.asker)} ${is(t.asker)} picking a ${kind.toLowerCase()}…`)
    : step === 'perform' && answerer ? `Do it! ${name(t.asker)} taps Done when you have.`
    : '';

  return (
    <div className={`table tod${options.length ? ' picking' : ''}`} data-step={step}>
      <PartyTop def={def} hostMenu={hostMenu} className="tod-top">
        <span className="tod-key">
          <b>Neck</b> asks · <b className="base">Base</b> answers
        </span>
      </PartyTop>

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
                {!!t.passes[p.id] && <small className="tod-passes">{t.passes[p.id]}<span className="sr-only"> pass{t.passes[p.id]! > 1 ? 'es' : ''}</span></small>}
              </div>
            );
          })}
          <div
            ref={spinner}
            className={`tod-spinner${canSpin ? ` ready ${mode}` : ''}`}
            style={{ transform: `rotate(${rot}deg)` }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onCancel}
          >
            <Bottle />
          </div>
        </div>

        <div className="tod-panel">
          {step === 'perform' && t.prompt ? (
            <PromptCard label={kind} className={`tod-prompt${t.dare ? ' dare' : ''}`}>
              <small>
                {kind} for {name(t.answerer)}
              </small>
              {cardText(def, t.prompt)}
            </PromptCard>
          ) : (
            <StatusLine className="tod-status">{status}</StatusLine>
          )}
          {options.length > 0 && (
            <ul className="tod-options" aria-label={`${kind} options`}>
              {options.map((id) => (
                <li key={id}>
                  <ChoiceCard picked={sel === id} onPick={() => setSel(id)}>
                    {cardText(def, id)}
                  </ChoiceCard>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ActionDock>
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
      </ActionDock>
    </div>
  );
}
