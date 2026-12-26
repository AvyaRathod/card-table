'use client';
import { useEffect, useState } from 'react';
import { track } from '../analytics';
import { consentPending, getConsent, onConsent, setConsent } from './consent';

/** What this site keeps on the phone: necessary storage always, experience only if the visitor wants it (consent.ts). */
export function CookieBanner() {
  const [open, setOpen] = useState(false);
  const [experience, setExperience] = useState(true);
  useEffect(() => {
    setOpen(consentPending());
    return onConsent((e) => {
      const reopen = (e as CustomEvent).detail === 'open';
      if (reopen) setExperience(getConsent()?.experience ?? true);
      setOpen(reopen);
    });
  }, []);
  if (!open) return null;
  const choose = (c: { experience: boolean }) => (setConsent(c), track('cookie_choice', c));
  return (
    <section className="cookie-banner" role="region" aria-label="Cookies">
      <strong>Cookies and storage on this phone</strong>
      <div className="cookie-row">
        <span>
          <strong>Necessary</strong> <small>Always on</small>
          <small>
            Your name, settings, saved games, sign-in and crash reports so we can fix faults.{' '}
            <a href="/privacy">What we keep</a>
          </small>
        </span>
      </div>
      <label className="cookie-row option">
        <span>
          <strong>Experience</strong>
          <small>Keep your XP on this phone, and let us see how the app is used: analytics and recordings of your screen in this app. Off: neither.</small>
        </span>
        <input type="checkbox" checked={experience} onChange={(e) => setExperience(e.target.checked)} />
      </label>
      <div className="cookie-buttons">
        <button type="button" className="btn" onClick={() => choose({ experience: false })}>
          Necessary only
        </button>
        <button type="button" className="btn primary-btn" onClick={() => choose({ experience })}>
          {experience ? 'Accept all' : 'Save choice'}
        </button>
      </div>
    </section>
  );
}
