'use client';
import type { LoyaltyGain, LoyaltyView } from '@cardtable/schema';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { money } from '../bills/money';
import { TableError, tableCall, troubleText, useTable } from '../cafe/seat';
import { useDismiss } from '../dismiss';
import { getProfile } from '../profile';
import { backdrop } from '../table/backdrop';

// The cafe's loyalty programme on a guest's phone: asked once after sitting down, and always in the table sheet.

export const points = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'point' : 'points'}`;
const rate = (v: LoyaltyView) => `${money(v.spend, v.currency)} on the bill = 1 point.`;
/** The server's own words where it gave a reason, ours where something broke. */
const why = (e: unknown) => (e instanceof TableError && e.status >= 400 && e.status < 500 && e.status !== 404 ? e.message : troubleText(e));

/** The stay this phone was asked in. */
const KEY = 'cardtable.loyaltyAsked';
const asked = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return 'blocked'; // nothing would remember the answer: don't ask on every page
  }
};

/** Whether to ask this phone now, and how to put the question away. */
export function useLoyaltyPrompt(): [due: boolean, done: () => void] {
  const { table } = useTable();
  const [open, setOpen] = useState(false);
  const since = table?.since;
  const due = !!table?.loyalty && !table.loyalty.me && asked() !== since && asked() !== 'blocked';
  // Once open it stays until it is closed: signing in makes `due` false, and the last step still has something to say.
  useEffect(() => {
    if (due) setOpen(true);
  }, [due]);
  const done = () => {
    try {
      if (since) localStorage.setItem(KEY, since);
    } catch {}
    setOpen(false);
  };
  return [open && !!table?.loyalty, done];
}

/** In the table sheet: the way in, or your points and how the table shares this visit's. */
export function LoyaltyBox() {
  const { seat, table, online } = useTable();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = table?.loyalty;
  if (!seat || !v) return null;
  const call = (path: string, body?: object) => {
    setBusy(true);
    setError(null);
    tableCall(`loyalty/${path}`, body).then(
      () => setBusy(false),
      (e: unknown) => (setError(why(e)), setBusy(false)),
    );
  };
  return (
    <section className="loyalty-box ph-no-capture" aria-label="Loyalty points">
      {v.me ? (
        <>
          <p>
            <strong>{v.me.name}</strong>, you have <strong>{points(v.me.points)}</strong> at {seat.cafe.name}.
          </p>
          <small>This visit’s points are added when your bill is paid. {rate(v)}</small>
          {v.members > 1 && (
            <fieldset disabled={busy || !online}>
              <legend>{v.members} members are at this table. Who gets the points?</legend>
              <label>
                <input type="radio" name="loyalty-share" checked={v.share === 'split'} onChange={() => call('share', { how: 'split' })} />
                <span>
                  Split them evenly <small>The same for every member</small>
                </span>
              </label>
              <label>
                <input type="radio" name="loyalty-share" checked={v.share === 'random'} onChange={() => call('share', { how: 'random' })} />
                <span>
                  Lucky draw <small>One member, picked at random, gets them all</small>
                </span>
              </label>
              <small>This counts for the whole table. Any member can change it until the bill is paid.</small>
            </fieldset>
          )}
          <button
            type="button"
            className="linkish"
            disabled={busy || !online}
            onClick={() => confirm(`Leave ${seat.cafe.name}’s loyalty programme? Your number, name and ${points(v.me!.points)} are deleted. This can’t be undone.`) && call('forget')}
          >
            Leave the programme
          </button>
        </>
      ) : (
        <>
          <p>Get points for this visit</p>
          <small>{rate(v)}</small>
          <button type="button" className="secondary" onClick={() => setOpen(true)}>
            Join or sign in
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {open && <LoyaltySheet onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Number (and name), then the code from the message, then done. */
export function LoyaltySheet({ onClose }: { onClose: () => void }) {
  const { seat, table } = useTable();
  const [step, setStep] = useState<'number' | 'code' | 'name' | 'done'>('number');
  const [isMember, setIsMember] = useState(false);
  const [number, setNumber] = useState('');
  const [name, setName] = useState(() => getProfile().name);
  const [code, setCode] = useState('');
  const [testCode, setTestCode] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** When another code may be asked for. */
  const [againAt, setAgainAt] = useState(0);
  const [, tick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(onClose);
  useEffect(() => box.current?.focus(), [step]);
  const left = Math.ceil((againAt - Date.now()) / 1000);
  useEffect(() => {
    if (step !== 'code' || left <= 0) return;
    const t = setTimeout(() => tick((n) => n + 1), 1000);
    return () => clearTimeout(t);
  });
  const v = table?.loyalty;
  if (!seat || !v) return null;
  const cafe = seat.cafe.name;

  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await what().catch((e: unknown) => {
      if (e instanceof TableError && e.waitSeconds) setAgainAt(Date.now() + e.waitSeconds * 1000);
      setError(why(e));
    });
    setBusy(false);
  };
  const send = () =>
    run(async () => {
      const r = await tableCall<{ testCode?: string }>('loyalty/code', { number });
      setTestCode(r.testCode);
      setCode('');
      setAgainAt(Date.now() + 30_000);
      setStep('code');
    });
  const check = () =>
    run(async () => {
      const r = await tableCall<{ needName?: true }>('loyalty/verify', { code, ...((!isMember || step === 'name') && { name }) });
      setStep(r.needName ? 'name' : 'done');
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'done') onClose();
    else void (step === 'number' ? send() : check());
  };
  const nameField = (
    <label>
      Your name
      <input required maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
    </label>
  );
  const title = { number: isMember ? 'Sign in for your points' : `Join ${cafe}’s loyalty programme`, code: 'Type the code', name: 'You’re new here', done: 'You’re in' }[step];
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet loyalty-sheet ph-no-capture" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <h2>{title}</h2>
        <form className="form" onSubmit={submit}>
          {step === 'number' && (
            <>
              <p>
                {isMember ? 'We send a code to your phone to check that it’s you.' : 'Get points when your table’s bill is paid.'} {rate(v)}
              </p>
              <label>
                Mobile number
                <input required type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={number} placeholder={v.currency === 'INR' ? '98765 43210' : '+49 151 23456789'} onChange={(e) => setNumber(e.target.value)} />
              </label>
              {!isMember && nameField}
              <small>
                Your number and name are kept for {cafe}’s points only. <a href="/privacy">Privacy</a>
              </small>
            </>
          )}
          {step === 'code' && (
            <>
              <p>{testCode ? <>Test mode: no message is sent. Your code is <strong>{testCode}</strong>.</> : <>We sent 6 digits to {number}.</>}</p>
              <label>
                Code
                <input required className="code-input" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </label>
            </>
          )}
          {step === 'name' && (
            <>
              <p>This number isn’t a member yet. Add your name to join.</p>
              {nameField}
            </>
          )}
          {step === 'done' && (
            <p>
              {v.me ? `${v.me.name}, you have ${points(v.me.points)}. ` : ''}This visit’s points are added when your bill is paid. Tap your table’s name to see them.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={busy || (step === 'code' && code.length !== 6)}>
            {busy ? 'One moment…' : { number: 'Send me a code', code: 'Confirm', name: 'Join', done: 'OK' }[step]}
          </button>
          {step === 'number' && (
            <>
              <button type="button" className="linkish" onClick={() => (setIsMember(!isMember), setError(null))}>
                {isMember ? 'New here? Join' : 'Already a member? Sign in'}
              </button>
              <button type="button" className="secondary" onClick={onClose}>
                Not now
              </button>
            </>
          )}
          {step === 'code' && (
            <>
              <button type="button" className="linkish" disabled={busy || left > 0} onClick={() => void send()}>
                {left > 0 ? `Send a new code in ${left} s` : 'Send a new code'}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => (setStep('number'), setError(null))}>
                Change the number
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

/** With "your bill is paid": what a member got. */
export function gainText({ mine, drawn }: LoyaltyGain): string {
  if (mine === null) return 'No amount was entered, so there are no points yet. Ask the staff to add it.';
  if (!drawn) return `You got ${points(mine)}.`;
  return mine ? `You won the draw: ${points(mine)}!` : `${drawn} won the draw this time.`;
}
