'use client';
import type { CafeSettings, CafeTable } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { PrintSheet } from './PrintSheet';
import { imageUrl, wifiQr } from './lib';

/** Six cards fit an A4 and a Letter page alike. */
const PER_PAGE = 6;
type Printable = CafeTable & { token: string };

/** The table cards, as they print. */
export function QrSheet({ cafe, tables, onClose }: { cafe: CafeSettings; tables: Printable[]; onClose: () => void }) {
  const [codes, setCodes] = useState<{ wifi: string | null; of: Record<string, string> } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const QR = (await import('qrcode')).default;
      // Always dark on white, whatever the cafe's look: cameras need it.
      const svg = async (text: string) => `data:image/svg+xml;utf8,${encodeURIComponent(await QR.toString(text, { type: 'svg', margin: 2, color: { dark: '#000000', light: '#ffffff' } }))}`;
      const of = Object.fromEntries(await Promise.all(tables.map(async (t) => [t.id, await svg(`${location.origin}/t#${t.token}`)])));
      const wifi = cafe.wifiOnCard && cafe.wifi ? await svg(wifiQr(cafe.wifi)) : null;
      if (live) setCodes({ of, wifi });
    })().catch(() => live && setFailed(true));
    return () => void (live = false);
  }, [cafe, tables]);
  const logo = imageUrl(cafe.logoId);
  const pages = Array.from({ length: Math.ceil(tables.length / PER_PAGE) }, (_, i) => tables.slice(i * PER_PAGE, (i + 1) * PER_PAGE));
  return (
    <PrintSheet label="Table cards to print" ready={!!codes} onClose={onClose} hint={`${tables.length === 1 ? 'One card' : `${tables.length} cards`}, ${PER_PAGE} to a page (A4 or Letter). Cut them out and put each one on its own table.`}>
      {failed && <p role="alert">The codes could not be made. Check your connection, then go back and try again.</p>}
      {!codes && !failed && <p>Making the codes…</p>}
      {codes &&
        pages.map((page) => (
          <div key={page[0]!.id} className="qr-page">
            {page.map((t) => (
              <article key={t.id} className="qr-card">
                <header>
                  {logo && <img src={logo} alt="" />}
                  <span>{cafe.name}</span>
                </header>
                <h2>{t.label}</h2>
                <div className="qr-codes">
                  <figure>
                    <img src={codes.of[t.id]} alt={`QR code for ${t.label}`} />
                    <figcaption>Scan to play</figcaption>
                  </figure>
                  {codes.wifi && (
                    <figure className="qr-wifi">
                      <img src={codes.wifi} alt="QR code that joins the guest Wi-Fi" />
                      <figcaption>Join our Wi-Fi</figcaption>
                    </figure>
                  )}
                </div>
              </article>
            ))}
          </div>
        ))}
    </PrintSheet>
  );
}
