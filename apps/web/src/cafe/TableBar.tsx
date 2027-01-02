'use client';
import type { Wifi } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import { BillAsk } from '../bills/GuestBill';
import { useDismiss } from '../dismiss';
import { LoyaltyBox, LoyaltySheet, useLoyaltyPrompt } from '../loyalty/Loyalty';
import { OfferList, OfferSpot } from '../offers/OfferSpot';
import { backdrop } from '../table/backdrop';
import { useCafe } from './look';
import { goToRoom, leaveTable, nav, troubleText, useTable } from './seat';

/** "35 min", "1 h 5 min". */
export function stayText(since: string, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** An action that asks the server: its button waits, and what went wrong shows. */
export function useAsk() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = (move: () => Promise<unknown>) => () => {
    setBusy(true);
    setError(null);
    move().then(
      () => setBusy(false),
      (e: unknown) => (setError(troubleText(e)), setBusy(false)),
    );
  };
  return { busy, error, ask };
}

/**
 * "Table 7 · code 4821", which opens the table sheet. For the home page, the lobby and between games only: never where a
 * turn is played. `back`: also a way to the group's room (left out in that room). Nothing for a phone that is not at a table.
 * A due offer shows here too, except above a finished game (`offers` off), where LiveTable shows it once the winner was seen.
 */
export function TableBar({ back = false, offers = true, className = '' }: { back?: boolean; offers?: boolean; className?: string }) {
  const { seat, table } = useTable();
  const [open, setOpen] = useState(false);
  const { busy, error, ask } = useAsk();
  const [loyalty, loyaltyDone] = useLoyaltyPrompt();
  if (!seat) return null;
  return (
    <>
      <div className={`table-bar ph-no-capture ${className}`}>
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <strong>{table?.label ?? seat.label}</strong> · code <b>{table?.code ?? seat.code}</b>
        </button>
        {back && (table ? table.roomCode : seat.room) && (
          <button type="button" className="table-bar-go" disabled={busy} onClick={ask(goToRoom)}>
            {busy ? 'One moment…' : 'Go to our game ›'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {open && <TableSheet onClose={() => setOpen(false)} />}
      {offers && (loyalty && !open ? <LoyaltySheet onClose={loyaltyDone} /> : <OfferSpot />)}
    </>
  );
}

function TableSheet({ onClose }: { onClose: () => void }) {
  const { seat, table, online } = useTable();
  const { busy, error, ask } = useAsk();
  const [, tick] = useState(0);
  useDismiss(onClose);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!seat) return null;
  const label = table?.label ?? seat.label;
  const leave = async () => {
    if (!confirm(`Leave ${label}? To come back, you scan the QR and type the table code again.${table?.loyalty?.me ? ' You won’t get points for this visit.' : ''}`)) return;
    await leaveTable();
    nav.go('/');
  };
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet table-sheet ph-no-capture" role="dialog" aria-modal="true" aria-label={label}>
        <header className="sheet-head">
          <h2>
            {label} at {seat.cafe.name}
          </h2>
          <button type="button" className="btn small" onClick={onClose}>
            Close
          </button>
        </header>
        <Code code={table?.code ?? seat.code} />
        {!online && <p role="status">Reconnecting to your table…</p>}
        {table && (
          <p>
            Here for {stayText(table.since)} · {table.phones} {table.phones === 1 ? 'phone' : 'phones'} at this table
          </p>
        )}
        <OfferList />
        <LoyaltyBox />
        <BillAsk />
        {table?.wifi && <WifiBox wifi={table.wifi} />}
        {error && <p role="alert">{error}</p>}
        <button type="button" className="secondary" disabled={busy} onClick={ask(leave)}>
          Leave table
        </button>
      </div>
    </div>
  );
}

/** The table code in large type, and what it is for. */
export function Code({ code }: { code: string }) {
  return (
    <section className="table-code ph-no-capture" aria-label="Table code">
      <p>Tell your table this code</p>
      <strong aria-label={code.split('').join(' ')}>{code}</strong>
      <small>They scan the QR on the table and type it to join you.</small>
    </section>
  );
}

/** The cafe's guest Wi-Fi: a web page can't join it for the guest, so the name and password, ready to copy. */
export function WifiBox({ wifi, children }: { wifi: Wifi; children?: ReactNode }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    // No clipboard on an insecure address: the password is on screen to type.
    Promise.resolve(navigator.clipboard?.writeText(wifi.password) ?? Promise.reject()).then(
      () => (setCopied(true), setTimeout(() => setCopied(null), 2000)),
      () => setCopied(false),
    );
  };
  return (
    <section className="table-wifi ph-no-capture" aria-label="Free Wi-Fi">
      <p>
        Free Wi-Fi: <strong>{wifi.name}</strong>
      </p>
      {wifi.password ? (
        <p className="table-wifi-pass">
          <span>
            Password: <strong>{wifi.password}</strong>
          </span>
          <button type="button" className="btn" onClick={copy} aria-live="polite">
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
        </p>
      ) : (
        <p>No password needed.</p>
      )}
      {copied === false && <p role="status">Your browser didn’t let us copy it. Press and hold the password instead.</p>}
      <small>Join it in your phone’s Wi-Fi settings, then come back here.</small>
      {children}
    </section>
  );
}

/** At the foot of a cafe's home and lobby. */
export function PoweredBy() {
  return useCafe() && <p className="powered-by">Powered by Banter</p>;
}
