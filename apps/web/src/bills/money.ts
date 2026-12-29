import { minorUnits } from '@cardtable/schema';

// Amounts are whole minor units (paise, cents). They are read and written as text, by moving the point: never divided.

const digitsOf = (currency: string) => String(minorUnits(currency)).length - 1;
/** The most the server takes. */
const MAX = 1_000_000_000;

/** 124050 → "₹1,240.50", in the reader's own way of writing. */
export function money(minor: number, currency: string): string {
  const digits = digitsOf(currency);
  const s = String(minor).padStart(digits + 1, '0');
  const major = digits ? `${s.slice(0, -digits)}.${s.slice(-digits)}` : s;
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(major as `${number}`);
}
/** "₹", or the code itself where the reader has no sign for it. */
export const signOf = (currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;

/** The digits of a whole number: plain, or grouped the same way throughout (1,234,567 or 1,23,456). Null = neither. */
function whole(s: string): string | null {
  if (/^\d+$/.test(s)) return s;
  const sep = /[^\d]/.exec(s)?.[0];
  if (!sep) return null;
  const parts = s.split(sep);
  if (!parts.every((p) => /^\d+$/.test(p)) || !/^[1-9]\d{0,2}$/.test(parts[0]!) || parts.at(-1)!.length !== 3) return null;
  const middle = parts.slice(1, -1).map((p) => p.length);
  const lakhs = parts[0]!.length <= 2 && middle.every((n) => n === 2);
  return middle.every((n) => n === 3) || lakhs ? parts.join('') : null;
}

/**
 * What staff typed, in minor units, or what is wrong with it. Commas and points may group thousands or mark the decimals,
 * as each country does; only what can be read in one way is taken.
 */
export function parseMoney(text: string, currency: string): number | { error: string } {
  const digits = digitsOf(currency);
  const t = text.trim().replace(/[\s'’]/g, ' ');
  const example = digits ? `1240.${'5'.padEnd(digits, '0')}` : '1240';
  if (!/^\d[\d., ]*$/.test(t)) return { error: `Type only the number, like ${example}.` };
  const grouped = whole(t);
  const cut = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const [before, after] = [t.slice(0, cut), t.slice(cut + 1)];
  const front = cut > 0 && !before.includes(t[cut]!) && /^\d+$/.test(after) && after.length <= digits ? whole(before) : null;
  // 1,234 in a currency with three decimals. A point is how its own country marks them; a comma could be either.
  if (grouped !== null && front !== null && t[cut] === ',') return { error: `Is that ${grouped} or ${front}.${after}? Type it that way, without the comma.` };
  const all = front !== null ? front + after.padEnd(digits, '0') : grouped !== null ? grouped + '0'.repeat(digits) : null;
  if (all === null) return { error: digits ? `That can’t be read as an amount with ${digits} decimals. Type it like ${example}.` : `${currency} has no decimals. Type it like ${example}.` };
  const minor = all.replace(/^0+(?=\d)/, '');
  return minor.length > 10 || Number(minor) > MAX ? { error: 'That is more than a bill can be here. Check the number.' } : Number(minor);
}
