'use client';
import { tableSeat } from '../cafe/seat';
import { XP, findGame, levelOf } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { isSignedIn } from '../auth/auth';
import { type Award, onAward, sync } from '../progress';
import { XpBar } from './XpBar';

/** Sign-in that comes back to this page (the finished game, or wherever the player was). */
export const signInHere = () => `/signin?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;

/**
 * Shown once at the end of every game, as a strip above its game-over screen (never covering it): the XP it earned and the level bar. Signed out, it asks
 * the player to sign in to keep their progress and play friends. Mounted once for the whole app (app/layout.tsx); it also
 * sends games played while offline once the phone is back online.
 */
export function XpAward() {
  const [award, setAward] = useState<Award | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void sync();
    const online = () => void sync();
    window.addEventListener('online', online);
    const off = onAward((a) => (setSignedIn(isSignedIn()), setAward(a)));
    return () => (off(), window.removeEventListener('online', online));
  }, []);
  // At a cafe's table it would cover the table bar and the next game; the XP is counted all the same.
  if (!award || tableSeat()) return null;
  const { result, before, after } = award;
  const up = levelOf(after).level > levelOf(before).level;
  const close = () => setAward(null);
  return (
    <div className="xp-award-backdrop">
      <div className="overlay-box xp-award" role="dialog" aria-labelledby="xp-award-title">
        <p className="xp-award-gain" id="xp-award-title">
          +{result.xp} XP
        </p>
        <p className="muted">
          {findGame(result.gameId)?.game.name ?? 'Game'} finished{result.won ? `: you won (+${XP.win})` : ''}.
          {up ? ` Level ${levelOf(after).level}!` : ''}
        </p>
        <XpBar xp={after} />
        {signedIn ? (
          <>
            <p className="muted">Saved to your profile.</p>
            <div className="over-buttons">
              <a className="btn" href="/profile">
                View profile
              </a>
              <button type="button" className="btn primary-btn" onClick={close}>
                Continue
              </button>
            </div>
          </>
        ) : (
          <>
            <p>To save your progress and compete with your friends, please sign in.</p>
            <div className="over-buttons">
              <button type="button" className="btn" onClick={close}>
                Not now
              </button>
              <a className="btn primary-btn" href={signInHere()}>
                Sign in
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
