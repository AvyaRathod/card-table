'use client';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { BillBanner } from '../bills/GuestBill';
import { gainText } from '../loyalty/Loyalty';
import { WORK, setTheme } from '../theme/theme';
import { getCafe, imageUrl, refreshCafe, useCafe } from './look';
import { changed, closeOver, useTable } from './seat';

const OVER = {
  paid: { title: 'Thank you!', text: 'Your bill is paid. You can finish your game.' },
  cleared: { title: 'Your table is closed', text: 'You can finish your game. To open a table again, scan its QR.' },
  idle: { title: 'Your table is closed', text: 'Nobody was here for a while. To open it again, scan the QR on the table.' },
  restarted: { title: 'Staff restarted this table', text: 'Still here? Ask staff for a code, then scan the QR on the table.' },
  removed: { title: 'You are no longer at this table', text: 'If that’s a mistake, scan the QR on the table and ask your friends for the new code.' },
} as const;

/** Around every page: the cafe's look, and the live link of a phone that is at a partner cafe's table. */
export function CafeShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const cafe = useCafe();
  const { over } = useTable();
  useEffect(() => void changed(), [path]); // a room's look is for the room page only
  // getCafe, not `cafe`: that one is empty during the first paint, and would take the remembered look off for a moment.
  useEffect(() => {
    const c = WORK.test(path) ? null : getCafe();
    setTheme(c?.theme ?? null, c?.logo ? imageUrl(c.logo) : null);
  }, [cafe, path]);
  useEffect(() => void refreshCafe(), []);
  const text = over && over.why !== 'left' && OVER[over.why];
  return (
    <>
      {children}
      <BillBanner />
      {text && (
        <div className="invite-toast" role="status">
          <p>
            <strong>{text.title}</strong> {over.label}, {over.cafe}. {text.text} {over.loyalty && gainText(over.loyalty)}
          </p>
          {over.night && (
            <details className="table-night">
              <summary>Your table’s leaderboard</summary>
              <ol>
                {over.night.scores.map((s) => (
                  <li key={s.seat}>
                    {s.name}: {s.wins} {s.wins === 1 ? 'win' : 'wins'}
                  </li>
                ))}
              </ol>
            </details>
          )}
          <div className="invite-buttons">
            <button type="button" className="primary" onClick={closeOver}>
              OK
            </button>
          </div>
        </div>
      )}
    </>
  );
}
