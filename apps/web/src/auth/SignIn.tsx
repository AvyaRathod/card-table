'use client';
import { useState } from 'react';
import posthog from 'posthog-js';
import { signIn, signUp } from './auth';

/**
 * Our own sign-in screen, for players and admins alike: email + password checked by Supabase. "Create account" makes a
 * player; admins have no sign-up (they are created in Supabase and promoted there). `onSignedIn` runs once a session exists.
 */
export function SignIn({ onSignedIn, refused }: { onSignedIn: () => void; refused?: string }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const up = mode === 'up';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (!up) {
        await signIn(email.trim(), password);
        posthog.capture('user_signed_in');
      } else if (!(await signUp(email.trim(), password))) {
        posthog.capture('user_signed_up', { email_confirmation_required: true });
        setMsg({ ok: true, text: `Almost there: open the link we sent to ${email.trim()}, then sign in.` });
        setMode('in');
        return;
      }
      if (up) posthog.capture('user_signed_up', { email_confirmation_required: false });
      setPassword('');
      onSignedIn();
    } catch (err) {
      posthog.logger.warn('auth attempt failed', { mode: up ? 'sign_up' : 'sign_in' });
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const note = msg ?? (refused ? { ok: false, text: refused } : null);
  return (
    <form className="signin" onSubmit={submit} aria-labelledby="signin-title">
      <h2 id="signin-title">{up ? 'Create account' : 'Sign in'}</h2>
      <label>
        Email
        <input type="email" required autoComplete={up ? 'email' : 'username'} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Password
        <span className="signin-password">
          <input
            type={show ? 'text' : 'password'}
            required
            minLength={up ? 8 : undefined}
            autoComplete={up ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="btn small" aria-pressed={show} onClick={() => setShow(!show)}>
            {show ? 'Hide' : 'Show'}
          </button>
        </span>
      </label>
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? (up ? 'Creating…' : 'Signing in…') : up ? 'Create account' : 'Sign in'}
      </button>
      <p className="muted signin-switch">
        {up ? 'Already have an account? ' : 'New here? '}
        <button type="button" className="link" onClick={() => (setMode(up ? 'in' : 'up'), setMsg(null))}>
          {up ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </form>
  );
}
