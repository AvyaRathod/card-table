'use client';
import type { OfferView } from '@cardtable/schema';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { imageUrl } from '../cafe/look';
import { TableError, tableCall, troubleText, useTable } from '../cafe/seat';
import { useDismiss } from '../dismiss';
import { ClaimBar, OfferCard } from './OfferCard';

/** Without a break in play for this long, a small banner says that there is an offer. */
export const BANNER_MS = 5 * 60_000;

// Closed on this phone. Kept here too, so that a cross tapped while offline is never undone by a reload.
const KEY = 'cardtable.offersClosed';
const keyOf = (o: OfferView) => `${o.id} ${o.since}`;
const closedHere = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};
function close(o: OfferView) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...closedHere(), keyOf(o)])].slice(-20)));
  } catch {} // storage blocked: the server remembers
  tableCall(`offers/${o.id}/closed`).catch(() => {});
}
/** Offers claimed with this phone: during a game, only it keeps a way back to the code. */
const claimedHere = new Set<string>();

const isLive = (o: OfferView) => !!o.claim && Date.parse(o.claim.until) > Date.now();

function useTick(on: boolean, ms: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [on, ms]);
}

/**
 * Where a table's offer may appear. Put one on every screen a guest is on: `rest` = nobody is playing a turn (TableBar
 * has one for the home page, lobby and one-phone setup; LiveTable has one for games). At rest a new offer fills the
 * screen. When play goes on it steps aside, unclosed, for the next break; after 5 minutes without one a small banner
 * asks, in the page's flow so that it covers nothing.
 */
export function OfferSpot({ rest = true }: { rest?: boolean }) {
  const { table } = useTable();
  const [open, setOpen] = useState<string | null>(null);
  const offers = table?.offers ?? [];
  const closed = offers.length ? closedHere() : [];
  const due = offers.find((o) => !o.closed && !o.claim && !o.redeemed && !closed.includes(keyOf(o)));
  const mine = offers.find((o) => claimedHere.has(keyOf(o)) && !o.redeemed && isLive(o));
  useEffect(() => {
    if (!rest) setOpen(null);
    else if (due) setOpen((now) => now ?? due.id);
  }, [rest, due?.id]);
  useTick(offers.some(isLive) || (!rest && !!due), 10_000);
  const offer = offers.find((o) => o.id === open);
  if (offer)
    return (
      <OfferFull
        key={keyOf(offer)}
        offer={offer}
        onClose={() => {
          close(offer);
          setOpen(null);
        }}
      />
    );
  // At rest the whole table sees that a code is waiting; during a game only the phone that claimed it.
  const waiting = rest ? offers.find((o) => !o.redeemed && isLive(o)) : mine;
  if (rest && !waiting) return null;
  const banner = waiting ?? (due && Date.now() - Date.parse(due.since) >= BANNER_MS ? due : null);
  return (
    banner && (
      <button type="button" className="offer-banner" onClick={() => setOpen(banner.id)}>
        <span>{banner === waiting ? 'Your offer code' : banner.headline}</span>
        <b>{banner === waiting ? 'Show' : 'See offer'}</b>
      </button>
    )
  );
}

/** The table sheet's list: every offer this table was given, until its stay ends. */
export function OfferList() {
  const { table } = useTable();
  const [open, setOpen] = useState<string | null>(null);
  const offers = table?.offers ?? [];
  const offer = offers.find((o) => o.id === open);
  if (!offers.length) return null;
  return (
    <section className="offer-list" aria-label="Offers for your table">
      <h3>Offers for your table</h3>
      {offers.map((o) => (
        <button key={o.id} type="button" onClick={() => setOpen(o.id)}>
          <span>{o.headline}</span>
          <small>{o.redeemed ? 'Used ✓' : isLive(o) ? 'Claimed: show the code' : 'See offer'}</small>
        </button>
      ))}
      {offer && (
        <OfferFull
          key={keyOf(offer)}
          offer={offer}
          onClose={() => {
            close(offer);
            setOpen(null);
          }}
        />
      )}
    </section>
  );
}

function OfferFull({ offer, onClose }: { offer: OfferView; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const title = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hadCode = useRef(false);
  if (offer.claim) hadCode.current = true;
  // A pop-up that just stepped aside takes its history entry along, and that "back" may arrive here: it is no wish to close this one for good.
  const from = useRef(Date.now());
  useDismiss(() => void (Date.now() - from.current > 500 && onClose()));
  useTick(!!offer.claim, 1000);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    tableCall(`offers/${offer.id}/shown`).catch(() => {}); // only counted
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      await tableCall(`offers/${offer.id}/claim`); // the code itself comes over the table's live link, to every phone
      claimedHere.add(keyOf(offer));
    } catch (e) {
      setError(e instanceof TableError && e.status === 409 ? e.message : troubleText(e));
    } finally {
      setBusy(false);
    }
  };
  /** Tab stays inside. */
  const keep = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const [first, last] = [all[0]!, all.at(-1)!];
    const at = document.activeElement;
    if (e.shiftKey ? at === first || at === box.current : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  return (
    <div className="sheet offer-full" role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1} ref={box} onKeyDown={keep}>
      <OfferCard {...offer} image={offer.image && imageUrl(offer.image)} titleId={title} onClose={onClose}>
        {error && <p role="alert">{error}</p>}
        <ClaimBar offer={offer} now={Date.now()} busy={busy} ranOut={hadCode.current} onClaim={() => void claim()} />
      </OfferCard>
    </div>
  );
}
