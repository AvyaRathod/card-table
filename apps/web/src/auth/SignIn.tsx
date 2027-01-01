'use client';
import { useState } from 'react';
import { useDismiss } from '../dismiss';
import { track } from '../analytics';
import { ConfirmFirst, confirmEmail, requestReset, resetPassword, sendCodeAgain, signIn, signUp } from './auth';

/**
 * Our own sign-in screen, for players and admins alike: email + password. "Create account" makes a player, once the
 * emailed code is typed in; admins are players promoted in the database. "Forgot password?" emails a code to set a new one
 * with. `onSignedIn` runs once a session exists.
 */
/** Back from "Create account" or "Reset password" returns to "Sign in", not to the page before. */
function BackToSignIn({ onBack }: { onBack: () => void }) {
  useDismiss(onBack);
  return null;
}

/** `create`: starts on "Create account" (an invite to a cafe's team). */
export function SignIn({ onSignedIn, refused, create }: { onSignedIn: () => void; refused?: string; create?: boolean }) {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot' | 'confirm' | 'reset'>(create ? 'up' : 'in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const up = mode === 'up';
  const forgot = mode === 'forgot';
  const confirm = mode === 'confirm';
  const reset = mode === 'reset';
  const coded = confirm || reset;
  const title = { in: 'Sign in', up: 'Create account', forgot: 'Reset password', confirm: 'Confirm your email', reset: 'Choose a new password' }[mode];
  const go = (m: typeof mode) => (setMode(m), setMsg(null), setCode(''));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (forgot) {
        await requestReset(email.trim());
        track('password_reset_requested');
        go('reset');
        setPassword('');
        setMsg({ ok: true, text: `If ${email.trim()} has an account, a 6-number code is on its way. Check spam too.` });
        return;
      }
      if (confirm) await confirmEmail(email.trim(), password, code);
      else if (reset) await resetPassword(email.trim(), code, password);
      else await (up ? signUp : signIn)(email.trim(), password);
      track('user_signed_in');
      setPassword('');
      onSignedIn();
    } catch (err) {
      if (err instanceof ConfirmFirst) {
        // Signing in before confirming: that code may be long gone, so send a new one.
        if (up) track('user_signed_up', { email_confirmation_required: true });
        else await sendCodeAgain(email.trim()).catch(() => {});
        go('confirm');
        setMsg({ ok: true, text: `We sent a 6-number code to ${email.trim()}. Type it here. Check spam too.` });
        return;
      }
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
      {!coded && (
      <label>
        Email
        <input type="email" required autoComplete={up ? 'email' : 'username'} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      )}
      {coded && (
      <label>
        Code
        <input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="6 numbers" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </label>
      )}
      {!forgot && !confirm && (
      <label>
        {reset ? 'New password' : 'Password'}
        <span className="signin-password">
          <input
            type={show ? 'text' : 'password'}
            required
            minLength={up || reset ? 8 : undefined}
            autoComplete={up || reset ? 'new-password' : 'current-password'}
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
        {busy ? (up ? 'Creating…' : forgot ? 'Sending…' : coded ? 'Checking…' : 'Signing in…') : forgot ? 'Email me a code' : confirm ? 'Confirm' : reset ? 'Save password' : title}
      </button>
      {mode !== 'in' && <BackToSignIn onBack={() => go('in')} />}
      {mode === 'in' && (
        <p className="signin-switch">
          <button type="button" className="link" onClick={() => go('forgot')}>
            Forgot password?
          </button>
        </p>
      )}
      {coded && (
        <p className="signin-switch">
          <button
            type="button"
            className="link"
            onClick={() =>
              void (confirm ? sendCodeAgain : requestReset)(email.trim()).then(
                () => setMsg({ ok: true, text: `A new code is on its way to ${email.trim()}. Use the newest one.` }),
                (err: Error) => setMsg({ ok: false, text: err.message }),
              )
            }
          >
            Send a new code
          </button>
        </p>
      )}
      <p className="muted signin-switch">
        {coded ? 'Wrong email address? ' : up ? 'Already have an account? ' : forgot ? 'Remembered it? ' : 'New here? '}
        <button type="button" className="link" onClick={() => go(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'Create an account' : coded ? 'Start again' : 'Sign in'}
        </button>
      </p>
    </form>
  );
}
