'use client';
import type { CafeRow } from '@cardtable/schema';
import { type FormEvent, useEffect, useState } from 'react';
import { adminApi } from '../lobby/api';
import { cafeAddress } from '../net/server';
import { AllNumbers } from '../numbers/AllNumbers';
import { cafeApi } from '../partner/lib';
import { LoyaltySwitch } from './LoyaltySwitch';
import { CurrencySelect, InviteLink, NoteLine, TimezoneSelect, useAction } from '../partner/parts';

/** "Café Ünïque & Co" → "cafeuniqueco": short to say, and good as a subdomain later. */
export const slugOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f’']/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 40);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Partner cafes: add one, send its owner an invite, open its settings, pause it. */
export function Cafes() {
  const [cafes, setCafes] = useState<CafeRow[] | null>(null);
  const [invite, setInvite] = useState<{ cafeId: string; token: string; expiresAt: string } | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState<string | null>(null); // null: follows the name
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [currency, setCurrency] = useState('INR');
  const { busy, note, run } = useAction();
  const load = () => run(async () => setCafes((await adminApi<{ cafes: CafeRow[] }>('GET', '/cafes')).cafes));
  useEffect(() => void load(), []);
  const address = slug ?? slugOf(name);
  const add = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const row = await adminApi<CafeRow>('POST', '/cafes', { name, slug: address, timezone, currency });
      setCafes((all) => [row, ...(all ?? [])]);
      setName('');
      setSlug(null);
      return `${row.name} added. Next: tap Invite link and send it to the owner. They read and sign the agreement first.`;
    });
  };
  const pause = (c: CafeRow) => {
    const status = c.status === 'active' ? 'paused' : 'active';
    if (status === 'paused' && !confirm(`Pause ${c.name}? Its QR codes stop working and its team can’t change anything until you turn it back on.`)) return;
    void run(async () => {
      const row = await adminApi<CafeRow>('PATCH', `/cafes/${c.id}`, { status });
      setCafes((all) => all?.map((x) => (x.id === row.id ? row : x)) ?? null);
      return `${row.name} is ${status === 'paused' ? 'paused' : 'on again'}.`;
    });
  };
  if (!cafes)
    return note ? (
      <>
        <NoteLine note={note} />
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </>
    ) : (
      <p className="muted">Loading…</p>
    );
  return (
    <>
      <p className="lead">{cafes.length ? 'Each cafe sets up its own look, games and tables.' : 'No cafes yet. Add the first one here, then send its owner an invite link.'}</p>
      <LoyaltySwitch />
      <NoteLine note={note} />
      <ul className="admin-games" aria-label="Cafes">
        {cafes.map((c) => (
          <li key={c.id} className={c.status === 'paused' ? 'off' : undefined}>
            <span className="admin-game">
              <strong>
                {c.name}
                {c.status === 'paused' && <span className="badge">Paused</span>}
              </strong>
              <small>
                {cafeAddress(c.slug)} · {count(c.tables, 'table')} · {c.admins ? count(c.admins, 'admin') : 'nobody runs it yet'} · {c.agreedAt ? 'agreement signed' : 'agreement not signed'}
              </small>
            </span>
            <span className="pc-buttons">
              <button
                type="button"
                className="btn small"
                aria-label={`Invite link for ${c.name}`}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setInvite(null);
                    setInvite({ cafeId: c.id, ...(await cafeApi<{ token: string; expiresAt: string }>(c.id, 'POST', '/invites', { role: 'admin' })) });
                  })
                }
              >
                Invite link
              </button>
              <a className="btn small" href={`/partner#${c.id}`} aria-label={`Open ${c.name}`}>
                Open
              </a>
              <button type="button" className="btn small" aria-label={`${c.status === 'active' ? 'Pause' : 'Turn on'} ${c.name}`} disabled={busy} onClick={() => pause(c)}>
                {c.status === 'active' ? 'Pause' : 'Turn on'}
              </button>
            </span>
            {invite?.cafeId === c.id && <InviteLink key={invite.token} cafe={c.name} role="admin" token={invite.token} expiresAt={invite.expiresAt} />}
          </li>
        ))}
      </ul>
      {cafes.length > 0 && <AllNumbers />}
      <form className="form admin-add" aria-labelledby="add-cafe" onSubmit={add}>
        <h2 id="add-cafe">Add a cafe</h2>
        <label>
          Name
          <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hop House" />
        </label>
        <label>
          Its address
          <input required minLength={3} maxLength={40} pattern="[a-z0-9\-]+" title="Small letters, numbers and dashes" value={address} onChange={(e) => setSlug(e.target.value)} autoCapitalize="off" spellCheck={false} />
          <small className="muted">
            {cafeAddress(address || '…')} (3 to 40 small letters, numbers and dashes)
          </small>
        </label>
        <label>
          Time zone
          <TimezoneSelect value={timezone} onChange={setTimezone} />
        </label>
        <label>
          Currency
          <CurrencySelect value={currency} onChange={setCurrency} />
        </label>
        <button type="submit" className="btn primary-btn" disabled={busy || !name.trim()}>
          Add cafe
        </button>
      </form>
    </>
  );
}
