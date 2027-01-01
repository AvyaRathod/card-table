'use client';
import type { CafeSettings, CafeTable } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { cafeOrigin } from '../net/server';
import { PrintSheet } from './PrintSheet';
import { imageUrl, wifiQr } from './lib';
import { NO_LOGO, logoData, qrSvg, svgUrl } from './qr';

/** Six cards fit an A4 and a Letter page alike. */
const PER_PAGE = 6;
type Printable = CafeTable & { token: string };

/** The table cards, as they print. */
export function QrSheet({ cafe, tables, onClose }: { cafe: CafeSettings; tables: Printable[]; onClose: () => void }) {
  const [codes, setCodes] = useState<{ wifi: string | null; of: Record<string, string>; noLogo: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const wanted = cafe.qrStyle?.logo ? cafe.logoId : null;
      const middle = await logoData(wanted);
      const code = async (text: string, inside: string | null) => svgUrl(await qrSvg(text, cafe.qrStyle, inside));
      const of = Object.fromEntries(await Promise.all(tables.map(async (t) => [t.id, await code(`${cafeOrigin(cafe.slug)}/t#${t.token}`, middle)])));
      // Never the logo: a long password makes a dense code, and it prints smaller.
      const wifi = cafe.wifiOnCard && cafe.wifi ? await code(wifiQr(cafe.wifi), null) : null;
      if (live) setCodes({ of, wifi, noLogo: !!wanted && !middle });
    })().catch(() => live && setFailed(true));
    return () => void (live = false);
  }, [cafe, tables]);
  const logo = imageUrl(cafe.logoId);
  const pages = Array.from({ length: Math.ceil(tables.length / PER_PAGE) }, (_, i) => tables.slice(i * PER_PAGE, (i + 1) * PER_PAGE));
  return (
    <PrintSheet label="Table cards to print" ready={!!codes} onClose={onClose} hint={`${tables.length === 1 ? 'One card' : `${tables.length} cards`}, ${PER_PAGE} to a page (A4 or Letter). Cut them out and put each one on its own table.`}>
      {failed && <p role="alert">The codes could not be made. Check your connection, then go back and try again.</p>}
      {codes?.noLogo && (
        <p role="alert" className="qr-note">
          {NO_LOGO}
        </p>
      )}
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
