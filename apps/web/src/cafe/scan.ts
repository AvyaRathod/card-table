import { SCAN_AGAIN_MS } from '@cardtable/schema';
import { newId } from '../profile';

const KEY = 'cardtable.scans';

/** Short and one way: a table's token must not stay on the phone. Two codes that meet here within the hour would count as one, 1 in 4 billion. */
const short = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36);

/** The number a scan is counted under (schema qr.ts): the same for a second scan of `target`, a table's token or a link's code, within the hour. */
export function scanId(target: string): string {
  const key = short(target);
  const now = Date.now();
  try {
    const kept = Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, { id: string; at: number }>);
    const scans = Object.fromEntries(kept.filter(([, s]) => Math.abs(now - s.at) < SCAN_AGAIN_MS)); // abs: the clock was put back
    const mine = (scans[key] ??= { id: newId(), at: now });
    localStorage.setItem(KEY, JSON.stringify(scans));
    return mine.id;
  } catch {
    return newId(); // Storage blocked: only a second scan is counted again.
  }
}
