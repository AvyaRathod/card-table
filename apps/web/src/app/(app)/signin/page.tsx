'use client';
import { useCallback, useEffect, useState } from 'react';
import { SignIn } from '../../../auth/SignIn';
import { isSignedIn } from '../../../auth/auth';
import { identifySession } from '../../../analytics';
import { me } from '../../../lobby/api';
import { pendingInvite } from '../../../partner/lib';
import { homeOf } from '../../../auth/homeOf';
import { sync } from '../../../progress';

/** Only paths on this site, so `?next=` can't send anyone elsewhere. */
const nextPath = () => {
  const n = new URLSearchParams(location.search).get('next');
  return n?.startsWith('/') && !n.startsWith('//') ? n : null;
};

/**
 * `/signin[?next=…]`: one sign-in for everyone. XP earned on this device while signed out joins the account first.
 * Then on to a waiting invite, `next`, or the account's own page (auth/homeOf.ts).
 */
export default function SignInPage() {
  const [refused, setRefused] = useState<string>();
  const [ready, setReady] = useState(false);

  const route = useCallback(async () => {
    const user = await me();
    if (!user) return (setRefused(isSignedIn() ? 'Could not reach the server. Try again.' : undefined), setReady(true));
    await sync();
    identifySession({ role: user.role });
    location.replace(pendingInvite() ? '/invite' : homeOf(user, nextPath()));
  }, []);

  useEffect(() => {
    if (isSignedIn()) void route();
    else setReady(true);
  }, [route]);

  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      {ready && pendingInvite() && <p className="lead">Sign in to join the cafe that invited you.</p>}
      {ready && <SignIn onSignedIn={() => void route()} refused={refused} />}
    </main>
  );
}
