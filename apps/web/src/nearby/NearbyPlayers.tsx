'use client';
import { track } from '../analytics';
import { getProfile, setPref, usePrefs } from '../profile';
import { hueOf, initials } from '../table/model';
import type { InviteState, NearbyClient } from './client';
import { useNearby } from './useNearby';

const label = (s: InviteState, name: string) =>
  ({ invited: 'Invited…', joining: `${name} said yes · Joining`, declined: `${name} said no · Declined`, wait: 'Wait a few seconds' })[s];

/** GM lobby: people using Card Table on the same network, each with an Invite button. They still have to accept. */
export function NearbyPlayers({ code, gameName, from, client }: { code: string; gameName: string; from?: string; client?: NearbyClient }) {
  const { people, sent, visible, open, client: c } = useNearby(client);
  const prefs = usePrefs();
  return (
    <section className="nearby" aria-label="Nearby (same network)">
      <h2>Nearby (same network)</h2>
      {prefs && !prefs.nearbyNoted && visible && (
        <p className="nearby-note">
          People using Card Table on the same network can see your name. Turn off in profile.{' '}
          <button type="button" className="btn small" onClick={() => setPref('nearbyNoted', true)}>
            OK
          </button>
        </p>
      )}
      {people.length === 0 ? (
        <p className="nearby-empty">{open ? 'Nobody else on this Wi-Fi has Card Table open right now.' : 'Looking for people on this network…'}</p>
      ) : (
        <ul className="nearby-list">
          {people.map((p) => {
            const s = sent[p.id];
            return (
              <li key={p.id}>
                <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(p.name) }}>
                  {initials(p.name)}
                </span>
                <span className="nearby-name">{p.name}</span>
                {s && <span className={`nearby-state ${s}`}>{label(s, p.name)}</span>}
                {s !== 'joining' && (
                  <button type="button" className="btn small" onClick={() => (track('nearby_invite_sent'), c.invite(p.id, code, gameName, from || getProfile().name || 'The host'))}>
                    {s ? 'Invite again' : 'Invite'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="nearby-fine">On mobile data many strangers can share one network, so check the name. They must accept your invite.</p>
      <div className="form">
        <label className="pref-row option">
          <input type="checkbox" checked={visible} onChange={(e) => setPref('nearbyVisible', e.target.checked)} />
          <span>
            <strong>Show me to people on this network</strong>
          </span>
        </label>
      </div>
    </section>
  );
}
