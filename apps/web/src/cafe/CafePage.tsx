'use client';
import { CafeSlug, LinkCode, type CafePublic } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { Home } from '../home/Home';
import { SERVER_URL, SITE_URL, cafeOfHost } from '../net/server';
import { getCafe, rememberCafe } from './look';
import { scanId } from './scan';

/** Came by one of the cafe's tagged links (`/q/CODE`): counted once, and `via` leaves the address, so sharing the page doesn't count as that link. */
function countLink() {
  const query = new URLSearchParams(location.search);
  const via = query.get('via');
  if (via === null) return;
  query.delete('via');
  const rest = query.toString();
  history.replaceState(history.state, '', `${location.pathname}${rest && `?${rest}`}${location.hash}`);
  const link = LinkCode.safeParse(via);
  if (!link.success) return;
  const body = JSON.stringify({ link: link.data, scan: scanId(link.data) });
  void fetch(`${SERVER_URL}/cafes/api/scans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** A cafe's own address, or `/SLUG` where there is none (net/server.ts); both are sent on to `/c#SLUG`: the home page with a cafe's look and games. It has no table: that takes the QR on one. */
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
    const ready = cafe || (res?.status !== 404 && getCafe()?.slug === slug.data);
    if (ready) history.replaceState(null, '', `/${cafeOfHost(location.host) === slug.data ? '' : slug.data}${location.search}`); // the short address, to share or save
    setState(ready ? 'ready' : res?.status === 404 ? 'unknown' : 'offline');
  };
  useEffect(() => {
    countLink();
    const go = () => void (location.hash && load());
    void load();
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
        <a className="btn" href={cafeOfHost(location.host) ? SITE_URL : '/'}>
          Just play
        </a>
      </p>
    </main>
  );
}
