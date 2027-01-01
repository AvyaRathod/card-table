'use client';
import { type CafeRole } from '@cardtable/schema';
import { type RefObject, createContext, useContext, useEffect, useState } from 'react';
import { SIGNED_OUT, errorText } from './lib';

export type Note = { ok: boolean; text: string } | null;

/** One thing at a time: what is running, and what came of it. `what` answers the words to show when it worked. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const run = async (what: () => Promise<string | void>) => {
    setBusy(true);
    setNote(null);
    try {
      const text = await what();
      if (text) setNote({ ok: true, text });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, note, setNote, run };
}

export function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p role={note.ok ? 'status' : 'alert'} className="toast">
      {note.text}
      {note.text === SIGNED_OUT && (
        <>
          {' '}
          <a href="/signin?next=/partner" target="_blank" rel="noreferrer">
            Sign in in a new tab
          </a>
          , then come back here and try again.
        </>
      )}
    </p>
  );
}

/** Whether the open screen has changes that aren't saved; Partner asks before leaving it. A screen may have several forms: `unsavedForms` counts those with changes. */
let unsavedForms = 0;
export const Unsaved = createContext<RefObject<boolean>>({ current: false });
export function useUnsaved(dirty: boolean) {
  const ref = useContext(Unsaved);
  useEffect(() => {
    if (!dirty) return;
    unsavedForms++;
    ref.current = true;
    return () => void (ref.current = --unsavedForms > 0);
  }, [ref, dirty]);
}

/** The save button, stuck to the bottom of the screen, with what came of the last save above it. */
export function SaveBar({ note, busy, disabled, label = 'Save', form }: { note: Note; busy: boolean; disabled: boolean; label?: string; form?: string }) {
  return (
    <div className="start-bar">
      <NoteLine note={note} />
      <button type="submit" form={form} className="primary" disabled={busy || disabled}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  );
}

/** The fields of `now` that differ from `was`: only those are sent. */
export const changed = <T extends object>(was: T, now: T): Partial<T> =>
  Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof T]))) as Partial<T>;

const names = (type: 'currency') => new Intl.DisplayNames('en', { type });
function Choice({ value, list, show, onChange, id }: { value: string; list: string[]; show: (v: string) => string; onChange: (v: string) => void; id?: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {/* A saved value this browser doesn't list (Asia/Calcutta, now Kolkata) stays on offer. */}
      {[...new Set([value, ...list])].map((v) => (
        <option key={v} value={v}>
          {show(v)}
        </option>
      ))}
    </select>
  );
}
type Pick = { value: string; onChange: (v: string) => void };
export const TimezoneSelect = (p: Pick) => <Choice {...p} list={Intl.supportedValuesOf('timeZone')} show={(v) => v.replace(/_/g, ' ')} />;
export const CurrencySelect = (p: Pick) => <Choice {...p} list={Intl.supportedValuesOf('currency')} show={(v) => `${v} · ${names('currency').of(v) ?? v}`} />;

export const inviteLink = (token: string) => `${location.origin}/invite#${token}`;
export const ROLE: Record<CafeRole, { name: string; can: string }> = {
  admin: { name: 'cafe admin', can: 'can change the cafe’s look, games, tables and team' },
  staff: { name: 'staff', can: 'see the live tables and bills, and can’t change settings' },
};
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** A fresh invite, to copy and send. The server keeps only its fingerprint, so it can't be shown again. */
export function InviteLink({ cafe, role, token, expiresAt }: { cafe: string; role: CafeRole; token: string; expiresAt: string }) {
  const link = inviteLink(token);
  const [copied, setCopied] = useState(false);
  return (
    <div className="pc-invite ph-no-capture">
      <label>
        Invite link: {ROLE[role].name} at {cafe}
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
      </label>
      <button type="button" className="btn primary-btn" aria-live="polite" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
        {copied ? 'Copied ✓' : 'Copy link'}
      </button>
      <small className="muted">Send it to them yourself. It works for one person, until {day(expiresAt)}. Copy it now: it isn’t shown again.</small>
    </div>
  );
}
