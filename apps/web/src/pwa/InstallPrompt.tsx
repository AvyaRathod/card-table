'use client';
import { useEffect, useState } from 'react';
import { track } from '../analytics';
import { canPrompt, installed, isIOS, onOfferChange, promptInstall } from './install';

const DISMISSED_KEY = 'cardtable-install-dismissed';
/** After "Not now", ask again after this long. */
const QUIET_MS = 14 * 24 * 60 * 60 * 1000;
const DELAY_MS = 1500;

const recentlyDismissed = () => {
  try {
    return Date.now() - Number(localStorage.getItem(DISMISSED_KEY) ?? 0) < QUIET_MS;
  } catch {
    return false;
  }
};

const ShareIcon = () => (
  <svg className="install-share" viewBox="0 0 24 24" aria-label="Share">
    <path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" />
  </svg>
);

/**
 * Home screen nudge: a modal offering to add the app to the home screen. Chrome-family browsers install on the button
 * (their own dialog confirms); on iPhone/iPad Safari can't be asked by a page, so the button shows the Share-menu steps.
 * Not shown when already installed, in browsers that can't install, or for two weeks after "Not now".
 */
export function InstallPrompt() {
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    // Someone arriving by an invite link came to join: don't stand between them and the form.
    if (installed() || recentlyDismissed() || /^\/(join|room)/.test(location.pathname)) return;
    const apple = isIOS();
    setIos(apple);
    let t: ReturnType<typeof setTimeout> | undefined;
    // Never over another sheet (first-visit questions, profile): wait until it closes.
    const show = () => {
      t = document.querySelector('[role="dialog"], .cookie-banner') ? setTimeout(show, DELAY_MS) : undefined;
      if (!t) setOpen(true);
    };
    const check = () => {
      if (!(apple || canPrompt())) return setOpen(false);
      t ??= setTimeout(show, DELAY_MS);
    };
    check();
    const off = onOfferChange(check);
    return () => {
      off();
      clearTimeout(t);
    };
  }, []);
  if (!open) return null;

  const notNow = () => {
    track('install_prompt_responded', { response: 'dismissed', platform: ios ? 'ios' : 'chromium' });
    try {
      localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {}
    setOpen(false);
  };
  const add = async () => {
    if (ios) return (track('install_prompt_responded', { response: 'show_steps', platform: 'ios' }), setSteps(true));
    const accepted = await promptInstall();
    track('install_prompt_responded', { response: accepted ? 'accepted' : 'declined', platform: 'chromium' });
    if (accepted) setOpen(false);
  };

  return (
    <div className="overlay install" role="dialog" aria-modal="true" aria-labelledby="install-title">
      <div className="overlay-box install-box">
        <img src="/icon-192.png" alt="" width={64} height={64} className="install-icon" />
        <h2 id="install-title">Add Card Table to your home screen</h2>
        {!steps ? (
          <>
            <p>It opens full screen like an app, and games on one phone (Solitaire and pass-and-play) work without internet.</p>
            <button type="button" className="primary" onClick={add}>
              Add to Home Screen
            </button>
          </>
        ) : (
          <ol className="install-steps">
            <li>
              Tap <ShareIcon /> <b>Share</b> in Safari’s toolbar.
            </li>
            <li>
              Scroll down and tap <b>Add to Home Screen</b>.
            </li>
            <li>
              Tap <b>Add</b>. Then open Card Table from its icon.
            </li>
          </ol>
        )}
        <button type="button" className="linkish" onClick={steps ? () => setOpen(false) : notNow}>
          {steps ? 'Got it' : 'Not now'}
        </button>
      </div>
    </div>
  );
}
