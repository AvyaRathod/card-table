'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Join } from '../../../lobby/Join';

/** `/join#CODE` (share link / QR target) or `/join` to type a code. */
export default function JoinPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  useEffect(() => {
    // hashchange: an invite accepted while already on /join only changes the hash.
    const read = () => setCode(location.hash.slice(1));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  return (
    <div className="bt">
      <main className="home bt-home bt-join">
        <a href="/" className="back-link">
          ← All games
        </a>
        <span className="bt-join-icon" aria-hidden="true">
          🃏
        </span>
        <p className="bt-join-kicker">{code ? 'You’re invited' : 'Join a game'}</p>
        <section className="bt-ticket">
          <p>{code ? 'Check the room code, add your name and ask to join.' : 'Enter the room code from the host’s phone.'}</p>
          <Join initialCode={code} onJoin={(c) => router.push(`/room#${c}`)} />
        </section>
        <p className="bt-mu bt-center">The host lets you in. Your name is saved on this phone only.</p>
      </main>
    </div>
  );
}
