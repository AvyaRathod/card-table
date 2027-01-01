'use client';
import type { CafeSettings, CafeTable } from '@cardtable/schema';
import { type FormEvent, useEffect, useState } from 'react';
import { cafeOrigin } from '../net/server';
import { QrDesign } from './QrDesign';
import { QrDownload } from './QrDownload';
import { QrSheet } from './QrSheet';
import { cafeApi } from './lib';
import { NoteLine, useAction, useUnsaved } from './parts';

const MOST_AT_ONCE = 60;
/** After "Table 7" comes 8, so adding more later never repeats a number. */
export const nextNumber = (tables: { label: string }[]) => Math.max(0, ...tables.map((t) => Number(/^Table (\d+)$/i.exec(t.label)?.[1] ?? 0))) + 1;

/** What a table's card holds. */
const tableUrl = (cafe: CafeSettings, token: string) => `${cafeOrigin(cafe.slug)}/t#${token}`;

export function Tables({ cafe, onCafe }: { cafe: CafeSettings; onCafe: (c: CafeSettings) => void }) {
  const [tables, setTables] = useState<CafeTable[] | null>(null);
  const [count, setCount] = useState('10');
  const [own, setOwn] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [printing, setPrinting] = useState<(CafeTable & { token: string })[] | null>(null);
  const { busy, note, run } = useAction();
  const load = () => run(async () => setTables((await cafeApi<{ tables: CafeTable[] }>(cafe.id, 'GET', '/tables')).tables));
  useEffect(() => void load(), [cafe.id]);

  const add = (labels: string[]) =>
    run(async () => {
      setTables((await cafeApi<{ tables: CafeTable[] }>(cafe.id, 'POST', '/tables', { labels })).tables);
      setOwn('');
      return `${labels.length === 1 ? `${labels[0]} added` : `${labels.length} tables added`}. Next: print the QR cards.`;
    });
  const replace = (t: CafeTable) => setTables((all) => all?.map((x) => (x.id === t.id ? t : x)) ?? null);
  const print = (some: CafeTable[]) => setPrinting(some.filter((t): t is CafeTable & { token: string } => !!t.token));

  if (!tables)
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
  const n = Math.min(MOST_AT_ONCE, Math.max(0, Math.floor(Number(count)) || 0));
  const first = nextNumber(tables);
  const numbered = Array.from({ length: n }, (_, i) => `Table ${first + i}`);
  const names = own.split('\n').map((s) => s.trim()).filter(Boolean);
  const tooLong = names.find((s) => s.length > NAME_MAX);
  return (
    <div className="setup offer-setup">
      <p className="lead">Each table gets its own QR card. Guests scan the one on their table to play there.</p>
      {/* Without a table yet, a made-up code of the same length. */}
      <QrDesign cafe={cafe} onCafe={onCafe} text={tableUrl(cafe, tables.find((t) => t.token)?.token ?? 'Your-first-table-here1')} />
      {tables.length > 0 && (
        <ul className="admin-games" aria-label="Your tables">
          {tables.map((t) =>
            editing === t.id ? (
              <EditTable key={t.id} cafe={cafe} table={t} onSaved={(x) => (replace(x), setEditing(null))} onDeleted={() => (setTables(tables.filter((x) => x.id !== t.id)), setEditing(null))} onClose={() => setEditing(null)} onPrint={(x) => (replace(x), setEditing(null), print([x]))} />
            ) : (
              <li key={t.id}>
                <span className="admin-game">
                  <strong>{t.label}</strong>
                  {t.seats && <small>{t.seats === 1 ? '1 seat' : `${t.seats} seats`}</small>}
                </span>
                <button type="button" className="btn small" aria-label={`Print the card for ${t.label}`} onClick={() => print([t])}>
                  Print
                </button>
                <button type="button" className="btn small" aria-label={`Edit ${t.label}`} onClick={() => setEditing(t.id)}>
                  Edit
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      <form
        className="form admin-add"
        onSubmit={(e) => {
          e.preventDefault();
          void add(numbered);
        }}
      >
        <h2>{tables.length ? 'Add more tables' : 'How many tables do you have?'}</h2>
        <label>
          Number of tables
          <input type="number" inputMode="numeric" min={1} max={MOST_AT_ONCE} required value={count} onChange={(e) => setCount(e.target.value)} />
        </label>
        <button type="submit" className={`btn${tables.length ? '' : ' primary-btn'}`} disabled={busy || !n}>
          {n > 1 ? `Add ${numbered[0]} to ${first + n - 1}` : n ? `Add ${numbered[0]}` : 'Add tables'}
        </button>
        <details>
          <summary>Tables with names, like Window or Bar 1</summary>
          <label>
            Table names, one per line, up to {NAME_MAX} letters each
            <textarea rows={4} value={own} onChange={(e) => setOwn(e.target.value)} placeholder={'Window\nBar 1\nTerrace'} />
          </label>
          {tooLong && <p role="alert">“{tooLong}” is too long: use {NAME_MAX} letters or fewer.</p>}
          <button type="button" className="btn" disabled={busy || !names.length || !!tooLong} onClick={() => void add(names)}>
            Add {names.length > 1 ? `${names.length} tables` : 'this table'}
          </button>
        </details>
      </form>
      <div className="start-bar">
        <NoteLine note={note} />
        <button type="button" className="primary" disabled={!tables.length} onClick={() => print(tables)}>
          Print all QR cards
        </button>
      </div>
      {printing && <QrSheet cafe={cafe} tables={printing} onClose={() => setPrinting(null)} />}
    </div>
  );
}

/** As the server has it (schema TableLabel). */
const NAME_MAX = 20;

function EditTable({ cafe, table, onSaved, onDeleted, onClose, onPrint }: { cafe: CafeSettings; table: CafeTable; onSaved: (t: CafeTable) => void; onDeleted: () => void; onClose: () => void; onPrint: (t: CafeTable) => void }) {
  const cafeId = cafe.id;
  const [label, setLabel] = useState(table.label);
  const [seats, setSeats] = useState(String(table.seats ?? ''));
  const { busy, note, run } = useAction();
  useUnsaved(label !== table.label || seats !== String(table.seats ?? ''));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onSaved(await cafeApi<CafeTable>(cafeId, 'PATCH', `/tables/${table.id}`, { label, seats: seats ? Number(seats) : null })));
  };
  return (
    <li>
      <form className="form pc-grow" aria-label={`Edit ${table.label}`} onSubmit={submit}>
        <label>
          Name
          <input autoFocus required maxLength={NAME_MAX} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          Seats (optional)
          <input type="number" inputMode="numeric" min={1} max={40} value={seats} onChange={(e) => setSeats(e.target.value)} />
        </label>
        {table.token && <QrDownload cafe={cafe} text={tableUrl(cafe, table.token)} name={table.label} />}
        <NoteLine note={note} />
        <span className="sheet-buttons">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary-btn" disabled={busy || !label.trim()}>
            Save
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              confirm(`Make a new QR code for ${table.label}? The card you printed stops working straight away, so print the new one and swap it.`) &&
              void run(async () => onPrint(await cafeApi<CafeTable>(cafeId, 'POST', `/tables/${table.id}/new-qr`)))
            }
          >
            New QR code
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() =>
              confirm(`Delete ${table.label}? Its printed QR card stops working. This can't be undone.`) &&
              void run(async () => {
                await cafeApi(cafeId, 'DELETE', `/tables/${table.id}`);
                onDeleted();
              })
            }
          >
            Delete table
          </button>
        </span>
      </form>
    </li>
  );
}
