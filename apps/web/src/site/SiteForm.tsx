'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { type Events, track } from '../analytics';
import { SERVER_URL } from '../net/server';

/** A form on the marketing site: sends its fields to the Worker (apps/server/src/forms.ts); they land in /admin, under Inbox. */
export function SiteForm({ path, event, done, note, children }: { path: string; event: keyof Pick<Events, 'venue_enquiry_sent' | 'game_requested'>; done: ReactNode; note: string; children: ReactNode }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    setState('busy');
    setError(null);
    try {
      const res = await fetch(`${SERVER_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error);
      track(event);
      setState('sent');
    } catch (err) {
      // A failed fetch says "Failed to fetch" (TypeError): say it in plain words.
      setError((!(err instanceof TypeError) && (err as Error).message) || 'That did not send. Check your connection and try again.');
      setState('idle');
    }
  };
  if (state === 'sent')
    return (
      <p className="sent" role="status">
        {done}
      </p>
    );
  return (
    <form className="form" onSubmit={send}>
      {children}
      {/* People never see this; a form-filling bot fills it in, and the server drops what it sends. */}
      <label className="trap" aria-hidden="true">
        Website
        <input name="website" tabIndex={-1} autoComplete="off" />
      </label>
      {error && (
        <p className="wide error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button" disabled={state === 'busy'}>
        {state === 'busy' ? 'Sending…' : 'Send'}
      </button>
      <small>
        {note} <a href="/privacy">Privacy</a>
      </small>
    </form>
  );
}
