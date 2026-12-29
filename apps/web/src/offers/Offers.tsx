'use client';
import type { CafeSettings, Offer } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { cafeApi, imageUrl } from '../partner/lib';
import { NoteLine, useAction } from '../partner/parts';
import { OfferEditor } from './OfferEditor';
import { offerText } from './words';

const STATE = { draft: 'Draft', on: 'On', paused: 'Paused' };
type List = { offers: Offer[] };

/** The cafe's offers: which are on, in what order, and what came of them. */
export function Offers({ cafe }: { cafe: CafeSettings }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [editing, setEditing] = useState<Offer | 'new' | null>(null);
  const { busy, note, setNote, run } = useAction();
  const load = () => run(async () => setOffers((await cafeApi<List>(cafe.id, 'GET', '/offers')).offers));
  useEffect(() => void load(), [cafe.id]);

  if (!offers)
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
  const put = (o: Offer) => setOffers((all) => (all!.some((x) => x.id === o.id) ? all!.map((x) => (x.id === o.id ? o : x)) : [...all!, o]));
  if (editing)
    return (
      <OfferEditor
        cafe={cafe}
        offer={editing === 'new' ? null : editing}
        onSaved={put}
        onClose={(done) => {
          setEditing(null);
          setNote(done ? { ok: true, text: done } : null);
        }}
      />
    );

  const move = (i: number, by: -1 | 1) =>
    run(async () => {
      const ids = offers.map((o) => o.id);
      [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
      setOffers((await cafeApi<List>(cafe.id, 'PUT', '/offers/order', { ids })).offers);
    });
  const pause = (o: Offer) =>
    run(async () => {
      put(await cafeApi<Offer>(cafe.id, 'POST', `/offers/${o.id}/state`, { state: 'paused' }));
      return `“${o.headline}” is paused. Tables no longer see it. A code a guest already has still works.`;
    });
  const remove = (o: Offer) =>
    confirm(`Delete “${o.headline}”? This can't be undone.`) &&
    run(async () => {
      await cafeApi(cafe.id, 'DELETE', `/offers/${o.id}`);
      setOffers(offers.filter((x) => x.id !== o.id));
      return 'Deleted.';
    });
  return (
    <div className="setup offer-setup">
      <p className="lead">An offer fills the phones at a table for a moment, between games. A guest claims it, gets a code, and your staff type that code on their page.</p>
      {offers.length ? (
        <>
          {offers.length > 1 && <p className="muted pc-tight">If two could show at once, the higher one goes first. A table sees at most one offer every 30 minutes.</p>}
          <ol className="admin-games offer-rows" aria-label="Your offers">
            {offers.map((o, i) => {
              const r = o.results;
              const gone = o.totalCap !== null && r.redeemed >= o.totalCap;
              return (
                <li key={o.id}>
                  {o.imageId && <img src={imageUrl(o.imageId)!} alt="" />}
                  <span className="admin-game">
                    <strong>
                      {o.headline} <span className={`badge offer-${o.state}`}>{gone ? 'All used' : STATE[o.state]}</span>
                    </strong>
                    <small>{offerText(o)}</small>
                    {o.state !== 'draft' && (
                      <small>
                        Seen by {r.shown} {r.shown === 1 ? 'table' : 'tables'} · closed {r.closed} · claimed {r.claimed} · used {r.redeemed}
                        {o.totalCap !== null && ` of ${o.totalCap}`}
                      </small>
                    )}
                  </span>
                  <span className="pc-buttons">
                    <button type="button" className="btn small" disabled={busy || !i} aria-label={`Move ${o.headline} up`} onClick={() => void move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="btn small" disabled={busy || i === offers.length - 1} aria-label={`Move ${o.headline} down`} onClick={() => void move(i, 1)}>
                      ↓
                    </button>
                    <button type="button" className="btn small" aria-label={`Edit ${o.headline}`} onClick={() => setEditing(o)}>
                      {o.state === 'on' ? 'Edit' : 'Edit or switch on'}
                    </button>
                    {o.state === 'on' && (
                      <button type="button" className="btn small" disabled={busy} aria-label={`Pause ${o.headline}`} onClick={() => void pause(o)}>
                        Pause
                      </button>
                    )}
                    {!r.redeemed && o.state !== 'on' && (
                      <button type="button" className="btn small" disabled={busy} aria-label={`Delete ${o.headline}`} onClick={() => void remove(o)}>
                        Delete
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <p>You have no offers yet. A good first one: something small for tables that have played for half an hour.</p>
      )}
      <div className="start-bar">
        <NoteLine note={note} />
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          New offer
        </button>
      </div>
    </div>
  );
}
