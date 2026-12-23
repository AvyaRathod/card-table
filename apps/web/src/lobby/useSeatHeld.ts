'use client';
import type { LobbySeat } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { WsTransport } from '../net/ws';
import { getSeat } from './db';

/**
 * While the host is on another page choosing the room's next game: stay connected, so the others don't see the host as
 * gone (and nobody takes over). Returns who is at the table; null until known.
 */
export function useSeatHeld(code: string | null | undefined): LobbySeat[] | null {
  const [seats, setSeats] = useState<LobbySeat[] | null>(null);
  useEffect(() => {
    if (!code) return;
    let t: WsTransport | undefined;
    let live = true;
    void getSeat(code).then((r) => {
      if (!live || !r?.token) return;
      t = new WsTransport({ code, seatToken: r.token });
      t.onMessage((m) => m.type === 'lobby' && setSeats(m.seats));
    });
    return () => {
      live = false;
      t?.close();
    };
  }, [code]);
  return seats;
}
