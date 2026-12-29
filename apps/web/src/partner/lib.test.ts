import { CafeEdit, IMAGE_MAX_BYTES, Theme, themeProblems } from '@cardtable/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { homeOf } from '../auth/homeOf';
import type { Me } from '../lobby/api';
import { parsePlace, shrinkImage, wifiQr } from './lib';
import { LOOKS } from './looks';

afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it('every ready-made look is a valid theme that can be published as it is', () => {
  expect(LOOKS.length).toBeGreaterThanOrEqual(4);
  for (const { name, theme } of LOOKS) {
    expect(Theme.parse(theme), name).toEqual(theme);
    expect(themeProblems(theme), name).toEqual([]);
  }
});

it('Wi-Fi code: special characters are escaped, an empty password is an open network', () => {
  expect(wifiQr({ name: 'HopHouse-Guest', password: 'hops-and-malt' })).toBe('WIFI:T:WPA;S:HopHouse-Guest;P:hops-and-malt;;');
  expect(wifiQr({ name: 'a;b,c:d"e\\f', password: '\\;,:"pass' })).toBe('WIFI:T:WPA;S:a\\;b\\,c\\:d\\"e\\\\f;P:\\\\\\;\\,\\:\\"pass;;');
  expect(wifiQr({ name: 'Free; Wi-Fi', password: '' })).toBe('WIFI:T:nopass;S:Free\\; Wi-Fi;;');
});

it('coordinates: as maps show them; anything unclear is refused', () => {
  expect(parsePlace('12.9716, 77.5946')).toEqual({ lat: 12.9716, lng: 77.5946 });
  expect(parsePlace(' (-33.8688,151.2093) ')).toEqual({ lat: -33.8688, lng: 151.2093 });
  expect(parsePlace('33.8688° S, 70.6° W')).toEqual({ lat: -33.8688, lng: -70.6 });
  for (const bad of ['', 'MG Road', '12.97', '97.1, 20', '12.9, 190', '12,97 77,59', '12.9 77.5 3']) expect(parsePlace(bad), bad).toBeNull();
  expect(CafeEdit.safeParse({ place: parsePlace('12.9716, 77.5946') }).success).toBe(true);
});

it('after sign-in: a next page it may open, else the account’s own', () => {
  const user = (role: Me['role'], ...roles: ('admin' | 'staff')[]): Me => ({ id: 'u', email: 'a@b.c', role, cafes: roles.map((r, i) => ({ id: `${i}`, name: 'x', role: r })) });
  expect(homeOf(user('admin', 'staff'), null)).toBe('/admin');
  expect(homeOf(user('player', 'staff', 'admin'), null)).toBe('/partner');
  expect(homeOf(user('player', 'staff'), null)).toBe('/staff');
  expect(homeOf(user('player'), null)).toBe('/profile');
  expect(homeOf({ id: 'u', email: '', role: 'player' }, null)).toBe('/profile'); // an older server sends no cafes
  expect(homeOf(user('player', 'admin'), '/admin')).toBe('/partner');
  expect(homeOf(user('player', 'admin'), '/room#ABC')).toBe('/room#ABC');
});

describe('pictures', () => {
  /** A browser whose encoder gives `size(type, quality, pixels)` bytes, and answers `webp` when asked for WebP. */
  function browser(natural: [number, number], webp: string, size: (type: string, q: number, px: number) => number) {
    vi.stubGlobal('Image', class { src = ''; naturalWidth = natural[0]; naturalHeight = natural[1]; decode = () => Promise.resolve(); });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    const sizes: [number, number][] = [];
    const whites: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage: () => {}, fillRect: () => whites.push('white') })) as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type = '', q = 1) {
      sizes.push([this.width, this.height]);
      const real = type === 'image/webp' ? webp : type;
      done(new Blob([new Uint8Array(size(real, q, this.width * this.height))], { type: real }));
    });
    return { sizes, whites };
  }
  const file = new Blob(['x']);

  it('fits the longest side, never larger than it was', async () => {
    const big = browser([4000, 2000], 'image/webp', () => 1000);
    expect((await shrinkImage(file, 512)).type).toBe('image/webp');
    expect(big.sizes).toEqual([[512, 256]]);
    const small = browser([100, 80], 'image/webp', () => 1000);
    await shrinkImage(file, 512);
    expect(small.sizes[0]).toEqual([100, 80]);
  });
  it('lowers the quality, then the size, until it is small enough', async () => {
    const b = browser([1280, 1280], 'image/webp', (_t, q, px) => (px * q) / 2);
    const out = await shrinkImage(file, 1280);
    expect(out.size).toBeLessThanOrEqual(IMAGE_MAX_BYTES);
    expect(b.sizes.at(-1)![0]).toBeLessThan(1280);
  });
  it('without WebP: a small PNG stays (see-through logos); a big one becomes a JPEG on white', async () => {
    browser([512, 512], 'image/png', () => 1000);
    expect((await shrinkImage(file, 512)).type).toBe('image/png');
    const b = browser([1280, 900], 'image/png', (t) => (t === 'image/png' ? 2_000_000 : 200_000));
    expect((await shrinkImage(file, 1280)).type).toBe('image/jpeg');
    expect(b.whites).toHaveLength(1);
  });
});
