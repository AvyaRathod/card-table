'use client';
import { useCallback, useEffect, useState } from 'react';
import { AskName } from '../../../auth/AskName';
import { SignIn } from '../../../auth/SignIn';
import { isSignedIn } from '../../../auth/auth';
import { identifySession } from '../../../analytics';
import { type Me, me, userApi } from '../../../lobby/api';
import { pendingInvite } from '../../../partner/lib';
import { homeOf } from '../../../auth/homeOf';
import { getProfile, setName } from '../../../profile';
import { sync } from '../../../progress';

/** Only paths on this site, so `?next=` can't send anyone elsewhere. */
const nextPath = () => {
  const n = new URLSearchParams(location.search).get('next');
  return n?.startsWith('/') && !n.startsWith('//') ? n : null;
};

const go = (user: Me) => location.replace(pendingInvite() ? '/invite' : homeOf(user, nextPath()));

/**
 * `/signin[?next=…]`: one sign-in for everyone. XP earned on this device while signed out joins the account first.
 * An account without a name is asked for one (a name already used on this device will do). Then on to a waiting invite, `next`, or the account's own page (auth/homeOf.ts).
 */
export default function SignInPage() {
  const [refused, setRefused] = useState<string>();
  const [ready, setReady] = useState(false);

  const [nameless, setNameless] = useState<Me | null>(null);

  const route = useCallback(async () => {
    const user = await me();
    if (!user) return (setRefused(isSignedIn() ? 'Could not reach the server. Try again.' : undefined), setReady(true));
    await sync();
    identifySession({ role: user.role });
    const here = getProfile().name;
    if (!user.name && !here) return setNameless(user);
    if (!here) setName(user.name!);
    else if (!user.name) await userApi('PATCH', '/me/profile', { name: here }).catch(() => {}); // the profile page sends it again
    go(user);
  }, []);
  const named = (user: Me, name: string) => void userApi('PATCH', '/me/profile', { name }).catch(() => {}).then(() => go(user));

  useEffect(() => {
    if (isSignedIn()) void route();
    else setReady(true);
  }, [route]);

  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      {ready && !nameless && pendingInvite() && <p className="lead">Sign in to join the cafe that invited you.</p>}
      {ready && !nameless && !pendingInvite() && nextPath()?.startsWith('/friend#') && <p className="lead">Sign in to add your friend.</p>}
      {nameless ? <AskName onDone={(name) => named(nameless, name)} /> : ready && <SignIn onSignedIn={() => void route()} refused={refused} />}
    </main>
  );
}
