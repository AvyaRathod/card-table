'use client';
import type { CafeSettings } from '@cardtable/schema';
import { type FormEvent, useState } from 'react';
import { cafeApi, imageUrl, parsePlace, uploadImage } from './lib';
import { CurrencySelect, NoteLine, SaveBar, TimezoneSelect, changed, useAction, useUnsaved } from './parts';

const fieldsOf = ({ name, welcome, website, contact, logoId, timezone, currency, showBillAmount, place, radiusM }: CafeSettings) => ({ name, welcome, website, contact, logoId, timezone, currency, showBillAmount, place, radiusM });
const DISTANCES = [50, 100, 150, 250, 500, 1000];

export function Details({ cafe, onCafe }: { cafe: CafeSettings; onCafe: (c: CafeSettings) => void }) {
  const [d, setD] = useState(() => fieldsOf(cafe));
  const { busy, note, setNote, run } = useAction();
  const picture = useAction();
  const edit = changed(fieldsOf(cafe), d);
  const dirty = Object.keys(edit).length > 0;
  useUnsaved(dirty);
  const set = (patch: Partial<typeof d>) => (setD((x) => ({ ...x, ...patch })), setNote(null));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const saved = await cafeApi<CafeSettings>(cafe.id, 'PATCH', '', edit);
      onCafe(saved);
      setD(fieldsOf(saved));
      return 'Saved.';
    });
  };
  const logo = imageUrl(d.logoId);
  return (
    <form className="setup form" onSubmit={submit}>
      <label>
        Cafe name
        <input required maxLength={40} value={d.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <div className="pc-logo">
        {logo ? <img src={logo} alt="Your logo" /> : <span className="muted">No logo yet</span>}
        <label className="btn">
          {picture.busy ? 'Sending…' : logo ? 'Change logo' : 'Add your logo'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={picture.busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // so the same file can be picked again
              if (file)
                void picture.run(async () => {
                  set({ logoId: await uploadImage(cafe.id, 'logo', file) });
                  return 'Looks right? Tap Save to use it.';
                });
            }}
          />
        </label>
        {logo && (
          <button type="button" className="btn" onClick={() => (picture.setNote(null), set({ logoId: null }))}>
            Remove
          </button>
        )}
      </div>
      <NoteLine note={picture.note} />
      <label>
        Welcome line (optional)
        <textarea rows={2} maxLength={160} value={d.welcome} onChange={(e) => set({ welcome: e.target.value })} placeholder="Welcome! Pick a game while your order comes." />
        <small className="muted">Guests see it at the top of your cafe’s page. {160 - d.welcome.length} letters left.</small>
      </label>
      <label>
        Website (optional)
        <input type="url" maxLength={200} value={d.website} onChange={(e) => set({ website: e.target.value })} placeholder="https://" />
      </label>
      <label>
        How Card Table can reach you (optional)
        <input maxLength={120} value={d.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="Phone or email" />
        <small className="muted">Guests never see this.</small>
      </label>
      <Place place={d.place} onPlace={(place) => set({ place })}>
        <label>
          Phones count as here within
          <select value={d.radiusM} onChange={(e) => set({ radiusM: Number(e.target.value) })}>
            {[...new Set([...DISTANCES, d.radiusM])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {m} metres
                </option>
              ))}
          </select>
        </label>
      </Place>
      <label>
        Time zone
        <TimezoneSelect value={d.timezone} onChange={(timezone) => set({ timezone })} />
      </label>
      <label>
        Currency
        <CurrencySelect value={d.currency} onChange={(currency) => set({ currency })} />
      </label>
      <label className="option">
        <input type="checkbox" checked={d.showBillAmount} onChange={(e) => set({ showBillAmount: e.target.checked })} />
        <span>
          Show the bill’s amount on guests’ phones
          <small className="muted pc-block">Off: phones only say that the bill is ready.</small>
        </span>
      </label>
      <SaveBar note={note} busy={busy} disabled={!dirty} />
    </form>
  );
}

const show = (n: number) => n.toFixed(5);

/** Where the cafe is: from this phone, or pasted. No map service sees it. */
function Place({ place, onPlace, children }: { place: CafeSettings['place']; onPlace: (p: CafeSettings['place']) => void; children: React.ReactNode }) {
  const [typed, setTyped] = useState('');
  const { busy, note, setNote, run } = useAction();
  const here = () =>
    run(
      () =>
        new Promise<string>((ok, no) => {
          if (!navigator.geolocation) return no(new Error('This browser can’t tell where it is. Paste the coordinates instead.'));
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              onPlace({ lat: Number(show(coords.latitude)), lng: Number(show(coords.longitude)) });
              const m = Math.round(coords.accuracy);
              ok(m > 100 ? `Got it, but only to within ${m} metres. Try again near a window, or paste the coordinates.` : `Got it, to within ${m} metres. Tap Save to keep it.`);
            },
            (e) => no(new Error(e.code === 1 ? 'Location is blocked for this site. Allow it in your browser’s settings, or paste the coordinates.' : 'Could not find where you are. Try again near a window, or paste the coordinates.')),
            { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
          );
        }),
    );
  const paste = () => {
    const p = parsePlace(typed);
    if (!p) return setNote({ ok: false, text: 'Those don’t look like coordinates. They look like this: 12.9716, 77.5946' });
    onPlace(p);
    setTyped('');
    setNote({ ok: true, text: 'Got it. Tap Save to keep it.' });
  };
  return (
    <fieldset>
      <legend>Where your cafe is</legend>
      <p className="muted pc-tight">When a guest starts a table, their phone can show that it’s at your cafe. This is the place it’s compared with. Guests’ own locations are never kept.</p>
      <p className="pc-tight">
        {place ? (
          <>
            <strong>
              {show(place.lat)}, {show(place.lng)}
            </strong>{' '}
            <button type="button" className="link" onClick={() => (setNote(null), onPlace(null))}>
              Remove
            </button>
          </>
        ) : (
          'Not set yet.'
        )}
      </p>
      <button type="button" className="btn" disabled={busy} onClick={() => void here()}>
        {busy ? 'Finding you…' : 'Use my location now'}
      </button>
      <small className="muted">Only tap this while you’re at the cafe.</small>
      <label>
        Or paste coordinates from a maps app
        <span className="pc-row">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="12.9716, 77.5946" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), paste())} />
          <button type="button" className="btn" disabled={!typed.trim()} onClick={paste}>
            Use
          </button>
        </span>
      </label>
      <NoteLine note={note} />
      {children}
    </fieldset>
  );
}
