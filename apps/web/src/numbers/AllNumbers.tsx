'use client';
import type { Numbers } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { money } from '../bills/money';
import { adminApi } from '../lobby/api';
import { NoteLine, useAction } from '../partner/parts';
import { useRange } from './range';
import { DASH, percent, stay } from './words';

/** /admin, Cafes: every partner cafe side by side. Asked for only when opened. */
export function AllNumbers() {
  const [open, setOpen] = useState(false);
  return (
    <details className="numbers all-numbers ph-no-capture" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Numbers for all cafes</summary>
      {open && <Table />}
    </details>
  );
}

function Table() {
  const { range, picker } = useRange();
  const { from, to } = range ?? { from: '', to: '' };
  const of = `${from} ${to}`;
  const [got, setGot] = useState<{ of: string; cafes: (Numbers & { id: string; name: string })[] } | null>(null);
  const { busy, note, run } = useAction();
  const load = () => run(async () => setGot({ of, ...(await adminApi<{ cafes: (Numbers & { id: string; name: string })[] }>('GET', `/cafes/numbers?from=${from}&to=${to}`)) }));
  useEffect(() => void (from && to && load()), [from, to]);
  const cafes = got?.of === of ? got.cafes : null;
  return (
    <>
      {picker}
      {note && !busy ? (
        <>
          <NoteLine note={note} />
          <button type="button" className="btn" onClick={() => void load()}>
            Try again
          </button>
        </>
      ) : !range ? (
        <p className="muted">Pick a first and a last day.</p>
      ) : !cafes ? (
        <p className="muted">Loading…</p>
      ) : !cafes.length ? (
        <p>No cafes yet.</p>
      ) : (
        <>
          <div className="num-wide" role="region" aria-label="All cafes" tabIndex={0}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Cafe</th>
                  <th scope="col">Stays</th>
                  <th scope="col">Average stay</th>
                  <th scope="col">Played</th>
                  <th scope="col">Bills used</th>
                  <th scope="col">Average bill</th>
                  <th scope="col">Per table and hour</th>
                </tr>
              </thead>
              <tbody>
                {cafes.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <a href={`/partner#${c.id}`}>{c.name}</a>
                    </th>
                    <td>{c.sessions.toLocaleString()}</td>
                    <td>{stay(c.averageStaySeconds)}</td>
                    <td>{percent(c.playedShare)}</td>
                    <td>{c.bills.paid.toLocaleString()}</td>
                    <td>{c.bills.average === null ? DASH : money(c.bills.average, c.currency)}</td>
                    <td>{c.bills.perTableHour === null ? DASH : money(c.bills.perTableHour, c.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            Each cafe by its own clock and in its own currency, so nothing is added up. Averages leave out stays shorter than 2 minutes and tables that staff restarted. Open a cafe and pick Numbers for the rest.
          </p>
        </>
      )}
    </>
  );
}
