import type { StaffMsg, StaffTable } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { isSignedIn } from '../auth/auth';
import { userApi } from '../lobby/api';
import { SERVER_URL, WsTransport } from '../net/ws';

const PING_MS = 20_000;
export const toSignIn = () => window.location.replace(`/signin?next=${encodeURIComponent(`/staff${window.location.search}`)}`);

/** `at` = when it came, so clocks can run on from there. */
export type Floor = { tables: StaffTable[] | null; at: number; live: boolean; error: string | null };
const NONE: Floor = { tables: null, at: 0, live: false, error: null };

/** The cafe's tables, live. Each connection needs a new ticket; a line that has gone quiet is dropped and made again. */
export function useFloor(cafeId: string | null): Floor {
  const [floor, setFloor] = useState(NONE);
  useEffect(() => {
    if (!cafeId) return;
    setFloor(NONE);
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let attempt = 0;
    let busy = false;
    let stopped = false;
    const again = (error: string | null) => {
      if (stopped) return;
      setFloor((f) => ({ ...f, live: false, error }));
      clearTimeout(timer);
      timer = setTimeout(() => void open(), WsTransport.delay(attempt++, Math.random));
    };
    const open = async () => {
      if (busy || ws || stopped) return;
      busy = true;
      const ticket = await userApi<{ ticket: string }>('POST', `/partner/api/${cafeId}/floor/ticket`).then(
        (r) => r.ticket,
        (e: Error) => {
          if (!isSignedIn()) toSignIn();
          again(e.message);
          return null;
        },
      );
      busy = false;
      if (!ticket || stopped) return;
      const mine = new WebSocket(`${SERVER_URL.replace(/^http/, 'ws')}/tables/api/staff-ws?cafe=${cafeId}`);
      ws = mine;
      let heard = true;
      const drop = () => {
        if (ws !== mine) return;
        ws = null;
        clearInterval(ping);
        mine.close();
        again(null);
      };
      mine.onopen = () => {
        mine.send(JSON.stringify({ type: 'hello', ticket }));
        ping = setInterval(() => {
          if (!heard) return drop();
          heard = false;
          mine.send('ping');
        }, PING_MS);
      };
      mine.onmessage = (e) => {
        heard = true;
        if (e.data === 'pong') return;
        const msg = JSON.parse(String(e.data)) as StaffMsg;
        if (msg.type !== 'floor') return;
        attempt = 0;
        setFloor({ tables: msg.tables, at: Date.now(), live: true, error: null });
      };
      mine.onclose = drop;
    };
    /** Back in front or online again: don't wait out the pause. */
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      attempt = 0;
      void open();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    void open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(ping);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      const last = ws;
      ws = null;
      last?.close();
    };
  }, [cafeId]);
  return floor;
}
