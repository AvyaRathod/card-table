'use client';
import { useState } from 'react';
import { useDismiss } from '../dismiss';
import { getPrefs, setPref } from '../profile';
import { backdrop } from '../table/backdrop';
import { type RoomRole, quitRoom, roomRole } from './api';
import { db, forgetSeat } from './db';

// One phone, one room: before it makes another, it closes (or leaves) the one it is in.

export type MyRoom = { code: string; token: string; role: NonNullable<RoomRole> };

const forget = async (code: string) => {
  if (getPrefs().lastRoom?.code === code) setPref('lastRoom', undefined);
  await forgetSeat(code);
};

/** The rooms this phone is in now. Usually one at most; phones from before this rule may hold more. Seats in rooms that are over are forgotten. */
export async function myRooms(): Promise<MyRoom[]> {
  const rooms = await Promise.all(
    (await db.seats.toArray()).map(async ({ code, token }) => {
      if (!token) return []; // only asked to join
      const role = await roomRole(code, token);
      if (role) return [{ code, token, role }];
      await forget(code);
      return [];
    }),
  );
  return rooms.flat();
}

/** "You are already in a room": close it and go on (`onFree`), go back to it, or leave things as they are. */
export function OneRoom({ rooms, onFree, onClose }: { rooms: MyRoom[]; onFree: () => void; onClose: () => void }) {
  useDismiss(onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const table = rooms.find((r) => r.role === 'table');
  const many = rooms.length > 1;
  const hosts = rooms.some((r) => r.role === 'host');
  const back = table ?? rooms[0]!;
  const title = many && !table ? `You are already in ${rooms.length} rooms` : 'You are already in a room';
  const quit = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const { code, token } of rooms) {
        await quitRoom(code, token);
        await forget(code);
      }
      onFree();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet one-room" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={(el) => void (el && !el.contains(document.activeElement) && el.focus())}>
        <h2>{title}</h2>
        {table ? (
          <p>Room {table.code} belongs to your table at the cafe. Leave the table first to create a room of your own.</p>
        ) : (
          <p>
            Do you want to {hosts ? 'close' : 'leave'} {many ? `rooms ${rooms.map((r) => r.code).join(', ')}` : `room ${back.code}`} and create a new one?{hosts && ` This ends the game for everyone in ${many ? 'the rooms you host' : 'it'}.`}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {!table && (
          <button type="button" className="btn primary-btn" disabled={busy} onClick={() => void quit()}>
            {busy ? 'One moment…' : `${hosts ? 'Close' : 'Leave'} ${many ? 'them' : 'it'} and create a new one`}
          </button>
        )}
        <a className={`btn${table ? ' primary-btn' : ''}`} href={`/room#${back.code}`}>
          Go back to room {back.code}
        </a>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
