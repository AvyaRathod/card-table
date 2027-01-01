'use client';
import type { CafeSettings } from '@cardtable/schema';
import { NoteLine, useAction } from './parts';
import { NO_LOGO, logoData, qrPng, qrSvg } from './qr';

/** One code as a file, in the cafe's style: for a menu, a poster or a print shop. `name` is what it is for: "Table 7", "Window". */
export function QrDownload({ cafe, text, name }: { cafe: CafeSettings; text: string; name: string }) {
  const { busy, note, run } = useAction();
  const save = (type: 'png' | 'svg') =>
    run(async () => {
      const wanted = cafe.qrStyle?.logo ? cafe.logoId : null;
      const logo = await logoData(wanted);
      const svg = await qrSvg(text, cafe.qrStyle, logo);
      const url = URL.createObjectURL(type === 'png' ? await qrPng(svg) : new Blob([svg], { type: 'image/svg+xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cafe.slug}-${name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}.${type}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); // some browsers read it only after the click
      if (wanted && !logo) return NO_LOGO;
    });
  return (
    <div className="qr-save" role="group" aria-label={`Download the QR code for ${name}`}>
      <span>Download code</span>
      {(['png', 'svg'] as const).map((type) => (
        <button key={type} type="button" className="btn small" disabled={busy} aria-label={`Download the QR code for ${name} as ${type.toUpperCase()}`} onClick={() => void save(type)}>
          {type.toUpperCase()}
        </button>
      ))}
      <NoteLine note={note} />
    </div>
  );
}
