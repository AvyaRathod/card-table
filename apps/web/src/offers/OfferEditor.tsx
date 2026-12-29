'use client';
import type { CafeSettings, Offer, OfferEdit, OfferTrigger } from '@cardtable/schema';
import { type CSSProperties, type FormEvent, useState } from 'react';
import { cafeApi, imageUrl, uploadImage } from '../partner/lib';
import { NoteLine, useAction, useUnsaved } from '../partner/parts';
import { deriveTheme } from '../theme/theme';
import { ClaimBar, OfferCard } from './OfferCard';
import { DAYS, fromTime, offerText, toTime } from './words';

const EMPTY: OfferEdit = { headline: '', text: '', terms: '', imageId: null, trigger: { on: 'minutes', minutes: 30 }, minGroup: null, maxGroup: null, from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], hours: null, perSession: 1, totalCap: null };
const fieldsOf = ({ headline, text, terms, imageId, trigger, minGroup, maxGroup, from, until, days, hours, perSession, totalCap }: OfferEdit): OfferEdit => ({ headline, text, terms, imageId, trigger, minGroup, maxGroup, from, until, days, hours, perSession, totalCap });
const TRIGGERS: Record<OfferTrigger['on'], { label: string; start: OfferTrigger }> = {
  open: { label: 'As soon as the table opens', start: { on: 'open' } },
  minutes: { label: 'After some minutes of play', start: { on: 'minutes', minutes: 30 } },
  games: { label: 'After some finished games', start: { on: 'games', games: 2 } },
};
/** The cafe's colours for the preview alone: this page keeps Card Table's look. The same pairs as a page in theme.css. */
const inColours = (theme: CafeSettings['theme']): CSSProperties => {
  if (!theme) return {};
  const t = deriveTheme(theme);
  return { '--felt-2': t['--t-card'], '--felt-3': t['--t-raise-2'], '--ink': t['--t-page-text'], '--muted': t['--t-page-muted'], '--line': t['--t-page-line'], '--button': t['--t-page-button'], '--button-ink': t['--t-page-button-ink'] } as CSSProperties;
};
const left = (max: number, s: string) => `${max - s.length} letters left.`;

/** One offer: its words, when it shows, and what it looks like on a guest's phone. `onClose(done)` = back to the list, with what happened. */
export function OfferEditor({ cafe, offer, onSaved, onClose }: { cafe: CafeSettings; offer: Offer | null; onSaved: (o: Offer) => void; onClose: (done?: string) => void }) {
  const [saved, setSaved] = useState(offer); // after a first save that went half way, saving again changes that one
  const [d, setD] = useState(() => (offer ? fieldsOf(offer) : EMPTY));
  const [allowed, setAllowed] = useState(false);
  const { busy, note, setNote, run } = useAction();
  const picture = useAction();
  const dirty = JSON.stringify(d) !== JSON.stringify(saved ? fieldsOf(saved) : EMPTY);
  useUnsaved(dirty);
  const set = (patch: Partial<OfferEdit>) => (setD((x) => ({ ...x, ...patch })), setNote(null));
  const isOn = saved?.state === 'on';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!d.days.length) return setNote({ ok: false, text: 'Pick at least one day.' });
    const turnOn = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'on';
    void run(async () => {
      let o = saved ? await cafeApi<Offer>(cafe.id, 'PATCH', `/offers/${saved.id}`, d) : await cafeApi<Offer>(cafe.id, 'POST', '/offers', d);
      const keep = () => (setSaved(o), setD(fieldsOf(o)), onSaved(o));
      keep();
      if (turnOn) {
        o = await cafeApi<Offer>(cafe.id, 'POST', `/offers/${o.id}/state`, { state: 'on', allowed: true });
        keep();
      }
      onClose(turnOn ? `“${o.headline}” is on.` : isOn ? 'Saved. Tables that get it from now on see the change.' : 'Saved. Guests don’t see it until you switch it on.');
    });
  };
  const leave = () => (!dirty || confirm('You have changes that aren’t saved. Leave without saving them?')) && onClose();
  const image = imageUrl(d.imageId);
  const t = d.trigger;
  return (
    <form className="setup pc-look" onSubmit={submit}>
      <button type="button" className="link offer-back" onClick={leave}>
        ← All offers
      </button>
      <h2>{offer ? 'Edit offer' : 'New offer'}</h2>
      <div className="pc-look-cols">
        <section className="offer-preview" aria-label="Preview">
          <p className="muted pc-tight">On a guest’s phone, in your cafe’s colours:</p>
          <div className="offer-phone" style={inColours(cafe.theme)}>
            <div inert>
              <OfferCard headline={d.headline || 'Your headline'} text={d.text} terms={d.terms} image={image}>
                <ClaimBar offer={{ claim: null, redeemed: false }} now={0} />
              </OfferCard>
            </div>
          </div>
        </section>
        <div className="form">
          <label>
            Headline
            <input required maxLength={60} value={d.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Free fries with your next pitcher" />
            <small className="muted">{left(60, d.headline)}</small>
          </label>
          <label>
            A line or two about it (optional)
            <textarea rows={3} maxLength={240} value={d.text} onChange={(e) => set({ text: e.target.value })} />
            <small className="muted">{left(240, d.text)}</small>
          </label>
          <label>
            Small print (optional)
            <textarea rows={2} maxLength={300} value={d.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="One per table. Not with other offers." />
            <small className="muted">{left(300, d.terms)}</small>
          </label>
          <div className="pc-logo">
            {image ? <img className="offer-thumb" src={image} alt="The offer’s photo" /> : <span className="muted">No photo yet (optional)</span>}
            <label className="btn">
              {picture.busy ? 'Sending…' : image ? 'Change photo' : 'Add a photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={picture.busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ''; // so the same file can be picked again
                  if (file) void picture.run(async () => set({ imageId: await uploadImage(cafe.id, 'promo', file) }));
                }}
              />
            </label>
            {image && (
              <button type="button" className="btn" onClick={() => (picture.setNote(null), set({ imageId: null }))}>
                Remove
              </button>
            )}
          </div>
          <NoteLine note={picture.note} />

          <fieldset>
            <legend>When a table gets it</legend>
            <label>
              It shows
              <select value={t.on} onChange={(e) => set({ trigger: TRIGGERS[e.target.value as OfferTrigger['on']].start })}>
                {Object.entries(TRIGGERS).map(([k, { label }]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {t.on === 'minutes' && (
              <label>
                Minutes of play
                <Num required min={5} max={240} value={t.minutes} onChange={(n) => set({ trigger: { on: 'minutes', minutes: n ?? 0 } })} />
                <small className="muted">Only time with a game going counts, not the whole visit.</small>
              </label>
            )}
            {t.on === 'games' && (
              <label>
                Finished games
                <Num required min={1} max={20} value={t.games} onChange={(n) => set({ trigger: { on: 'games', games: n ?? 0 } })} />
                <small className="muted">Only games where everyone uses their own phone count. When one phone goes round the table, we can’t see how the game ends.</small>
              </label>
            )}
            <p className="muted pc-tight">It never interrupts a turn: phones show it at the next break in the game.</p>
          </fieldset>

          <fieldset>
            <legend>Which tables</legend>
            <div className="offer-two">
              <label>
                Smallest group
                <Num min={1} max={40} placeholder="Any" value={d.minGroup} onChange={(minGroup) => set({ minGroup })} />
              </label>
              <label>
                Largest group
                <Num min={1} max={40} placeholder="Any" value={d.maxGroup} onChange={(maxGroup) => set({ maxGroup })} />
              </label>
            </div>
            <small className="muted">We count the phones at the table, so someone without one isn’t counted.</small>
          </fieldset>

          <fieldset>
            <legend>Days and hours</legend>
            <div className="offer-days" role="group" aria-label="Days">
              {DAYS.map((name, i) => {
                const on = d.days.includes(i + 1);
                return (
                  <button key={name} type="button" className="chip" aria-pressed={on} aria-label={name} onClick={() => set({ days: (on ? d.days.filter((x) => x !== i + 1) : [...d.days, i + 1]).sort((a, b) => a - b) })}>
                    {name.slice(0, 3)}
                  </button>
                );
              })}
            </div>
            <label className="option">
              <input type="checkbox" checked={!d.hours} onChange={(e) => set({ hours: e.target.checked ? null : { start: 17 * 60, end: 20 * 60 } })} />
              <span>All day</span>
            </label>
            {d.hours && (
              <>
                <div className="offer-two">
                  <label>
                    From
                    <input type="time" required value={toTime(d.hours.start)} onChange={(e) => e.target.value && set({ hours: { ...d.hours!, start: fromTime(e.target.value) } })} />
                  </label>
                  <label>
                    To
                    <input type="time" required value={toTime(d.hours.end)} onChange={(e) => e.target.value && set({ hours: { ...d.hours!, end: fromTime(e.target.value) } })} />
                  </label>
                </div>
                {d.hours.end < d.hours.start && <p className="muted pc-tight">This goes past midnight, into the next morning.</p>}
              </>
            )}
            <div className="offer-two">
              <label>
                First day (optional)
                <input type="date" value={d.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} />
              </label>
              <label>
                Last day (optional)
                <input type="date" value={d.until ?? ''} onChange={(e) => set({ until: e.target.value || null })} />
              </label>
            </div>
            <small className="muted">In your cafe’s time zone: {cafe.timezone.replace(/_/g, ' ')}.</small>
          </fieldset>

          <fieldset>
            <legend>Limits</legend>
            <label>
              How often one table can use it in a visit
              <select value={d.perSession} onChange={(e) => set({ perSession: Number(e.target.value) })}>
                {['Once', 'Twice', '3 times', '4 times', '5 times'].map((text, i) => (
                  <option key={text} value={i + 1}>
                    {text}
                  </option>
                ))}
              </select>
              {d.perSession > 1 && <small className="muted">It comes back only after the table has used it, and at least 30 minutes later.</small>}
            </label>
            <label>
              Stop after this many have been used (optional)
              <Num min={1} max={100_000} placeholder="No limit" value={d.totalCap} onChange={(totalCap) => set({ totalCap })} />
              <small className="muted">Across all tables and days.{saved ? ` Used so far: ${saved.results.redeemed}.` : ''}</small>
            </label>
          </fieldset>
          <p className="offer-sum">
            <strong>In short:</strong> {offerText(d)}.
          </p>
          {isOn ? (
            <p className="muted pc-tight">This offer is on. Whatever you change must be allowed where you are too.</p>
          ) : (
            <label className="option">
              <input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
              <span>
                This offer is allowed where we are, including any rules on alcohol.
                <small className="muted pc-block">Tick this to switch the offer on.</small>
              </span>
            </label>
          )}
        </div>
      </div>
      <div className="start-bar">
        <NoteLine note={note} />
        {isOn ? (
          <button type="submit" className="primary" disabled={busy || !dirty}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        ) : (
          <div className="start-two">
            <button type="submit" className="btn" disabled={busy || (!!saved && !dirty)}>
              Save, keep it off
            </button>
            <button type="submit" value="on" className="btn primary-btn" disabled={busy || !allowed}>
              {busy ? 'Saving…' : 'Switch on'}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}

/** A whole number, or null while the field is empty. */
function Num({ value, onChange, ...rest }: { value: number | null; onChange: (n: number | null) => void; min: number; max: number; required?: boolean; placeholder?: string }) {
  return <input type="number" inputMode="numeric" {...rest} value={value || ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} />;
}
