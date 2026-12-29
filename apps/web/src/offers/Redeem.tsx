'use client';
import type { RedeemView } from '@cardtable/schema';
import { type FormEvent, useState } from 'react';
import { useDismiss } from '../dismiss';
import { userApi } from '../lobby/api';
import { clock, phonesText, spaced } from '../staff/words';
import { backdrop } from '../table/backdrop';

/** Staff type a guest's code, see what it is for, and only then use it. */
export function Redeem({ cafeId }: { cafeId: string }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<RedeemView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async (path: string) => {
    setBusy(true);
    setError(null);
    try {
      setFound(await userApi<RedeemView>('POST', `/partner/api/${cafeId}${path}`, { code }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask('/redeem/look');
  };
  const close = () => {
    setFound(null);
    setError(null);
    setCode('');
  };
  return (
    <section className="offer-redeem ph-no-capture" aria-labelledby="redeem">
      <h2 id="redeem">Redeem an offer</h2>
      <form onSubmit={submit}>
        <input aria-label="The guest’s offer code" placeholder="Code, like K7M 2PX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={8} value={spaced(code)} onChange={(e) => (setError(null), setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)))} />
        <button type="submit" className="btn primary-btn" disabled={busy || code.length !== 6}>
          Check
        </button>
      </form>
      {error && !found && <p role="alert">{error}</p>}
      {found && <Found view={found} code={code} busy={busy} error={error} onUse={() => void ask('/redeem')} onClose={close} />}
    </section>
  );
}

function Found({ view: v, code, busy, error, onUse, onClose }: { view: RedeemView; code: string; busy: boolean; error: string | null; onUse: () => void; onClose: () => void }) {
  useDismiss(onClose);
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet staff-sheet" role="dialog" aria-modal="true" aria-label={v.redeemed ? 'Offer used' : 'Check this offer'} tabIndex={-1} ref={(el) => void (el && !el.contains(document.activeElement) && el.focus())}>
        <div className="sheet-head">
          <h2>{v.redeemed ? 'Done ✓' : `${v.table}: ${phonesText(v.phones)}${v.partySize ? `, ${v.partySize === 1 ? '1 person' : `${v.partySize} people`}` : ''}`}</h2>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {v.redeemed && (
          <p role="status">
            Give this to <strong>{v.table}</strong>. The code can’t be used again.
          </p>
        )}
        <div className="offer-found">
          <strong>{v.headline}</strong>
          {v.text && <p>{v.text}</p>}
          {v.terms && <small>{v.terms}</small>}
        </div>
        {error && <p role="alert">{error}</p>}
        {!v.redeemed && (
          <>
            <p className="muted">
              Code {spaced(code)} works until {clock(v.until)}. Is this the right table?
            </p>
            <div className="sheet-buttons">
              <button type="button" className="btn" onClick={onClose}>
                Not now
              </button>
              <button type="button" className="btn primary-btn" disabled={busy} onClick={onUse}>
                {busy ? 'One moment…' : 'Yes, use this offer'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
