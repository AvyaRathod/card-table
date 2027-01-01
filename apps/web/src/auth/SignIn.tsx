'use client';
import { useState } from 'react';
import { useDismiss } from '../dismiss';
import { track } from '../analytics';
import { checkCode, sendCode } from './auth';

/** Back from the code returns to the number, not to the page before. */
function BackToNumber({ onBack }: { onBack: () => void }) {
  useDismiss(onBack);
  return null;
}

/**
 * Our own sign-in screen, for players, cafe teams and admins alike: a mobile number, then the code we text to it. A number
 * that is new gets an account. `onSignedIn` runs once a session exists.
 */
export function SignIn({ onSignedIn, refused }: { onSignedIn: () => void; refused?: string }) {
  const [step, setStep] = useState<'number' | 'code'>('number');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const coded = step === 'code';
  const shown = `+91 ${phone.trim().replace(/^(\+91|0)\s*/, '')}`;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
    } catch (err) {
      track('auth_failed', { step });
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      await sendCode(phone);
      setStep('code');
      setCode('');
      setMsg({ ok: true, text: coded ? `We sent a new code to ${shown}. Use the newest one.` : `We texted a 6-number code to ${shown}. It can take a minute.` });
    });
  const check = () =>
    run(async () => {
      if (await checkCode(phone, code)) track('user_signed_up');
      track('user_signed_in');
      onSignedIn();
    });

  const note = msg ?? (refused ? { ok: false, text: refused } : null);
  return (
    <form className="signin" onSubmit={(e) => (e.preventDefault(), void (coded ? check() : send()))} aria-labelledby="signin-title">
      <h2 id="signin-title">{coded ? 'Type the code' : 'Sign in'}</h2>
      {coded ? (
        <label>
          Code
          <input key="code" autoFocus required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="6 numbers" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </label>
      ) : (
        <>
          <p className="muted">We text you a code, so there’s no password. New here? This makes your account too.</p>
          <label>
            Mobile number
            <span className="signin-phone">
              <span aria-hidden="true">+91</span>
              <input key="phone" type="tel" required autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </span>
          </label>
        </>
      )}
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={`ph-no-capture${note.ok ? ' muted' : ''}`}>
          {note.text}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? (coded ? 'Checking…' : 'Sending…') : coded ? 'Sign in' : 'Text me a code'}
      </button>
      {coded && (
        <>
          <BackToNumber onBack={() => (setStep('number'), setMsg(null))} />
          <p className="muted signin-switch">
            No code?
            <button type="button" className="link" disabled={busy} onClick={() => void send()}>
              Send a new one
            </button>
          </p>
          <p className="muted signin-switch">
            Wrong number?
            <button type="button" className="link" onClick={() => (setStep('number'), setMsg(null))}>
              Change it
            </button>
          </p>
        </>
      )}
    </form>
  );
}
