'use client';
import { type CafeLink, type CafeSettings, LINKS_MAX } from '@cardtable/schema';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { cafeOrigin } from '../net/server';
import { QrDownload } from './QrDownload';
import { cafeApi } from './lib';
import { NoteLine, useAction, useUnsaved } from './parts';
import { NO_LOGO, logoData, qrSvg, svgUrl } from './qr';

const IDEAS = ['Window', 'Menu', 'Instagram'];
/** As the server has it (schema CafeLinkEdit). */
const NAME_MAX = 40;

/** Links to the cafe's page, one for each place they are put, so Numbers can tell which place brings people. */
export function Links({ cafe, onNumbers }: { cafe: CafeSettings; onNumbers: () => void }) {
  const [links, setLinks] = useState<CafeLink[] | null>(null);
  const [label, setLabel] = useState('');
  /** undefined: still loading. */
  const [logo, setLogo] = useState<string | null | undefined>();
  const { busy, note, run } = useAction();
  const load = () => run(async () => setLinks((await cafeApi<{ links: CafeLink[] }>(cafe.id, 'GET', '/links')).links));
  useEffect(() => void load(), [cafe.id]);
  const logoId = cafe.qrStyle?.logo ? cafe.logoId : null;
  useEffect(() => {
    let live = true;
    void logoData(logoId).then((l) => live && setLogo(l));
    return () => void (live = false);
  }, [logoId]);

  const add = (name: string) =>
    run(async () => {
      const link = await cafeApi<CafeLink>(cafe.id, 'POST', '/links', { label: name });
      setLinks((all) => [...(all ?? []), link]);
      setLabel('');
      return `${link.label} added. Copy its address or download its code.`;
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void add(label.trim());
  };

  if (!links)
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
  const ideas = IDEAS.filter((i) => !links.some((l) => l.label.toLowerCase() === i.toLowerCase()));
  return (
    <div className="setup">
      <p className="lead">
        Make a separate link and QR code for your window, your menu and your Instagram, and you can see which one brings people. They open your cafe’s page. They don’t open a table: only the card on a table
        does that.
      </p>
      {links.length > 0 && (
        <>
          <p>The codes look like the ones on your tables. How often each one was opened is under Numbers.</p>
          <button type="button" className="link" onClick={onNumbers}>
            Open Numbers
          </button>
          {logoId && logo === null && <p role="status">{NO_LOGO}</p>}
          <ul className="admin-games" aria-label="Your links">
            {links.map((l) => (
              <LinkRow
                key={l.id}
                cafe={cafe}
                link={l}
                logo={logo}
                onSaved={(x) => setLinks((all) => all?.map((y) => (y.id === x.id ? x : y)) ?? null)}
                onRemoved={() => setLinks((all) => all?.filter((y) => y.id !== l.id) ?? null)}
              />
            ))}
          </ul>
        </>
      )}
      {links.length >= LINKS_MAX ? (
        <p>You have {LINKS_MAX} links, which is the most there can be. Remove one to add another.</p>
      ) : (
        <form className="form admin-add" onSubmit={submit}>
          <h2>{links.length ? 'Add another link' : 'Where will you put your first link?'}</h2>
          {ideas.length > 0 && (
            <div className="pc-buttons" role="group" aria-label="Quick suggestions">
              {ideas.map((i) => (
                <button key={i} type="button" className="btn" disabled={busy} onClick={() => void add(i)}>
                  Add {i}
                </button>
              ))}
            </div>
          )}
          <label>
            {ideas.length ? 'Or name it yourself' : 'Name'}
            <input maxLength={NAME_MAX} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Flyer" />
          </label>
          <button type="submit" className="btn" disabled={busy || !label.trim()}>
            Add this link
          </button>
        </form>
      )}
      <NoteLine note={note} />
    </div>
  );
}

function LinkRow({ cafe, link, logo, onSaved, onRemoved }: { cafe: CafeSettings; link: CafeLink; logo: string | null | undefined; onSaved: (l: CafeLink) => void; onRemoved: () => void }) {
  const url = `${cafeOrigin(cafe.slug)}/q/${link.code}`;
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const { busy, note, run } = useAction();
  useEffect(() => {
    if (logo === undefined) return;
    let live = true;
    qrSvg(url, cafe.qrStyle, logo).then((svg) => live && setCode(svgUrl(svg)), () => {}); // no preview: the address and the downloads are still there
    return () => void (live = false);
  }, [url, cafe.qrStyle, logo]);

  const copy = () =>
    // No clipboard on an insecure address.
    Promise.resolve(navigator.clipboard?.writeText(url) ?? Promise.reject()).then(
      () => setCopied(true),
      () => (setCopied(false), field.current?.select()),
    );
  const remove = () =>
    confirm(`Remove ${link.label}? Its link and code still open your cafe’s page, but they are no longer counted.`) &&
    void run(async () => {
      await cafeApi(cafe.id, 'DELETE', `/links/${link.id}`);
      onRemoved();
    });
  return (
    <li className="link-row">
      {code ? <img src={code} alt={`QR code for ${link.label}`} /> : <span className="link-blank" />}
      <div>
        {editing ? (
          <Rename cafeId={cafe.id} link={link} onSaved={(l) => (onSaved(l), setEditing(false))} onClose={() => setEditing(false)} />
        ) : (
          <strong>{link.label}</strong>
        )}
        <input ref={field} readOnly aria-label={`Address of ${link.label}`} value={url} onFocus={(e) => e.target.select()} />
        {copied === false && <p role="status">Your browser didn’t let us copy it. Press and hold the address instead.</p>}
        <div className="pc-buttons">
          <button type="button" className="btn small" aria-live="polite" aria-label={copied ? undefined : `Copy the address of ${link.label}`} onClick={() => void copy()}>
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
          {!editing && (
            <button type="button" className="btn small" aria-label={`Rename ${link.label}`} onClick={() => setEditing(true)}>
              Rename
            </button>
          )}
          <button type="button" className="btn small" disabled={busy} aria-label={`Remove ${link.label}`} onClick={remove}>
            Remove
          </button>
        </div>
        <QrDownload cafe={cafe} text={url} name={link.label} />
        <NoteLine note={note} />
      </div>
    </li>
  );
}

function Rename({ cafeId, link, onSaved, onClose }: { cafeId: string; link: CafeLink; onSaved: (l: CafeLink) => void; onClose: () => void }) {
  const [label, setLabel] = useState(link.label);
  const { busy, note, run } = useAction();
  useUnsaved(label !== link.label);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onSaved(await cafeApi<CafeLink>(cafeId, 'PATCH', `/links/${link.id}`, { label: label.trim() })));
  };
  return (
    <form className="form" aria-label={`Rename ${link.label}`} onSubmit={submit}>
      <label>
        New name
        <input autoFocus required maxLength={NAME_MAX} value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <NoteLine note={note} />
      <span className="sheet-buttons">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn primary-btn" disabled={busy || !label.trim()}>
          Save
        </button>
      </span>
    </form>
  );
}
