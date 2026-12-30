'use client';
import { useEffect, useState } from 'react';
import { normalizeCode } from '../../../lobby/api';
import { Room } from '../../../lobby/Room';

/** `/room#CODE`: the online room (lobby, then table). Hash, not a path segment: static export has no dynamic routes. */
export default function RoomPage() {
  const [code, setCode] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setCode(normalizeCode(location.hash.slice(1)));
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  if (code === undefined) return <main className="loading">Loading…</main>;
  if (code === null)
    return (
      <main className="home">
        <p>No room code in this link.</p>
        <a className="btn" href="/join">Join a game</a>
      </main>
    );
  return <Room key={code} code={code} />;
}
