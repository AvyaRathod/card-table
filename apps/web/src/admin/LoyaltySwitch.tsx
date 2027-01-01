'use client';
import { useEffect, useState } from 'react';
import { adminApi } from '../lobby/api';
import { NoteLine, useAction } from '../partner/parts';

/** Every cafe's loyalty programme, on or off at once. Off until switched on here. */
export function LoyaltySwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const { busy, note, run } = useAction();
  useEffect(() => void run(async () => setOn((await adminApi<{ on: boolean }>('GET', '/loyalty')).on)), []);
  const flip = (to: boolean) =>
    run(async () => {
      setOn((await adminApi<{ on: boolean }>('PUT', '/loyalty', { on: to })).on);
      return to ? 'Loyalty is open. Now switch it on in a cafe’s settings, under Loyalty.' : 'Loyalty is off at every cafe. Tables pick it up within a minute.';
    });
  return (
    <section className="form" aria-label="Loyalty programme">
      <label className="option">
        <input type="checkbox" checked={on === true} disabled={busy || on === null} onChange={(e) => void flip(e.target.checked)} />
        <span>
          Loyalty programme
          <small className="muted pc-block">Off: no cafe or guest sees anything about it. On: each cafe gets a Loyalty page and decides for itself.</small>
        </span>
      </label>
      <NoteLine note={note} />
    </section>
  );
}
