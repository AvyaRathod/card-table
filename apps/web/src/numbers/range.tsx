'use client';
import { useState } from 'react';

const DAY = 86_400_000;
const PERIODS = [
  ['Today', 1],
  ['7 days', 7],
  ['30 days', 30],
  ['Other days', 0],
] as const;
export type Range = { from: string; to: string };

/** Today's date (2026-03-02) on the wall of the cafe, or without a time zone where the reader is. */
export const todayIn = (timeZone?: string, now = new Date()) => now.toLocaleDateString('sv-SE', { timeZone }); // Swedish dates are written like that
const daysBack = (day: string, n: number) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);

/** The days to look at, today included, and the buttons that choose them. `range` is null while a day is missing. */
export function useRange(timeZone?: string) {
  const [days, setDays] = useState<number>(7);
  const today = todayIn(timeZone);
  const [own, setOwn] = useState<Range>({ from: daysBack(today, 29), to: today });
  const range = days ? { from: daysBack(today, days - 1), to: today } : own.from && own.to ? own : null;
  const picker = (
    <>
      <div className="admin-periods" role="group" aria-label="Which days">
        {PERIODS.map(([label, n]) => (
          <button key={label} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
            {label}
          </button>
        ))}
      </div>
      {!days && (
        <div className="num-days">
          <label>
            First day
            <input type="date" max={own.to || undefined} value={own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })} />
          </label>
          <label>
            Last day
            <input type="date" min={own.from || undefined} value={own.to} onChange={(e) => setOwn({ ...own, to: e.target.value })} />
          </label>
        </div>
      )}
    </>
  );
  return { range, picker };
}
