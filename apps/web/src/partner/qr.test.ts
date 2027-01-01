import { PLAIN_QR, type QrStyle } from '@cardtable/schema';
import QR from 'qrcode';
import { describe, expect, it } from 'vitest';
import { cornerPath, dotsPath, qrSvg, targets } from './qr';

const TEXT = 'https://unseriousgames.app/t#Abcdefghijklmnopqrst_1';
const LOGO = 'data:image/png;base64,AAAA';
const style = (more: Partial<QrStyle> = {}): QrStyle => ({ ...PLAIN_QR, ...more });
/** Every box of a path, as [x, y, width, height]. Only square-cornered ones. */
const boxes = (d: string) => [...d.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)h/g)].map((m) => m.slice(1).map(Number) as [number, number, number, number]);
const read = (svg: string) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  const [dots, corners] = [...doc.querySelectorAll('path')].map((p) => p.getAttribute('d')!);
  const all = Number(doc.documentElement.getAttribute('viewBox')!.split(' ')[2]);
  const filled = new Set(boxes(dots!).flatMap(([x, y, w, h]) => Array.from({ length: w * h }, (_, i) => `${x + (i % w)},${y + Math.floor(i / w)}`)));
  return { doc, n: all - 8, filled, corners: corners!, image: doc.querySelector('image') };
};
const inCorner = (x: number, y: number, n: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);

describe('qrSvg', () => {
  it('plain: exactly the code’s own modules, black on white, four modules of white around, at a size with whole pixels', async () => {
    const svg = await qrSvg(TEXT, null, LOGO);
    expect(svg).toBe(await qrSvg(TEXT, PLAIN_QR, null));
    const { doc, n, filled, corners, image } = read(svg);
    const { size, data } = QR.create(TEXT, { errorCorrectionLevel: 'M' }).modules;
    expect(n).toBe(size);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) expect(filled.has(`${x},${y}`), `${x},${y}`).toBe(!!data[y * n + x] && !inCorner(x, y, n));
    expect(boxes(corners)).toEqual([[0, 0], [n - 7, 0], [0, n - 7]].flatMap(([x, y]) => [[x, y, 7, 7], [x! + 1, y! + 1, 5, 5], [x! + 2, y! + 2, 3, 3]]));
    expect(doc.querySelector('rect')!.getAttribute('fill')).toBe('#ffffff');
    expect(doc.querySelector('g')!.getAttribute('transform')).toBe('translate(4 4)');
    expect(image).toBeNull();
    const px = Number(doc.documentElement.getAttribute('width'));
    expect(px).toBeGreaterThanOrEqual(1024);
    expect(px % (n + 8)).toBe(0);
  });
  it('a logo: the highest correction, a clear box of whole modules in the middle, and the picture inside it', async () => {
    const { n, filled, image } = read(await qrSvg(TEXT, style({ logo: true }), LOGO));
    expect(n).toBe(QR.create(TEXT, { errorCorrectionLevel: 'H' }).modules.size);
    const at = Number(image!.getAttribute('x')) - 0.5;
    const side = Number(image!.getAttribute('width')) + 1;
    expect(Number.isInteger(at) && at * 2 + side === n).toBe(true);
    expect(side / n).toBeGreaterThan(0.15);
    expect(side / n).toBeLessThanOrEqual(0.22);
    expect([...filled].filter((c) => c.split(',').every((v) => Number(v) >= at && Number(v) < at + side))).toEqual([]);
  });
  it('no logo unless the style asks for it and there is one', async () => {
    expect(await qrSvg(TEXT, style(), LOGO)).not.toContain('<image');
    expect(await qrSvg(TEXT, style({ logo: true }), null)).toBe(await qrSvg(TEXT, null, null));
  });
  it('nothing put in can break out of its place', async () => {
    const bad = '"/><script>alert(1)</script>&';
    const { doc, image } = read(await qrSvg(TEXT, { ...style({ logo: true }), color: bad }, bad));
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('g')!.getAttribute('fill')).toBe(bad);
    expect(image!.getAttribute('xlink:href')).toBe(bad);
  });
});

it('shapes: neighbours join without an edge between them; circles stand alone; round corners keep their widths', () => {
  const two = (x: number, y: number) => y === 0 && x < 2;
  expect(boxes(dotsPath(2, two, 'square'))).toContainEqual([0, 0, 2, 1]);
  expect(dotsPath(2, two, 'rounded')).toContain('M0.4 0h1.2');
  expect(dotsPath(2, two, 'circle').match(/M/g)).toHaveLength(2);
  expect(cornerPath(0, 0, 'circle')).toMatch(/^M3\.5 0h0a3\.5.*M3\.5 1h0a2\.5.*M3\.5 2h0a1\.5/);
});

it('the small targets are where the code has them, in every size of code, and stay joined among circles', async () => {
  for (let version = 2; version <= 40; version++) {
    const { size: n, data } = QR.create('1', { version, errorCorrectionLevel: 'L' }).modules;
    const ring = (x: number, y: number) => [-2, -1, 0, 1, 2].flatMap((dy) => [-2, -1, 0, 1, 2].map((dx) => !!data[(y + dy) * n + x + dx] === (Math.max(Math.abs(dx), Math.abs(dy)) !== 1)));
    expect(targets(n), `version ${version}`).toHaveLength((Math.floor(version / 7) + 2) ** 2 - 3);
    for (const [x, y] of targets(n)) expect(ring(x, y).every(Boolean), `version ${version} at ${x},${y}`).toBe(true);
  }
  const svg = await qrSvg(TEXT, style({ dots: 'circle' }), null);
  const n = QR.create(TEXT, { errorCorrectionLevel: 'M' }).modules.size;
  expect(svg).toContain(`M${n - 9 + 0.4} ${n - 9}h4.2`); // the target's top edge, five modules in one piece
});
