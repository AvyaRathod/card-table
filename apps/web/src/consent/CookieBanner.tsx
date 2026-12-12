'use client';
import { useEffect, useState } from 'react';
import { consentPending, onConsent, setConsent } from '../analytics';

/** Asks before PostHog sends anything or sets a cookie (analytics.ts). Shown until the visitor chooses; reopenable. */
export function CookieBanner() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(consentPending());
    return onConsent((e) => setOpen((e as CustomEvent).detail === 'open'));
  }, []);
  if (!open) return null;
  return (
    <section className="cookie-banner" role="region" aria-label="Cookies">
      <p>
        We use cookies to see how Card Table is played, recognise you when you come back, and fix crashes. Your games and
        settings on this phone work either way.
      </p>
      <div className="cookie-buttons">
        <button type="button" className="btn" onClick={() => setConsent(false)}>
          Decline
        </button>
        <button type="button" className="btn primary-btn" onClick={() => setConsent(true)}>
          Accept
        </button>
      </div>
    </section>
  );
}
