'use client';
import { useCallback, useEffect, useState } from 'react';
import { NewPassword, SignIn } from '../../../auth/SignIn';
import { isSignedIn, linkError, takeSessionFromUrl } from '../../../auth/auth';
import { identifySession } from '../../../analytics';
import { me } from '../../../lobby/api';
import { sync } from '../../../progress';

/** Only paths on this site, so `?next=` can't send anyone elsewhere. */
const nextPath = () => {
  const n = new URLSearchParams(location.search).get('next');
  return n?.startsWith('/') && !n.startsWith('//') ? n : null;
};

/**
 * `/signin[?next=…]`: one sign-in for everyone. XP earned on this device while signed out joins the account first.
 * Admins go on to /admin (or `next`); players to their profile (or `next`).
 */
export default function SignInPage() {
  const [refused, setRefused] = useState<string>();
  const [ready, setReady] = useState(false);
  const [resetting, setResetting] = useState(false);

  const route = useCallback(async () => {
    const user = await me();
    if (!user) return (setRefused(isSignedIn() ? 'Could not reach the server. Try again.' : undefined), setReady(true));
    await sync();
    identifySession({ email: user.email, role: user.role });
    const next = nextPath();
    location.replace(user.role === 'admin' ? (next ?? '/admin') : next && next !== '/admin' ? next : '/profile');
  }, []);

  useEffect(() => {
    const problem = linkError();
    if (problem) setRefused(`${problem}. Ask for a new link.`);
    if (takeSessionFromUrl() === 'recovery') setResetting(true);
    else if (isSignedIn()) void route();
    else setReady(true);
  }, [route]);

  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      {resetting && <NewPassword onDone={() => void route()} />}
      {ready && <SignIn onSignedIn={() => void route()} refused={refused} />}
    </main>
  );
}
