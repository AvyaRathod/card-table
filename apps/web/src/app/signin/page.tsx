'use client';
import { useCallback, useEffect, useState } from 'react';
import posthog from 'posthog-js';
import { SignIn } from '../../auth/SignIn';
import { isSignedIn, takeSessionFromUrl } from '../../auth/auth';
import { me } from '../../lobby/api';

/** Only paths on this site, so `?next=` can't send anyone elsewhere. */
const nextPath = () => {
  const n = new URLSearchParams(location.search).get('next');
  return n?.startsWith('/') && !n.startsWith('//') ? n : null;
};

/** `/signin[?next=/admin]`: one sign-in for everyone. Admins go on to /admin (or `next`); players go home (or `next`). */
export default function SignInPage() {
  const [refused, setRefused] = useState<string>();
  const [ready, setReady] = useState(false);

  const route = useCallback(async () => {
    const user = await me();
    if (!user) return (setRefused(isSignedIn() ? 'Could not reach the server. Try again.' : undefined), setReady(true));
    posthog.identify(user.id, { email: user.email, role: user.role });
    const next = nextPath();
    location.replace(user.role === 'admin' ? (next ?? '/admin') : next && next !== '/admin' ? next : '/');
  }, []);

  useEffect(() => {
    takeSessionFromUrl();
    if (isSignedIn()) void route();
    else setReady(true);
  }, [route]);

  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      {ready && <SignIn onSignedIn={() => void route()} refused={refused} />}
    </main>
  );
}
