'use client';
import { useEffect, useRef } from 'react';
import { turnChime, unlockAudio } from '../table/sound';
import type { NearbyClient } from './client';
import { useNearby } from './useNearby';

/** Mounted once in the app layout: keeps the nearby socket open and shows invites from someone on the same network. */
export function InviteToast({ client, go = (url) => location.assign(url) }: { client?: NearbyClient; go?: (url: string) => void }) {
  const { incoming, client: c } = useNearby(client);
  const inv = incoming[0];
  const seen = useRef(0);

  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);
  useEffect(() => {
    if (incoming.length > seen.current) turnChime();
    seen.current = incoming.length;
  }, [incoming.length]);

  if (!inv) return null;
  return (
    <div className="invite-toast" role="alertdialog" aria-label="Game invite">
      <p>
        <strong>{inv.from}</strong> invites you to play <strong>{inv.game}</strong>
      </p>
      <div className="invite-buttons">
        <button
          type="button"
          className="primary"
          onClick={() => {
            c.reply(inv, true);
            go(`/join#${inv.code}`); // the join form prefills the code and your profile name; the GM still lets you in
          }}
        >
          Join
        </button>
        <button type="button" className="btn" onClick={() => c.reply(inv, false)}>
          No thanks
        </button>
      </div>
    </div>
  );
}
