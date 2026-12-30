'use client';
import type { AgreementSign, CafeMembership, InviteView } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { isSignedIn, signOut } from '../auth/auth';
import { me, userApi } from '../lobby/api';
import { SERVER_URL } from '../net/ws';
import { AgreementForm } from './Agreement';
import { dropInvite, keepInvite, keepSigned, pendingInvite, pendingSigned } from './lib';
import { NoteLine, ROLE, useAction } from './parts';

const GONE = { used: 'This invite has already been used.', expired: 'This invite has run out.' };

/**
 * `/invite#TOKEN`: which cafe, which role, for a cafe's first admin the agreement, then join. The token leaves the address at once and waits on the phone, so
 * signing in or confirming an email address comes back here (app/signin).
 */
export function Invite() {
  const [view, setView] = useState<InviteView | null>(null);
  const [problem, setProblem] = useState<{ text: string; retry: boolean } | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [signed, setSigned] = useState<AgreementSign | null>(null);
  const { busy, note, run } = useAction();

  const look = async () => {
    setProblem(null);
    const token = pendingInvite();
    if (!token) return setProblem({ text: 'Open the invite link you were sent: this page needs it.', retry: false });
    const res = await fetch(`${SERVER_URL}/cafes/api/invites/look`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => null);
    if (!res) return setProblem({ text: 'Could not reach the server.', retry: true });
    const r = (await res.json().catch(() => ({}))) as InviteView & { error?: string };
    if (!res.ok) {
      if (res.status === 404) dropInvite();
      return setProblem({ text: res.status === 404 ? 'This invite link doesn’t work. Check that you copied all of it.' : (r.error ?? `server error ${res.status}`), retry: res.status !== 404 });
    }
    if (r.state !== 'open') dropInvite();
    else if (isSignedIn()) setEmail((await me())?.email ?? null);
    setSigned(pendingSigned());
    setView(r);
  };
  useEffect(() => {
    const token = decodeURIComponent(location.hash.slice(1));
    if (token) {
      if (token !== pendingInvite()) dropInvite(); // another cafe's signature is not for this one
      keepInvite(token);
      history.replaceState(null, '', location.pathname);
    }
    void look();
  }, []);

  const accept = () =>
    run(async () => {
      const joined = await userApi<CafeMembership>('POST', '/cafes/api/invites/accept', { token: pendingInvite(), ...(view?.agree && signed && { agree: signed }) });
      dropInvite();
      location.replace(joined.role === 'admin' ? `/partner#${joined.id}` : '/staff');
    });
  return (
    <main className="home work">
      <a href="/" className="back-link">
        ← All games
      </a>
      {problem ? (
        <>
          <h1>Invite</h1>
          <p role="alert">{problem.text}</p>
          {problem.retry && (
            <button type="button" className="btn" onClick={() => void look()}>
              Try again
            </button>
          )}
        </>
      ) : !view ? (
        <p className="muted">Loading…</p>
      ) : view.state !== 'open' ? (
        <>
          <h1>{view.cafe}</h1>
          <p role="alert">{GONE[view.state]} Ask {view.cafe} for a new one.</p>
          <p>
            Already joined? <a href="/signin">Sign in</a>
          </p>
        </>
      ) : view.agree && !signed ? (
        <AgreementForm cafe={view.cafe} onSign={(s) => (keepSigned(s), setSigned(s), scrollTo?.(0, 0))} />
      ) : (
        <div className="form">
          <h1>Join {view.cafe}</h1>
          <p className="lead">
            {view.agree && signed && (
              <>
                Agreement signed by {signed.name}.{' '}
                <button type="button" className="link" onClick={() => setSigned(null)}>
                  Read it again
                </button>
                <br />
              </>
            )}
            You’re invited as {ROLE[view.role].name}. {view.role === 'admin' ? 'A cafe admin' : 'Staff'} {ROLE[view.role].can}.
          </p>
          {email ? (
            <>
              <p className="muted">Signed in as {email}.</p>
              <NoteLine note={note} />
              <button type="button" className="primary" disabled={busy} onClick={() => void accept()}>
                {busy ? 'Joining…' : `Join ${view.cafe}`}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => void signOut().then(() => location.replace('/signin'))}>
                Use another account
              </button>
            </>
          ) : (
            <>
              <p>First, an account. You come back here to join.</p>
              <a className="primary" href="/signin?new=1">
                Create an account
              </a>
              <a className="secondary" href="/signin">
                I have an account
              </a>
              <p className="muted">If we email you a link, open it on this device. If you end up somewhere else, open your invite link again.</p>
            </>
          )}
          <button type="button" className="linkish" onClick={() => (dropInvite(), location.replace('/'))}>
            No thanks
          </button>
        </div>
      )}
    </main>
  );
}
