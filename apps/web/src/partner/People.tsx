'use client';
import type { CafePeople, CafeRole, CafeSettings } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { cafeApi } from './lib';
import { InviteLink, NoteLine, ROLE, useAction } from './parts';

/** Who works on this cafe's page, and links that let more people in. */
export function People({ cafe }: { cafe: CafeSettings }) {
  const [people, setPeople] = useState<CafePeople | null>(null);
  const [fresh, setFresh] = useState<{ role: CafeRole; token: string; expiresAt: string } | null>(null);
  const { busy, note, run } = useAction();
  const load = async () => setPeople(await cafeApi<CafePeople>(cafe.id, 'GET', '/people'));
  useEffect(() => void run(load), [cafe.id]);
  const invite = (role: CafeRole) =>
    void run(async () => {
      setFresh(null);
      setFresh({ role, ...(await cafeApi<{ token: string; expiresAt: string }>(cafe.id, 'POST', '/invites', { role })) });
      await load();
    });
  if (!people)
    return note ? (
      <>
        <NoteLine note={note} />
        <button type="button" className="btn" onClick={() => void run(load)}>
          Try again
        </button>
      </>
    ) : (
      <p className="muted">Loading…</p>
    );
  return (
    <>
      <p className="lead">Everyone here signs in with their own mobile number. Never share one account.</p>
      <NoteLine note={note} />
      <ul className="admin-games ph-no-capture" aria-label="People">
        {people.members.map((m) => (
          <li key={m.userId}>
            <span className="admin-game">
              <strong className="pc-email">
                {m.account}
                {m.you && ' (you)'}
              </strong>
              <small>{m.role === 'admin' ? 'Cafe admin' : 'Staff'}</small>
            </span>
            <button
              type="button"
              className="btn small"
              aria-label={m.you ? `Leave ${cafe.name}` : `Remove ${m.account}`}
              disabled={busy}
              onClick={() =>
                confirm(m.you ? `Leave ${cafe.name}? You’ll need a new invite to come back.` : `Remove ${m.account}? They can’t open ${cafe.name}’s pages any more.`) &&
                void run(async () => {
                  const left = await cafeApi<CafePeople>(cafe.id, 'DELETE', `/people/${m.userId}`);
                  if (m.you) return location.replace('/profile');
                  setPeople(left);
                  return `${m.account} removed.`;
                })
              }
            >
              {m.you ? 'Leave' : 'Remove'}
            </button>
          </li>
        ))}
      </ul>
      {!people.members.length && <p className="muted">Nobody yet. Send the cafe’s owner an admin invite.</p>}
      <section className="form admin-add" aria-labelledby="invite-title">
        <h2 id="invite-title">Invite someone</h2>
        {(['staff', 'admin'] as const).map((role) => (
          <div key={role} className="pc-tight">
            <button type="button" className="btn" disabled={busy} onClick={() => invite(role)}>
              {role === 'staff' ? 'Invite staff' : 'Invite a cafe admin'}
            </button>
            <small className="muted pc-block">
              {role === 'staff' ? 'Staff' : 'A cafe admin'} {ROLE[role].can}.
            </small>
          </div>
        ))}
        {fresh && <InviteLink key={fresh.token} cafe={cafe.name} {...fresh} />}
      </section>
      {people.invites.length > 0 && (
        <>
          <h2>Invites not used yet</h2>
          <ul className="admin-items">
            {people.invites.map((i) => (
              <li key={i.id}>
                <span className="pc-grow">
                  {i.role === 'admin' ? 'Cafe admin' : 'Staff'} <small className="muted">until {new Date(i.expiresAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</small>
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void run(async () => (setPeople(await cafeApi<CafePeople>(cafe.id, 'DELETE', `/invites/${i.id}`)), setFresh(null), 'Invite cancelled: its link no longer works.'))}
                >
                  Cancel invite
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
