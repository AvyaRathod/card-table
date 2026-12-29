import type { OfferEdit } from '@cardtable/schema';

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** 1050 → "5:30 pm" */
const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}`;
const half = (m: number) => (m < 720 ? 'am' : 'pm');
const hoursText = ({ start, end }: { start: number; end: number }) => `${clock(start)}${half(start) === half(end) && start < end ? '' : ` ${half(start)}`}–${clock(end)} ${half(end)}`;

const daysText = (days: number[]) => {
  const d = [...days].sort((a, b) => a - b);
  const names = d.map((n) => DAYS[n - 1]!);
  if (d.length === 7) return 'every day';
  if (d.length > 2 && d.at(-1)! - d[0]! === d.length - 1) return `${names[0]} to ${names.at(-1)}`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? 'no day yet');
};
const dateText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const groupText = ({ minGroup: min, maxGroup: max }: OfferEdit) =>
  min && max ? `Tables of ${min === max ? min : `${min} to ${max}`}` : min && min > 1 ? `Tables of ${min} or more` : max ? `Tables of up to ${max}` : 'Every table';
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Tables of 4 or more, after 30 minutes of play, Monday to Thursday, 5–8 pm" */
export function offerText(o: OfferEdit): string {
  const t = o.trigger;
  return [
    groupText(o),
    t.on === 'open' ? 'as soon as the table opens' : t.on === 'minutes' ? `after ${plural(t.minutes, 'minute')} of play` : `after ${plural(t.games, 'finished game')}`,
    daysText(o.days),
    o.hours ? hoursText(o.hours) : 'all day',
    o.from && o.from === o.until ? `on ${dateText(o.from)} only` : [o.from && `from ${dateText(o.from)}`, o.until && `until ${dateText(o.until)}`].filter(Boolean).join(' '),
    o.perSession > 1 && `up to ${o.perSession} times a table`,
    o.totalCap !== null && `until it has been used ${plural(o.totalCap, 'time')}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** 1050 ↔ "17:30", as a time field has it. */
export const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fromTime = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
