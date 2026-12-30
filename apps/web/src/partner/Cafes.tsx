'use client';
import type { CafeMembership, CafeSettings, CafeTable } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { cafeApi, imageUrl } from './lib';

type More = { cafe: CafeSettings; tables: number };

/** Everyone who works at more than one cafe starts here. Each card fills in by itself, so one slow or broken cafe doesn't hold up the rest. */
export function Cafes({ cafes, onOpen }: { cafes: readonly CafeMembership[]; onOpen: (id: string) => void }) {
  return (
    <>
      <p className="lead">You run or work at {cafes.length} cafes. Open one to change it.</p>
      <ul className="wk-cafes" aria-label="Your cafes">
        {cafes.map((c) => (
          <Card key={c.id} of={c} onOpen={() => onOpen(c.id)} />
        ))}
      </ul>
    </>
  );
}

function Card({ of, onOpen }: { of: CafeMembership; onOpen: () => void }) {
  const [more, setMore] = useState<More | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([cafeApi<CafeSettings>(of.id, 'GET', ''), cafeApi<{ tables: CafeTable[] }>(of.id, 'GET', '/tables')]).then(
      ([cafe, { tables }]) => live && setMore({ cafe, tables: tables.length }),
      () => {}, // the card still opens the cafe, which says what is wrong
    );
    return () => void (live = false);
  }, [of.id]);
  const logo = imageUrl(more?.cafe.logoId ?? null);
  return (
    <li>
      {logo ? <img src={logo} alt="" /> : <span className="wk-letter" aria-hidden="true">{of.name[0]}</span>}
      <h2>
        {of.name}
        {more?.cafe.status === 'paused' && <span className="badge">Paused</span>}
      </h2>
      <p className="muted">
        {of.role === 'admin' ? 'You’re an admin' : 'You’re on the staff'}
        {more && ` · ${more.tables === 1 ? '1 table' : `${more.tables} tables`}`}
      </p>
      <span className="pc-buttons">
        {of.role === 'admin' && (
          <button type="button" className="btn primary-btn" aria-label={`Open ${of.name}`} onClick={onOpen}>
            Open
          </button>
        )}
        <a className="btn" href={`/staff?cafe=${of.id}`} aria-label={`Live tables at ${of.name}`}>
          Live tables
        </a>
      </span>
    </li>
  );
}
