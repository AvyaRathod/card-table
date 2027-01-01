'use client';
import { type CafeSettings, PLAIN_QR, QR_CONTRAST, type QrStyle, contrast, nearestReadable } from '@cardtable/schema';
import { type FormEvent, useEffect, useState } from 'react';
import { Colour } from './Look';
import { cafeApi } from './lib';
import { NoteLine, useAction, useUnsaved } from './parts';
import { NO_LOGO, cornerPath, dotsPath, logoData, qrSvg, svgUrl } from './qr';

const SHAPES: [QrStyle['dots'], string][] = [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circles']];
/** A few modules that show how neighbours join. */
const SAMPLE = ['110', '011', '101'];
const same = (a: QrStyle, b: QrStyle) => (Object.keys(PLAIN_QR) as (keyof QrStyle)[]).every((k) => a[k] === b[k]);

/** How the cafe's codes look. `text` is what the preview holds: as long as a real card's, so its squares are as small. */
export function QrDesign({ cafe, text, onCafe }: { cafe: CafeSettings; text: string; onCafe: (c: CafeSettings) => void }) {
  const was = cafe.qrStyle ?? PLAIN_QR;
  const [draft, setDraft] = useState(was);
  const [logo, setLogo] = useState<string | null>(null);
  const [noLogo, setNoLogo] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const { busy, note, setNote, run } = useAction();
  const dirty = !same(draft, was);
  useUnsaved(dirty);
  const wanted = draft.logo ? cafe.logoId : null;
  useEffect(() => {
    let live = true;
    setLogo(null);
    setNoLogo(false);
    void logoData(wanted).then((l) => live && (setLogo(l), setNoLogo(!!wanted && !l)));
    return () => void (live = false);
  }, [wanted]);
  useEffect(() => {
    let live = true;
    qrSvg(text, draft, logo).then(
      (svg) => live && setPreview(svgUrl(svg)),
      () => live && setNote({ ok: false, text: 'The preview could not be made. Check your connection, then open this page again.' }),
    );
    return () => void (live = false);
  }, [text, draft, logo]);

  const change = (patch: Partial<QrStyle>) => (setDraft((d) => ({ ...d, ...patch })), setNote(null));
  const tooLight = contrast(draft.color, '#ffffff') < QR_CONTRAST;
  const fix = tooLight && nearestReadable(draft.color, ['#ffffff'], QR_CONTRAST);
  const own = cafe.theme?.button;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const saved = await cafeApi<CafeSettings>(cafe.id, 'PATCH', '', { qrStyle: same(draft, PLAIN_QR) ? null : draft });
      onCafe(saved);
      setDraft(saved.qrStyle ?? PLAIN_QR);
      return 'Saved. Cards you have already printed keep working. Before you print them all, print one and scan it with your phone.';
    });
  };
  return (
    <details className="qr-design">
      <summary>How your codes look</summary>
      <form className="form" aria-label="How your codes look" onSubmit={submit}>
        <p className="muted pc-tight">Colour, shapes and logo for every code you print or download. Changing them never stops a printed card from working.</p>
        <div className="qr-design-cols">
          <figure>
            {preview && <img src={preview} alt="Preview of a table’s QR code" />}
            <figcaption className="muted">Preview. Try it: point your phone’s camera at it.</figcaption>
          </figure>
          <div className="form">
            <div>
              <Colour label="Colour" value={draft.color} onChange={(color) => change({ color })} />
              {tooLight && (
                <p role="alert" className="pc-problem">
                  This colour is too light for a camera to read on white.{' '}
                  {fix && (
                    <button type="button" className="btn small" onClick={() => change({ color: fix })}>
                      <i aria-hidden="true" style={{ background: fix }} /> Use this darker one
                    </button>
                  )}
                </p>
              )}
              {own && own !== draft.color && (
                <button type="button" className="btn small" onClick={() => change({ color: own })}>
                  <i aria-hidden="true" className="qr-swatch" style={{ background: own }} /> Use the button colour from your Look
                </button>
              )}
            </div>
            <Shapes title="Small squares" value={draft.dots} onChange={(dots) => change({ dots })} size={3} path={(s) => dotsPath(3, (x, y) => SAMPLE[y]![x] === '1', s)} />
            <Shapes title="Three big corners" value={draft.corners} onChange={(corners) => change({ corners })} size={7} path={(s) => cornerPath(0, 0, s)} />
            <label className="option">
              <input type="checkbox" checked={!!wanted} disabled={!cafe.logoId} onChange={(e) => change({ logo: e.target.checked })} />
              <span>
                Your logo in the middle
                <small className="muted pc-block">{cafe.logoId ? 'The Wi-Fi code stays without it.' : 'You have no logo yet. Add it under Cafe details first.'}</small>
              </span>
            </label>
            {noLogo && <p role="alert">{NO_LOGO}</p>}
          </div>
        </div>
        <NoteLine note={note} />
        <span className="sheet-buttons">
          {!same(draft, PLAIN_QR) && (
            <button type="button" className="btn" disabled={busy} onClick={() => change(PLAIN_QR)}>
              Back to plain
            </button>
          )}
          <button type="submit" className="btn primary-btn" disabled={busy || !dirty || tooLight}>
            {busy ? 'Saving…' : 'Save how codes look'}
          </button>
        </span>
      </form>
    </details>
  );
}

function Shapes({ title, value, onChange, size, path }: { title: string; value: QrStyle['dots']; onChange: (s: QrStyle['dots']) => void; size: number; path: (s: QrStyle['dots']) => string }) {
  return (
    <fieldset className="qr-shapes">
      <legend>{title}</legend>
      {SHAPES.map(([s, label]) => (
        <label key={s} className="option">
          <input type="radio" name={title} checked={value === s} onChange={() => onChange(s)} />
          <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
            <path fillRule={size === 7 ? 'evenodd' : undefined} d={path(s)} />
          </svg>
          {label}
        </label>
      ))}
    </fieldset>
  );
}
