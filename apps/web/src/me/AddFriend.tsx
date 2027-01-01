'use client';
import { useEffect, useState } from 'react';
import { isSignedIn } from '../auth/auth';
import { userApi } from '../lobby/api';

/** `/friend#TOKEN`: someone scanned a player's friend QR. Opening the page makes them friends; signed out, they sign in first and come back. */
export function AddFriend() {
  const [state, setState] = useState<{ name?: string; error?: string }>({});
  useEffect(() => {
    const toSignIn = () => window.location.replace(`/signin?next=${encodeURIComponent(`/friend${window.location.hash}`)}`);
    if (!isSignedIn()) return toSignIn();
    userApi<{ name: string }>('POST', '/me/friends/scan', { token: window.location.hash.slice(1) }).then(
      ({ name }) => setState({ name }),
      (e: Error) => (isSignedIn() ? setState({ error: e.message }) : toSignIn()),
    );
  }, []);
  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      {state.name ? (
        <>
          <h1 role="status">You and {state.name} are friends</h1>
          <p className="lead">You’ll see each other on the leaderboards in your profiles.</p>
        </>
      ) : state.error ? (
        <p role="alert">{state.error}</p>
      ) : (
        <p className="muted">Adding your friend…</p>
      )}
      {(state.name || state.error) && (
        <p>
          <a className="btn primary-btn" href="/profile">
            Go to your profile
          </a>
        </p>
      )}
    </main>
  );
}
