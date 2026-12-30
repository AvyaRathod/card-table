'use client';
import { type ReactNode, createContext, useContext, useMemo } from 'react';
import { FACES, faceOf, facesOf } from './faces';

const Faces = createContext<Record<string, number>>({});

/** Everyone at one table: inside it no two people share a picture (up to 24), and each keeps theirs from lobby to leaderboard. */
export function TableFaces({ people, children }: { people: readonly { id: string; name: string }[]; children: ReactNode }) {
  const key = people.map((p) => `${p.id}:${p.name}`).join('|');
  const faces = useMemo(() => facesOf(people), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Faces value={faces}>{children}</Faces>;
}

/** A player's round picture (public/avatars, part of the app: nothing is fetched from elsewhere). The name is always written next to it. */
export function Avatar({ name, seat, small, host }: { name: string; seat?: string; small?: boolean; /** A bold ring: this is the host. */ host?: boolean }) {
  const faces = useContext(Faces);
  const n = (seat && faces[seat]) || faceOf(name);
  return (
    <span className={`avatar${small ? ' small' : ''}${host ? ' ring' : ''}`} aria-hidden="true">
      <img src={`/avatars/${Math.min(FACES, n)}.svg`} alt="" width={96} height={96} draggable={false} />
    </span>
  );
}
