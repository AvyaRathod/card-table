'use client';
import type { CafeNetwork, CafeSettings } from '@cardtable/schema';
import { type FormEvent, useEffect, useState } from 'react';
import { cafeApi } from './lib';
import { NoteLine, SaveBar, changed, useAction, useUnsaved } from './parts';

type Networks = { networks: CafeNetwork[]; here: boolean };
const MAX_NETWORKS = 5;
const fieldsOf = (c: CafeSettings) => ({ wifi: c.wifi, wifiOnCard: c.wifiOnCard });

/** The guest Wi-Fi: what guests are shown, and which network counts as being at the cafe. */
export function Wifi({ cafe, onCafe }: { cafe: CafeSettings; onCafe: (c: CafeSettings) => void }) {
  const [name, setName] = useState(cafe.wifi?.name ?? '');
  const [password, setPassword] = useState(cafe.wifi?.password ?? '');
  const [open, setOpen] = useState(cafe.wifi?.password === '');
  const [wifiOnCard, setOnCard] = useState(cafe.wifiOnCard);
  const { busy, note, setNote, run } = useAction();
  const edit = changed(fieldsOf(cafe), { wifi: name ? { name, password: open ? '' : password } : null, wifiOnCard: wifiOnCard && !!name });
  const dirty = Object.keys(edit).length > 0;
  useUnsaved(dirty);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const saved = await cafeApi<CafeSettings>(cafe.id, 'PATCH', '', edit);
      onCafe(saved);
      setOnCard(saved.wifiOnCard);
      return saved.wifi && saved.wifiOnCard ? 'Saved. Cards you’ve already printed don’t change: print them again under Tables.' : 'Saved.';
    });
  };
  const touched = <T,>(set: (v: T) => void) => (v: T) => (set(v), setNote(null));
  return (
    <div className="setup">
      <p className="lead">Optional, but it helps: guests on your Wi-Fi can start a table without any other check.</p>
      <form id="wifi" className="form" onSubmit={submit}>
        <p className="pc-warn">
          <strong>Use your guest network, never the one your till or office uses.</strong> Anyone with a table’s QR code can see this password.
        </p>
        <label>
          Guest Wi-Fi name
          <input value={name} onChange={(e) => touched(setName)(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Leave empty to show no Wi-Fi" />
        </label>
        {name && (
          <>
            {!open && (
              <label>
                Password
                <input required minLength={8} maxLength={63} value={password} onChange={(e) => touched(setPassword)(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              </label>
            )}
            <label className="option">
              <input type="checkbox" checked={open} onChange={(e) => touched(setOpen)(e.target.checked)} />
              <span>It has no password</span>
            </label>
            <label className="option">
              <input type="checkbox" checked={wifiOnCard} onChange={(e) => touched(setOnCard)(e.target.checked)} />
              <span>
                Print a “Join our Wi-Fi” code on the table cards
                <small className="muted pc-block">If you change the password, you’ll have to print the cards again.</small>
              </span>
            </label>
          </>
        )}
      </form>
      <Here cafeId={cafe.id} />
      <SaveBar form="wifi" note={note} busy={busy} disabled={!dirty} />
    </div>
  );
}

/** Saving the network this phone is on, so guests on it are recognised. */
function Here({ cafeId }: { cafeId: string }) {
  const [data, setData] = useState<Networks | null>(null);
  const [label, setLabel] = useState('Guest Wi-Fi');
  const { busy, note, run } = useAction();
  const call = (method: 'GET' | 'POST' | 'DELETE', path = '', body?: unknown) => cafeApi<Networks>(cafeId, method, `/networks${path}`, body);
  const load = () => run(async () => setData(await call('GET')));
  useEffect(() => void load(), [cafeId]);
  return (
    <section className="form admin-add" aria-labelledby="here-title">
      <h2 id="here-title">Recognise your Wi-Fi</h2>
      <p className="muted pc-tight">Join the guest Wi-Fi on this phone, then tap the button once. Guests on that Wi-Fi are then known to be here.</p>
      <p className="pc-warn">
        Be at the cafe, on the <strong>guest</strong> network. Not on mobile data, and not on the staff Wi-Fi: the wrong one would let in strangers or keep out guests.
      </p>
      {data?.networks.length ? (
        <ul className="admin-items">
          {data.networks.map((n) => (
            <li key={n.id}>
              <span className="pc-grow">
                {n.label} <small className="muted">saved {new Date(n.addedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</small>
              </span>
              <button
                type="button"
                className="btn small"
                aria-label={`Remove ${n.label}`}
                disabled={busy}
                onClick={() => confirm(`Remove ${n.label}? Guests on it will be asked for their location or a code from staff.`) && void run(async () => (setData(await call('DELETE', `/${n.id}`)), 'Removed.'))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {data?.here ? (
        <p className="pc-tight">✓ This phone is on a saved network now.</p>
      ) : data && data.networks.length >= MAX_NETWORKS ? (
        <p className="pc-tight">You’ve saved {MAX_NETWORKS}, the most there can be. Remove one to add another.</p>
      ) : (
        data && (
          <>
            <label>
              Call it
              <input maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            <button
              type="button"
              className="btn"
              disabled={busy || !label.trim()}
              onClick={() => confirm('Is this phone on the guest Wi-Fi right now, with no mobile data and no VPN?') && void run(async () => (setData(await call('POST', '', { label })), 'Saved. Guests on this Wi-Fi are recognised from now on.'))}
            >
              This phone is on our Wi-Fi
            </button>
          </>
        )
      )}
      <NoteLine note={note} />
      {!data && note && (
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      )}
    </section>
  );
}
