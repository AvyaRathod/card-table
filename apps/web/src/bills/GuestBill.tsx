'use client';
import { useState } from 'react';
import { useAsk } from '../cafe/TableBar';
import { tableCall, useTable } from '../cafe/seat';
import { money } from './money';

/** In the table sheet: ask for the bill, take that back, or see that it is ready. */
export function BillAsk() {
  const { table, online } = useTable();
  const { busy, error, ask } = useAsk();
  if (!table) return null;
  const { bill } = table;
  const off = busy || !online;
  return (
    <section className="guest-bill ph-no-capture" aria-label="Your bill">
      {bill?.status === 'ready' ? (
        <>
          <p>Your bill is ready</p>
          {bill.amount !== null && <strong>{money(bill.amount, bill.currency)}</strong>}
          <small>Pay the staff the way you always do.</small>
        </>
      ) : bill ? (
        <>
          <p>You asked for the bill</p>
          <small>The staff can see it on their screen. When it’s ready, it shows here.</small>
          <button type="button" className="secondary" disabled={off} onClick={ask(() => tableCall('bill/cancel'))}>
            Not yet, we’re staying
          </button>
        </>
      ) : (
        <button type="button" className="primary" disabled={off} onClick={ask(() => tableCall('bill'))}>
          Ask for the bill
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

const SEEN = 'cardtable.billSeen';
const seen = () => {
  try {
    return sessionStorage.getItem(SEEN);
  } catch {
    return null;
  }
};

/** On every phone at the table once staff have the bill ready, on any page. Put away until the bill changes. */
export function BillBanner() {
  const { table } = useTable();
  const [closed, setClosed] = useState(seen);
  const bill = table?.bill;
  if (!table || bill?.status !== 'ready') return null;
  const which = `${table.since} ${bill.amount}`;
  if (closed === which) return null;
  const close = () => {
    try {
      sessionStorage.setItem(SEEN, which); // another page of the app doesn't show it again
    } catch {}
    setClosed(which);
  };
  return (
    <div className="invite-toast ph-no-capture" role="status">
      <p>
        <strong>Your bill is ready{bill.amount !== null && `: ${money(bill.amount, bill.currency)}`}.</strong> {table.label}. Pay the staff the way you always do.
      </p>
      <div className="invite-buttons">
        <button type="button" className="primary" onClick={close}>
          OK
        </button>
      </div>
    </div>
  );
}
