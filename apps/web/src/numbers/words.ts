/** Without a value: a dash. */
export const DASH = '–';
/** "1 h 5 min" */
export const stay = (seconds: number | null) => {
  if (seconds === null) return DASH;
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};
export const count = (n: number | null) => (n === null ? DASH : n.toLocaleString(undefined, { maximumFractionDigits: 1 }));
export const percent = (share: number | null) => (share === null ? DASH : share.toLocaleString(undefined, { style: 'percent' }));
export const hour = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** "Mon 2 Mar", from 2026-03-02. */
export const date = (day: string) => new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** The hours worth showing, in the order of an evening: from the end of the longest quiet stretch round the clock. */
export function busyHours(byHour: readonly number[]): number[] {
  const quiet = (h: number) => !byHour[h % 24];
  let best = { start: 0, length: 0 };
  for (let start = 0; start < 24; start++) {
    let length = 0;
    while (length < 24 && quiet(start + length)) length++;
    if (length > best.length) best = { start, length };
  }
  return Array.from({ length: 24 - best.length }, (_, i) => (best.start + best.length + i) % 24);
}
