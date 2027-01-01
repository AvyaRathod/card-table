import type { QrStyle } from '@cardtable/schema';
import { PLAIN_QR } from '@cardtable/schema';
import { imageUrl } from './lib';

// A cafe's QR codes as SVG: one unit is one module (the small squares a code is made of).

const QUIET = 4;
const num = (v: number) => +v.toFixed(3);
/** A box with round corners, as a path; `r` of half its side is a circle. */
const box = (x: number, y: number, w: number, h: number, r: number) => {
  const arc = (dx: number, dy: number) => (r ? `a${r} ${r} 0 0 1 ${num(dx)} ${num(dy)}` : '');
  return `M${num(x + r)} ${num(y)}h${num(w - 2 * r)}${arc(r, r)}v${num(h - 2 * r)}${arc(-r, r)}h${num(2 * r - w)}${arc(-r, -r)}v${num(2 * r - h)}${arc(r, -r)}z`;
};

/** The dark modules of a grid of `n` by `n`, as one path. */
export function dotsPath(n: number, dark: (x: number, y: number) => boolean, dots: QrStyle['dots']): string {
  let d = '';
  if (dots === 'circle') {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (dark(x, y)) d += box(x + 0.03, y + 0.03, 0.94, 0.94, 0.47);
    return d;
  }
  // Every run across and every run down, laid over each other: no edge is left between neighbours to print as a hairline.
  const r = dots === 'rounded' ? 0.4 : 0;
  for (const across of [true, false])
    for (let line = 0; line < n; line++)
      for (let i = 0, from = -1; i <= n; i++) {
        const on = i < n && (across ? dark(i, line) : dark(line, i));
        if (on && from < 0) from = i;
        if (on || from < 0) continue;
        d += across ? box(from, line, i - from, 1, r) : box(line, from, 1, i - from, r);
        from = -1;
      }
  return d;
}

/** A corner pattern, as one path to fill "evenodd": 7 wide, a ring 1 thick, white, then 3 in the middle. Cameras look for those widths. */
export function cornerPath(x: number, y: number, corners: QrStyle['corners']): string {
  const [out, gap, mid] = { square: [0, 0, 0], rounded: [2, 1.2, 0.9], circle: [3.5, 2.5, 1.5] }[corners] as [number, number, number];
  return box(x, y, 7, 7, out) + box(x + 1, y + 1, 5, 5, gap) + box(x + 2, y + 2, 3, 3, mid);
}

/** The middles of the small 5 by 5 targets (none in the three corners), by the QR standard's spacing. */
export function targets(n: number): [number, number][] {
  const version = (n - 17) / 4;
  if (version < 2) return [];
  const steps = Math.floor(version / 7) + 1;
  const step = version === 32 ? 26 : 2 * Math.ceil((n - 13) / (2 * steps));
  const at = [6, ...Array.from({ length: steps }, (_, i) => n - 7 - i * step).reverse()];
  return at.flatMap((x) => at.map((y): [number, number] => [x, y])).filter(([x, y]) => !(x === 6 && (y === 6 || y === n - 7)) && !(x === n - 7 && y === 6));
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The code for `text` as an SVG file, always on white: cameras need it. `logo` is a data: URL, drawn only when the style asks for it. */
export async function qrSvg(text: string, style: QrStyle | null, logo: string | null): Promise<string> {
  const { color, dots, corners, logo: wanted } = style ?? PLAIN_QR;
  const middle = wanted ? logo : null;
  const QR = (await import('qrcode')).default;
  // A logo hides modules, which only the highest correction makes up for.
  const { size: n, data } = QR.create(text, { errorCorrectionLevel: middle ? 'H' : 'M' }).modules;
  // Odd like the code itself, so the white box hides whole modules only; at most 22% of the width.
  const side = middle ? 2 * Math.floor((n * 0.22 - 1) / 2) + 1 : 0;
  const at = (n - side) / 2;
  const hidden = (v: number) => v >= at && v < at + side;
  const corner = (x: number, y: number) => (x < 7 || x >= n - 7) && (y < 7 || (y >= n - 7 && x < 7));
  const dark = (x: number, y: number) => !!data[y * n + x] && !corner(x, y) && !(hidden(x) && hidden(y));
  // Taken apart into circles, a target is lost to some cameras when the code is big in view: its modules stay joined.
  const joined = dots === 'circle' ? targets(n) : [];
  const target = (x: number, y: number) => joined.some(([a, b]) => Math.abs(x - a) <= 2 && Math.abs(y - b) <= 2);
  const all = n + 2 * QUIET;
  // Whole pixels for each module, at least 1024 in all: a PNG of this size comes out sharp. Firefox and Safari need the size to be there.
  const px = Math.ceil(1024 / all) * all;
  const ink = escape(color);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${px}" height="${px}" viewBox="0 0 ${all} ${all}">` +
    `<rect width="${all}" height="${all}" fill="#ffffff"/><g transform="translate(${QUIET} ${QUIET})" fill="${ink}">` +
    `<path d="${dotsPath(n, (x, y) => dark(x, y) && !target(x, y), dots)}${joined.length ? dotsPath(n, (x, y) => dark(x, y) && target(x, y), 'rounded') : ''}"/>` +
    `<path fill-rule="evenodd" d="${cornerPath(0, 0, corners)}${cornerPath(n - 7, 0, corners)}${cornerPath(0, n - 7, corners)}"/>` +
    // xlink:href: older print software knows no other.
    (middle ? `<image x="${at + 0.5}" y="${at + 0.5}" width="${side - 1}" height="${side - 1}" preserveAspectRatio="xMidYMid meet" xlink:href="${escape(middle)}"/>` : '') +
    '</g></svg>'
  );
}

export const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

async function picture(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return { c, g: c.getContext('2d')! };
}

/** The cafe's logo as a PNG data URL (logos are often WebP, which print shops can't open); null when there is none or it can't be loaded. */
export async function logoData(logoId: string | null): Promise<string | null> {
  const url = imageUrl(logoId);
  if (!url) return null;
  let blob = '';
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    blob = URL.createObjectURL(await res.blob());
    const img = await picture(blob);
    const { c, g } = canvas(img.naturalWidth, img.naturalHeight);
    g.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(blob);
  }
}
/** To show when the style asks for the logo, the cafe has one, and `logoData` gave null. */
export const NO_LOGO = 'Your logo could not be loaded, so it is left out. The code still works. Check your connection and try again to have the logo in it.';

/** A code from `qrSvg` as a PNG, at the SVG's own size. */
export async function qrPng(svg: string): Promise<Blob> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  // Safari may paint an SVG before the picture inside it is ready, so the logo is taken out and drawn on its own.
  const logo = doc.querySelector('image');
  logo?.remove();
  const code = await picture(svgUrl(new XMLSerializer().serializeToString(doc)));
  const size = Number(doc.documentElement.getAttribute('width'));
  const { c, g } = canvas(size, size);
  g.drawImage(code, 0, 0, size, size);
  if (logo) {
    const img = await picture(logo.getAttribute('xlink:href')!);
    const room = (Number(logo.getAttribute('width')) * size) / Number(doc.documentElement.getAttribute('viewBox')!.split(' ')[2]);
    const fit = room / Math.max(img.naturalWidth, img.naturalHeight);
    const [w, h] = [img.naturalWidth * fit, img.naturalHeight * fit];
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  }
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not make the picture. Try the SVG instead.'))), 'image/png'));
}
