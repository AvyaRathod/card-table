'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Create } from '../../lobby/Create';

/** `/create` (pick any game) or `/create?t=GAME` (picked on the home page). */
export default function CreatePage() {
  const router = useRouter();
  const [game, setGame] = useState<string | null | undefined>(undefined);
  useEffect(() => setGame(new URLSearchParams(location.search).get('t')), []);
  if (game === undefined) return <main className="loading">Loading…</main>;
  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      <Create game={game ?? undefined} onCreated={(code) => router.push(`/room#${code}`)} />
    </main>
  );
}
