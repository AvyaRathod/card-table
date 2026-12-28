'use client';
import { useRouter } from 'next/navigation';
import { NightSetup } from '../../../lobby/Night';

/** `/night`: a game night, where the room comes first and the games are picked in it. */
export default function NightPage() {
  const router = useRouter();
  return (
    <main className="home gn gn-setup">
      <a href="/" className="back-link">
        ← All games
      </a>
      <NightSetup onCreated={(code) => router.push(`/room#${code}`)} />
    </main>
  );
}
