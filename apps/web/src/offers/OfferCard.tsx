import type { OfferView } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';

/** An offer over the whole screen: what guests see, and the preview in the cafe's editor. `image` = its address; `children` = the bar at the bottom. */
export function OfferCard({ headline, text, terms, image, titleId, onClose, children }: { headline: string; text: string; terms: string; image: string | null; titleId?: string; onClose?: () => void; children: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <div className="offer-card">
      <button type="button" className="offer-x" aria-label="Close this offer" onClick={onClose}>
        ✕
      </button>
      {/* The box is there before its photo, and stays when the photo can't be loaded. */}
      {image && <div className="offer-photo">{broken !== image && <img src={image} alt="" onError={() => setBroken(image)} />}</div>}
      <div className="offer-words">
        <h2 id={titleId}>{headline}</h2>
        {text && <p>{text}</p>}
        {terms && <small>{terms}</small>}
      </div>
      <div className="start-bar">{children}</div>
    </div>
  );
}

/** "14:05" */
export const minutesLeft = (until: string, now: number) => {
  const s = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Claim it, show the code, or it is used. `ranOut`: this phone had a code that is over now. */
export function ClaimBar({ offer, now, busy = false, ranOut = false, onClaim }: { offer: Pick<OfferView, 'claim' | 'redeemed'>; now: number; busy?: boolean; ranOut?: boolean; onClaim?: () => void }) {
  const claim = offer.claim && Date.parse(offer.claim.until) > now ? offer.claim : null;
  if (offer.redeemed)
    return (
      <p className="offer-used" role="status">
        <strong>Used ✓</strong> Enjoy!
      </p>
    );
  if (claim)
    return (
      <div className="offer-code ph-no-capture">
        <p>Claimed for your table. Show this code to the staff:</p>
        <strong aria-label={claim.code.split('').join(' ')}>
          {claim.code.slice(0, 3)} {claim.code.slice(3)}
        </strong>
        <p>
          Works for <b role="timer">{minutesLeft(claim.until, now)}</b> more
        </p>
      </div>
    );
  return (
    <>
      <p className="offer-how">{ranOut || offer.claim ? 'Your code has run out. You can get a new one.' : 'You get a code to show to the staff. It works for 15 minutes, once for your table.'}</p>
      <button type="button" className="primary" disabled={busy} onClick={onClaim}>
        {busy ? 'One moment…' : ranOut || offer.claim ? 'Get a new code' : 'Claim'}
      </button>
    </>
  );
}
