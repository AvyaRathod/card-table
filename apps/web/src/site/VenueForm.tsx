'use client';
import { type FormEvent, useState } from 'react';
import { track } from '../analytics';
import { SERVER_URL } from '../net/ws';

/** A venue asks for a game night; it lands in /admin, under Venues. */
export function VenueForm() {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    setState('busy');
    setError(null);
    try {
      const res = await fetch(`${SERVER_URL}/venue-enquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error);
      track('venue_enquiry_sent');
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
        <strong>Got it, thank you.</strong> We’ll get in touch to plan a night.
      </p>
    );
  return (
    <form className="form" onSubmit={send}>
      <label>
        Venue
        <input name="venue" required maxLength={120} autoComplete="organization" />
      </label>
      <label>
        Area and city
        <input name="area" required maxLength={120} />
      </label>
      <label>
        Your name
        <input name="name" required maxLength={120} autoComplete="name" />
      </label>
      <label>
        Phone or email
        <input name="contact" required maxLength={120} />
      </label>
      <label className="wide">
        Your quietest evening, or anything else (optional)
        <textarea name="note" rows={3} maxLength={1000} />
      </label>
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
        We only use this to talk to you about game nights. <a href="/privacy">Privacy</a>
      </small>
    </form>
  );
}
