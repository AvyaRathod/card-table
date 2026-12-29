'use client';
import { useState } from 'react';
import { useDismiss } from '../dismiss';
import { track } from '../analytics';
import { requestReset, setPassword as savePassword, signIn, signUp } from './auth';

/**
 * Our own sign-in screen, for players and admins alike: email + password checked by Supabase. "Create account" makes a
 * player; admins have no sign-up (they are created in Supabase and promoted there). "Forgot password?" emails a link back
 * here. `onSignedIn` runs once a session exists.
 */
/** Back from "Create account" or "Reset password" returns to "Sign in", not to the page before. */
function BackToSignIn({ onBack }: { onBack: () => void }) {
  useDismiss(onBack);
  return null;
}

/** `create`: starts on "Create account" (an invite to a cafe's team). */
export function SignIn({ onSignedIn, refused, create }: { onSignedIn: () => void; refused?: string; create?: boolean }) {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>(create ? 'up' : 'in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const up = mode === 'up';
  const forgot = mode === 'forgot';
  const title = up ? 'Create account' : forgot ? 'Reset password' : 'Sign in';
  const go = (m: typeof mode) => (setMode(m), setMsg(null));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (forgot) {
        await requestReset(email.trim());
        track('password_reset_requested');
        setMode('in');
        setMsg({ ok: true, text: `If ${email.trim()} has an account, a link to set a new password is on its way.` });
        return;
      }
      if (!up) await signIn(email.trim(), password);
      else if (!(await signUp(email.trim(), password))) {
        track('user_signed_up', { email_confirmation_required: true });
        setMsg({ ok: true, text: `Almost there: open the link we sent to ${email.trim()}, then sign in.` });
        setMode('in');
        return;
      }
      if (up) track('user_signed_up', { email_confirmation_required: false });
      else track('user_signed_in');
      setPassword('');
      onSignedIn();
    } catch (err) {
      track('auth_failed', { mode });
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const note = msg ?? (refused ? { ok: false, text: refused } : null);
  return (
    <form className="signin" onSubmit={submit} aria-labelledby="signin-title">
      <h2 id="signin-title">{title}</h2>
      <label>
        Email
        <input type="email" required autoComplete={up ? 'email' : 'username'} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {!forgot && (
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
      )}
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? (up ? 'Creating…' : forgot ? 'Sending…' : 'Signing in…') : forgot ? 'Email me a link' : title}
      </button>
      {mode !== 'in' && <BackToSignIn onBack={() => go('in')} />}
      {mode === 'in' && (
        <p className="signin-switch">
          <button type="button" className="link" onClick={() => go('forgot')}>
            Forgot password?
          </button>
        </p>
      )}
      <p className="muted signin-switch">
        {up ? 'Already have an account? ' : forgot ? 'Remembered it? ' : 'New here? '}
        <button type="button" className="link" onClick={() => go(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
    </form>
  );
}

/** After the emailed reset link signed them in: choose the new password. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await savePassword(password);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="signin" onSubmit={submit} aria-labelledby="newpass-title">
      <h2 id="newpass-title">Choose a new password</h2>
      <label>
        New password
        <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save password'}
      </button>
    </form>
  );
}
