'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Join } from '../../lobby/Join';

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
    <main className="home">
      <Join initialCode={code} onJoin={(c) => router.push(`/room#${c}`)} />
    </main>
  );
}
