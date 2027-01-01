'use client';
import type { CafeSettings, RecentBill, StaffTable } from '@cardtable/schema';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { userApi } from '../lobby/api';
import { cafeApi } from '../partner/lib';
import { clock } from '../staff/words';
import { AmountField } from './AmountField';
import { money, parseMoney } from './money';

/** One request at a time, and what went wrong. */
function useCall() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (what: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await what().catch((e: Error) => setError(e.message));
    setBusy(false);
  };
  return { busy, error, call };
}

/** What is about to be done, in large type, before it is done. */
function Check({ title, amount, children, yes, off, onYes, onBack }: { title: string; amount: string; children: ReactNode; yes: string; off: boolean; onYes: () => void; onBack: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div className="bill-check" role="group" aria-label={title} tabIndex={-1} ref={box}>
      <p>{title}</p>
      <strong>{amount}</strong>
      <small>{children}</small>
      <div className="sheet-buttons">
        <button type="button" className="btn" onClick={onBack}>
          Go back
        </button>
        <button type="button" className="btn primary-btn" disabled={off} onClick={onYes}>
          {yes}
        </button>
      </div>
    </div>
  );
}

/** A table's bill on the staff page. Give it the session's id as key: what was typed is about this group. `off` = not now. */
export function BillBox({ cafeId, tableId, session, off }: { cafeId: string; tableId: string; session: NonNullable<StaffTable['session']>; off: boolean }) {
  const { bill } = session;
  const [cafe, setCafe] = useState<CafeSettings | null>(null);
  const [text, setText] = useState('');
  const [check, setCheck] = useState<'ready' | 'paid' | null>(null);
  const { busy, error, call } = useCall();
  // The list of tables doesn't say the currency before there is a bill, nor what the phones may show.
  const load = () => call(async () => setCafe(await cafeApi<CafeSettings>(cafeId, 'GET', '')));
  useEffect(() => void load(), [cafeId]);
  const currency = bill?.currency ?? cafe?.currency;
  const ready = bill?.status === 'ready';
  const typed = text.trim() && currency ? parseMoney(text, currency) : null;
  /** Null = there is none. */
  const amount = typeof typed === 'number' ? typed : (bill?.amount ?? null);
  const shown = amount === null || !currency ? 'No amount' : money(amount, currency);
  const send = () =>
    call(async () => {
      await userApi('POST', `/partner/api/${cafeId}/floor/tables/${tableId}/bill`, { status: check, amount });
      setCheck(null);
      setText('');
    });
  return (
    <section className="bill-box ph-no-capture" aria-label="Bill">
      <h3>Bill</h3>
      {bill?.status === 'requested' && <p className="bill-wants">They asked for the bill.</p>}
      {ready && (
        <p>
          Ready{bill.amount !== null && currency ? <>: <strong>{money(bill.amount, currency)}</strong></> : ', without an amount'}. The guests’ phones say so.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!currency ? (
        busy || !error ? (
          <p className="muted">Loading…</p>
        ) : (
          <button type="button" className="btn" onClick={() => void load()}>
            Try again
          </button>
        )
      ) : check ? (
        <Check title={check === 'paid' ? 'Paid?' : 'Is this right?'} amount={shown} yes={check === 'paid' ? 'Yes, it’s paid' : 'Yes, tell the table'} off={off || busy} onYes={() => void send()} onBack={() => setCheck(null)}>
          {check === 'paid'
            ? 'This closes the table for the next guests. A game they are still playing can go on.'
            : amount === null || cafe?.showBillAmount === false
              ? 'Their phones will say that the bill is ready, without an amount.'
              : 'Their phones will show this amount.'}
          {check === 'paid' && amount === null && ' Without an amount, this table is missing from your average bill.'}
          {check === 'paid' && !!session.loyalty?.members && (amount === null ? ' Without an amount, the loyalty members at this table get no points.' : ` ${session.loyalty.members === 1 ? 'The loyalty member' : `The ${session.loyalty.members} loyalty members`} at this table get their points.`)}
          {check === 'paid' && session.partySize === null && ' For the spend per person, go back and pick “People at the table” first.'}
        </Check>
      ) : (
        <>
          <AmountField label={ready ? 'Another amount, if it changed' : 'Amount'} currency={currency} value={text} onChange={setText} disabled={busy} />
          <div className="sheet-buttons">
            <button type="button" className={ready ? 'btn' : 'btn primary-btn'} disabled={off || busy || (typed !== null && typeof typed !== 'number') || (ready && typed === null)} onClick={() => setCheck('ready')}>
              {ready ? 'Change the amount' : 'Bill is ready'}
            </button>
            <button type="button" className={ready ? 'btn primary-btn' : 'btn'} disabled={off || busy || (typed !== null && typeof typed !== 'number')} onClick={() => setCheck('paid')}>
              Paid
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** Bills paid in the last 24 hours, to put a wrong amount right. */
export function RecentBills({ cafeId }: { cafeId: string }) {
  const [bills, setBills] = useState<RecentBill[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, error, call } = useCall();
  const load = () => call(async () => setBills((await cafeApi<{ bills: RecentBill[] }>(cafeId, 'GET', '/bills/recent')).bills));
  return (
    <details className="bill-recent ph-no-capture" onToggle={(e) => e.currentTarget.open && (setPicked(null), void load())}>
      <summary>Correct a paid bill</summary>
      {error && <p role="alert">{error}</p>}
      {!bills ? busy && <p className="muted">Loading…</p> : <p className="muted">{bills.length ? 'Paid at tables that closed in the last 24 hours. After that a bill can’t be changed.' : 'No bill was paid in the last 24 hours.'}</p>}
      <ul>
        {bills?.map((b) => (
          <li key={b.sessionId}>
            <span>
              {b.table} <small>paid at {clock(b.paidAt)}</small>
            </span>
            <strong>{b.amount === null ? 'No amount' : money(b.amount, b.currency)}</strong>
            {picked === b.sessionId ? (
              <Correct cafeId={cafeId} bill={b} onBack={() => setPicked(null)} onDone={(now) => (setPicked(null), setBills((all) => all?.map((x) => (x.sessionId === now.sessionId ? now : x)) ?? null))} />
            ) : (
              <button type="button" className="btn small" aria-label={`Correct the bill of ${b.table}, paid at ${clock(b.paidAt)}`} onClick={() => setPicked(b.sessionId)}>
                Correct
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Correct({ cafeId, bill: b, onBack, onDone }: { cafeId: string; bill: RecentBill; onBack: () => void; onDone: (now: RecentBill) => void }) {
  const [text, setText] = useState('');
  const [check, setCheck] = useState(false);
  const { busy, error, call } = useCall();
  const amount = text.trim() ? parseMoney(text, b.currency) : null;
  return (
    <div className="bill-correct">
      {error && <p role="alert">{error}</p>}
      {check && typeof amount === 'number' ? (
        <Check title={`${b.table} paid`} amount={money(amount, b.currency)} yes="Yes, correct it" off={busy} onBack={() => setCheck(false)} onYes={() => void call(async () => onDone(await cafeApi<RecentBill>(cafeId, 'PATCH', `/bills/${b.sessionId}`, { amount })))}>
          {b.amount === null ? 'No amount was entered before.' : `Instead of ${money(b.amount, b.currency)}.`} Your mobile number is kept with the change.
        </Check>
      ) : (
        <>
          <AmountField label="What they really paid" currency={b.currency} value={text} onChange={setText} />
          <div className="sheet-buttons">
            <button type="button" className="btn" onClick={onBack}>
              Go back
            </button>
            <button type="button" className="btn primary-btn" disabled={typeof amount !== 'number'} onClick={() => setCheck(true)}>
              Check
            </button>
          </div>
        </>
      )}
    </div>
  );
}
