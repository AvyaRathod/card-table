'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { findGame } from '@cardtable/templates';
import { skinOf } from '../../../home/catalog';
import { Create } from '../../../lobby/Create';
import { normalizeCode } from '../../../lobby/api';

/** `/create` (pick any game) or `/create?t=GAME` (picked on the home page); `&room=CODE` = the next game for that room. */
export default function CreatePage() {
  const router = useRouter();
  const [game, setGame] = useState<string | null | undefined>(undefined);
  const [room, setRoom] = useState<string>();
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setGame(q.get('t'));
    setRoom(normalizeCode(q.get('room') ?? '') ?? undefined);
  }, []);
  if (game === undefined) return <main className="loading">Loading…</main>;
  return (
    <main className="home" data-skin={skinOf(game ? findGame(game)?.game.id : null)}>
      <a href={room ? `/?room=${room}` : '/'} className="back-link">
        ← All games
      </a>
      <Create game={game ?? undefined} room={room} onCreated={(code) => router.push(`/room#${code}`)} />
    </main>
  );
}
