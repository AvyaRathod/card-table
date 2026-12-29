'use client';
import { CafeSlug, type CafePublic } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { Home } from '../home/Home';
import { SERVER_URL } from '../net/ws';
import { getCafe, rememberCafe } from './look';

/** `/c#SLUG`: the home page with a cafe's look and games. It has no table: that takes the QR on one. */
export function CafePage() {
  const [state, setState] = useState<'loading' | 'ready' | 'unknown' | 'offline'>('loading');
  const load = async () => {
    const slug = CafeSlug.safeParse(location.hash.slice(1).toLowerCase());
    if (!slug.success) return setState('unknown');
    setState('loading');
    const res = await fetch(`${SERVER_URL}/cafes/api/by-slug/${slug.data}`).catch(() => null);
    const cafe = res?.ok ? ((await res.json().catch(() => null)) as CafePublic | null) : null;
    if (cafe) rememberCafe(cafe);
    // Offline, a cafe opened here before still works.
    setState(cafe || (res?.status !== 404 && getCafe()?.slug === slug.data) ? 'ready' : res?.status === 404 ? 'unknown' : 'offline');
  };
  useEffect(() => {
    const go = () => void load();
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, []);
  if (state === 'loading') return <main className="loading">Loading…</main>;
  if (state === 'ready') return <Home />;
  return (
    <main className="home">
      <h1>{state === 'unknown' ? 'This cafe page isn’t available' : 'We can’t reach the cafe’s page'}</h1>
      <p>{state === 'unknown' ? 'The link may be old. All the games still work.' : 'Check your internet and try again. Games on one phone still work.'}</p>
      {state === 'offline' && (
        <button type="button" className="primary" onClick={() => void load()}>
          Try again
        </button>
      )}
      <p>
        <a href="/">Just play</a>
      </p>
    </main>
  );
}
