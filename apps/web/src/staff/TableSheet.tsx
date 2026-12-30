import type { OpenedBy, StaffTable } from '@cardtable/schema';
import { nameOfGame } from '@cardtable/templates';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BillBox } from '../bills/StaffBill';
import { useDismiss } from '../dismiss';
import { userApi } from '../lobby/api';
import { backdrop } from '../table/backdrop';
import { clock, lasting, phonesText, spaced } from './words';

const OPENED: Record<OpenedBy, string> = { wifi: 'by a guest on your Wi-Fi', location: 'by a guest with their phone’s location', staff_code: 'by a guest with a code from staff', staff: 'by staff' };
/** Something that can't be undone: asked once, saying what will happen. `session` = the group it is about. */
type Ask = { title: string; text: string; yes: string; path: string; body?: object; session: string };

/** One table and everything staff can do there. `at` = when `table` came in. */
export function TableSheet({ cafeId, table: t, at, live, onClose }: { cafeId: string; table: StaffTable; at: number; live: boolean; onClose: () => void }) {
  useDismiss(onClose);
  const box = useRef<HTMLDivElement>(null);
  const [asked, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = t.session;
  // The group went while we were asking: the question is about nobody now.
  const ask = asked && asked.session === s?.id ? asked : null;
  useEffect(() => box.current?.focus(), [!!ask]);

  /** The live list shows the result; here only what went wrong. */
  const send = async (path: string, body: object = {}) => {
    setBusy(true);
    setError(null);
    try {
      await userApi('POST', `/partner/api/${cafeId}/floor/tables/${t.id}/${path}`, body);
      setAsk(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  /** Not while the list is out of date: it may be another group by now. */
  const off = busy || !live;

  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet staff-sheet" role="dialog" aria-modal="true" aria-label={ask ? ask.title : t.label} tabIndex={-1} ref={box}>
        <div className="sheet-head">
          <h2>{ask ? ask.title : t.label}</h2>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {!live && <p className="staff-line">Reconnecting… You can change things again when this is back.</p>}
        {error && <p role="alert">{error}</p>}
        {ask ? (
          <>
            <p>{ask.text}</p>
            <div className="sheet-buttons">
              <button type="button" className="btn" onClick={() => (setAsk(null), setError(null))}>
                Go back
              </button>
              <button type="button" className="btn danger" disabled={off} onClick={() => void send(ask.path, ask.body)}>
                {ask.yes}
              </button>
            </div>
          </>
        ) : s ? (
          <>
            <Code label="Table code" code={s.code}>
              Guests who scan the table’s QR type this to join.
            </Code>
            <p>
              Opened at {clock(s.since)} {OPENED[s.openedBy]}. {s.game && `Playing ${nameOfGame(s.game) ?? 'a game'}. `}
              {!s.game && s.playSeconds > 0 && s.playSeconds < 60 ? 'Played less than a minute so far.' : s.game || s.playSeconds > 0 ? `Played ${lasting(s.playSeconds * 1000 + (s.game ? Date.now() - at : 0))} so far.` : 'No game played yet.'}
            </p>
            <BillBox key={s.id} cafeId={cafeId} tableId={t.id} session={s} off={off} />
            <h3>{s.phones.length ? phonesText(s.phones.length) : 'No phones at the table now'}</h3>
            <ul className="staff-phones">
              {s.phones.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.name}
                    {!p.connected && <small> · away</small>}
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    disabled={off}
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setAsk({ session: s.id, title: `Remove ${p.name}?`, text: `${p.name}’s phone leaves the table and its game. The table code changes: tell the others the new one if somebody still has to join.`, yes: 'Remove', path: 'remove', body: { phone: p.id } })}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            {s.remote > 0 && <p className="muted">{s.remote === 1 ? '1 friend plays' : `${s.remote} friends play`} along from somewhere else.</p>}
            <label className="admin-field">
              People at the table
              <select value={s.partySize ?? ''} disabled={off} onChange={(e) => void send('party', { size: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Not counted</option>
                {Array.from({ length: 60 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <div className="staff-actions">
              <button
                type="button"
                className="btn"
                disabled={off}
                onClick={() => setAsk({ session: s.id, title: 'Free this table?', text: 'Use this when the group has gone. Their phones leave the table; a game they are still playing can go on without it.', yes: 'They have gone', path: 'clear' })}
              >
                Guests have gone
              </button>
              <button type="button" className="btn" disabled={off} onClick={() => void send('new-code')}>
                Change the table code
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={off}
                onClick={() => setAsk({ session: s.id, title: `Restart ${t.label}?`, text: 'Use this when somebody who isn’t at the table got in. Every phone is put out and their game is closed. For 15 minutes the table opens only with a code: you see it here and give it to the guests.', yes: 'Restart', path: 'restart' })}
              >
                Restart the table
              </button>
            </div>
          </>
        ) : (
          <>
            {t.openingCode && (
              <Code label="Opening code" code={t.openingCode.code}>
                For the guests at this table: they scan the QR and type it. It works once, until {clock(t.openingCode.until)}.
              </Code>
            )}
            <p>{t.state === 'locked' ? `Locked until ${clock(t.lockedUntil!)}. Until then it opens only with a code from you.` : 'This table is free. Guests open it by scanning its QR.'}</p>
            <div className="staff-actions">
              <button type="button" className="primary" disabled={off} onClick={() => void send('seat')}>
                Seat guests now
              </button>
              <p className="muted">Starts their time and gives you a table code to tell them.</p>
              <button type="button" className="btn" disabled={off} onClick={() => void send('opening-code')}>
                {t.openingCode ? 'New opening code' : 'Give an opening code'}
              </button>
              <p className="muted">When a guest’s phone asks for a code from staff.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Code({ label, code, children }: { label: string; code: string; children: ReactNode }) {
  return (
    <div className="staff-big">
      <span>{label}</span>
      <strong>{spaced(code)}</strong>
      <small>{children}</small>
    </div>
  );
}
