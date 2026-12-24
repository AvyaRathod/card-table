'use client';
import { useEffect, useState } from 'react';
import { adminApi } from '../lobby/api';

type Enquiry = { id: number; venue: string; name: string; area: string; contact: string; note: string; createdAt: string };

/** Cafes and bars that wrote in through /venues, newest first. */
export function Venues() {
  const [list, setList] = useState<Enquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminApi<{ enquiries: Enquiry[] }>('GET', '/venues').then((r) => setList(r.enquiries), (e: Error) => setError(e.message));
  }, []);
  if (error) return <p role="alert">The enquiries did not load: {error}</p>;
  if (!list) return <p className="muted">Loading…</p>;
  if (!list.length) return <p className="muted">No venue has written in yet. Enquiries from the “For cafes and bars” page show up here.</p>;
  return (
    <ul className="admin-venues">
      {list.map((v) => (
        <li key={v.id}>
          <strong>{v.venue}</strong> <small className="muted">{v.area}</small>
          <p>
            {v.name} · {v.contact}
          </p>
          {v.note && <p>{v.note}</p>}
          <small className="muted">{new Date(v.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small>
        </li>
      ))}
    </ul>
  );
}
