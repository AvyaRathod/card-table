'use client';
import type { StaffTable } from '@cardtable/schema';
import { nameOfGame } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { isSignedIn, signOut } from '../auth/auth';
import { RecentBills } from '../bills/StaffBill';
import { me, userApi } from '../lobby/api';
import { Redeem } from '../offers/Redeem';
import { TableSheet } from './TableSheet';
import { toSignIn, useFloor } from './useFloor';
import { clock, lasting, phonesText, spaced } from './words';

type Who = { admin: boolean; cafes: { id: string; name: string; role?: string }[]; cafe: string | null };

/** What needs someone first: the bill asked for, then a bill to be paid, then whoever has been here longest; then tables waiting for a code, then free ones, in the cafe's own order. */
export function inOrder(tables: readonly StaffTable[]): StaffTable[] {
  const rank = (t: StaffTable) => (t.session?.bill?.status === 'requested' ? 0 : t.session?.bill?.status === 'ready' ? 1 : t.session ? 2 : t.state === 'locked' || t.openingCode ? 3 : 4);
  return [...tables].sort((a, b) => rank(a) - rank(b) || (a.session && b.session ? Date.parse(a.session.since) - Date.parse(b.session.since) : 0));
}

/** `/staff[?cafe=<id>]`: the cafe's tables, live, for one hand on a phone. */
export function Staff() {
  const [who, setWho] = useState<Who | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cafe = who?.cafe ?? null;
  const floor = useFloor(cafe);
  const [picked, setPicked] = useState<string | null>(null);
  const [, tick] = useState(0);

  const load = async () => {
    setError(null);
    if (!isSignedIn()) return toSignIn();
    const user = await me();
    if (!user) return isSignedIn() ? setError('Could not reach the server.') : toSignIn();
    const cafes: Who['cafes'] = [...(user.cafes ?? [])];
    const asked = new URLSearchParams(window.location.search).get('cafe');
    const admin = user.role === 'admin';
    // A super admin may open any cafe by its id, and isn't among its people.
    if (admin && asked && !cafes.some((c) => c.id === asked))
      try {
        cafes.push(await userApi<{ id: string; name: string }>('GET', `/partner/api/${encodeURIComponent(asked)}`));
      } catch (e) {
        return setError((e as Error).message);
      }
    setWho({ admin, cafes, cafe: (cafes.find((c) => c.id === asked) ?? cafes[0])?.id ?? null });
  };
  useEffect(() => void load(), []);
  // "12 min" moves on by itself.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);

  const change = (id: string) => {
    history.replaceState(history.state, '', `/staff?cafe=${id}`);
    setPicked(null);
    setWho((w) => w && { ...w, cafe: id });
  };

  if (error)
    return (
      <main className="home work ph-no-capture">
        <p role="alert">{error}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </main>
    );
  if (!who) return <main className="loading work ph-no-capture">Loading…</main>;

  const out = (
    <button type="button" className="link" onClick={() => void signOut().then(toSignIn)}>
      Sign out
    </button>
  );
  if (!cafe)
    return (
      <main className="home work ph-no-capture">
        <h1>Tables</h1>
        <p className="lead">This account doesn’t work for a cafe yet.</p>
        {who.admin ? (
          <p>
            Open a cafe’s tables from the <a href="/admin">admin page</a>.
          </p>
        ) : (
          <p>Ask your manager for an invite link and open it on this phone. Then come back here.</p>
        )}
        <p>{out}</p>
      </main>
    );

  const tables = floor.tables && inOrder(floor.tables);
  const busy = tables?.filter((t) => t.state !== 'free' || t.openingCode) ?? [];
  const free = tables?.filter((t) => !busy.includes(t)) ?? [];
  const open = tables?.find((t) => t.id === picked);
  return (
    <main className="home staff work ph-no-capture">
      <header className="staff-head">
        <h1>{who.cafes.length > 1 ? 'Tables' : who.cafes[0]!.name}</h1>
        {(who.admin || who.cafes.find((c) => c.id === cafe)?.role === 'admin') && (
          <a className="btn small" href={`/partner#${cafe}`}>
            Cafe settings
          </a>
        )}
        {out}
      </header>
      {who.cafes.length > 1 && (
        <label className="admin-field">
          Cafe
          <select value={cafe} onChange={(e) => change(e.target.value)}>
            {who.cafes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Line live={floor.live} loaded={!!tables} error={floor.error} />
      <Redeem key={`redeem ${cafe}`} cafeId={cafe} />
      {tables && !tables.length && (
        <>
          <p>There are no tables yet.</p>
          <p className="muted">Your cafe’s admin adds them. They appear here by themselves.</p>
        </>
      )}
      {!!tables?.length && (
        <>
          <h2>{busy.length ? `Busy (${busy.length})` : 'No table is busy'}</h2>
          {!busy.length && <p className="muted">A table moves up here when a guest scans its QR. Tap a table below to open it yourself.</p>}
          <ul className="staff-busy">
            {busy.map((t) => (
              <li key={t.id}>
                <BusyTable table={t} onOpen={() => setPicked(t.id)} />
              </li>
            ))}
          </ul>
          {!!free.length && <h2>Free ({free.length})</h2>}
          <ul className="staff-free">
            {free.map((t) => (
              <li key={t.id}>
                <button type="button" className="staff-table" onClick={() => setPicked(t.id)}>
                  <strong>{t.label}</strong>
                  <small>{t.seats ? (t.seats === 1 ? '1 seat' : `${t.seats} seats`) : 'Free'}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <RecentBills key={`bills ${cafe}`} cafeId={cafe} />
      {open && <TableSheet key={open.id} cafeId={cafe} table={open} at={floor.at} live={floor.live} onClose={() => setPicked(null)} />}
    </main>
  );
}

/** Whether what is on the screen is true right now. */
function Line({ live, loaded, error }: { live: boolean; loaded: boolean; error: string | null }) {
  return (
    <p className={live ? 'staff-line live' : 'staff-line'} role="status">
      {live ? 'Live' : loaded ? 'Reconnecting… This list may be out of date.' : error ? 'Trying again…' : 'Loading the tables…'}
      {!live && error && ` ${error}`}
    </p>
  );
}

function BusyTable({ table: t, onOpen }: { table: StaffTable; onOpen: () => void }) {
  const s = t.session;
  const bill = s?.bill?.status;
  return (
    <button type="button" className={`staff-table${bill === 'requested' ? ' wants' : ''}`} onClick={onOpen}>
      <span className="staff-what">
        <strong>{t.label}</strong>
        {bill === 'requested' && <b className="badge">Wants the bill</b>}
        {bill === 'ready' && <b className="badge">Bill ready</b>}
        {s ? (
          <>
            <span>
              {lasting(Date.now() - Date.parse(s.since))} · {s.phones.length ? phonesText(s.phones.length) : 'no phones now'}
            </span>
            {s.game && <span>Playing {nameOfGame(s.game) ?? 'a game'}</span>}
          </>
        ) : (
          <span>{t.lockedUntil ? `Locked until ${clock(t.lockedUntil)}` : 'Waiting for guests'}</span>
        )}
      </span>
      {(s || t.openingCode) && (
        <span className="staff-code">
          <small>{s ? 'Table code' : 'Opening code'}</small>
          {spaced(s ? s.code : t.openingCode!.code)}
        </span>
      )}
    </button>
  );
}
