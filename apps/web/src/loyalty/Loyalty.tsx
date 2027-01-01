'use client';
import type { LoyaltyGain, LoyaltyView } from '@cardtable/schema';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { SignIn } from '../auth/SignIn';
import { isSignedIn } from '../auth/auth';
import { money } from '../bills/money';
import { type Seat, TableError, tableCall, troubleText, useTable } from '../cafe/seat';
import { useDismiss } from '../dismiss';
import { userApi } from '../lobby/api';
import { getProfile } from '../profile';
import { backdrop } from '../table/backdrop';

// The cafe's loyalty programme on a guest's phone: asked once after sitting down, and always in the table sheet.

export const points = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'point' : 'points'}`;
const rate = (v: LoyaltyView) => `${money(v.spend, v.currency)} on the bill = 1 point.`;
/** The server's own words where it gave a reason, ours where something broke. */
const why = (e: unknown) => (e instanceof TableError && e.status >= 400 && e.status < 500 && e.status !== 404 ? e.message : troubleText(e));

/** As the signed-in account: its number is the member's, so nobody types it twice. Without a name only a member gets in. */
const join = (seat: Seat, name?: string) => userApi<{ needName?: true }>('POST', '/tables/api/loyalty/join', { cafeId: seat.cafeId, phone: seat.phone, ...(name && { name }) });

/** The stay this phone was asked in. */
const KEY = 'cardtable.loyaltyAsked';
const asked = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return 'blocked'; // nothing would remember the answer: don't ask on every page
  }
};

const remember = (since?: string) => {
  try {
    if (since) localStorage.setItem(KEY, since);
  } catch {}
};

/** Whether to ask this phone now, and how to put the question away. A member who is signed in is recognised without being asked. */
export function useLoyaltyPrompt(): [due: boolean, done: () => void] {
  const { seat, table } = useTable();
  const [open, setOpen] = useState(false);
  const since = table?.since;
  const due = !!table?.loyalty && !table.loyalty.me && asked() !== since && asked() !== 'blocked';
  // Once open it stays until it is closed: signing in makes `due` false, and the last step still has something to say.
  useEffect(() => {
    if (!due || !seat) return;
    if (!isSignedIn()) return setOpen(true);
    join(seat).then(
      (r) => (r.needName ? setOpen(true) : remember(since)),
      () => !isSignedIn() && setOpen(true), // the sign-in ran out; anything else: ask on the next page
    );
  }, [due]);
  const done = () => {
    remember(since);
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
            Join
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {open && <LoyaltySheet onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Sign in if this phone isn't yet, a name for a newcomer, then done. */
export function LoyaltySheet({ onClose }: { onClose: () => void }) {
  const { seat, table } = useTable();
  const [step, setStep] = useState<'signin' | 'name' | 'done'>(() => (isSignedIn() ? 'name' : 'signin'));
  const [name, setName] = useState(() => getProfile().name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(onClose);
  useEffect(() => box.current?.focus(), [step]);
  const v = table?.loyalty;
  if (!seat || !v) return null;
  const cafe = seat.cafe.name;

  const enter = async (as?: string) => {
    setBusy(true);
    setError(null);
    try {
      setStep((await join(seat, as)).needName ? 'name' : 'done');
    } catch (e) {
      setStep(isSignedIn() ? 'name' : 'signin');
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'done') onClose();
    else void enter(name);
  };
  const title = step === 'done' ? 'You’re in' : `Join ${cafe}’s loyalty programme`;
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet loyalty-sheet ph-no-capture" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <h2>{title}</h2>
        {step !== 'done' && <p>Get points when your table’s bill is paid. {rate(v)}</p>}
        {step === 'signin' ? (
          <SignIn onSignedIn={() => void enter()} refused={error ?? undefined} />
        ) : (
          <form className="form" onSubmit={submit}>
            {step === 'name' ? (
              <>
                <label>
                  Your name
                  <input required maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <small>
                  For {cafe}’s points we keep this name and the number you signed in with. <a href="/privacy">Privacy</a>
                </small>
              </>
            ) : (
              <p>
                {v.me ? `${v.me.name}, you have ${points(v.me.points)}. ` : ''}This visit’s points are added when your bill is paid. Tap your table’s name to see them.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'One moment…' : step === 'done' ? 'OK' : 'Join'}
            </button>
          </form>
        )}
        {step !== 'done' && (
          <button type="button" className="secondary" onClick={onClose}>
            Not now
          </button>
        )}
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
