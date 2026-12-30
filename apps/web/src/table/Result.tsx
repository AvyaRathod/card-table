'use client';
import type { SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import { Confetti } from './Confetti';

/** One bar of the chart: everyone on that place (ties and teams share a bar), under their pictures. */
export interface Bar {
  place: number;
  who: { seat: SeatId; name: string }[];
  /** Instead of the players' names, for a team. */
  title?: string;
  value?: ReactNode;
}

/** Bars from a list with the best first; equal values share a place (1, 1, 3). */
export function barsOf(rows: readonly { who: Bar['who']; title?: string; value: string | number }[]): Bar[] {
  const bars: Bar[] = [];
  let seen = 0;
  for (const r of rows) {
    const last = bars.at(-1);
    if (last && last.value === r.value && !r.title) last.who.push(...r.who);
    else bars.push({ place: seen + 1, who: [...r.who], title: r.title, value: r.value });
    seen++;
  }
  return bars;
}

const FACES_ON_A_BAR = 3;
const namesOn = (b: Bar) => b.title ?? (b.who.length > 2 ? `${b.who[0]!.name} and ${b.who.length - 1} more` : b.who.map((w) => w.name).join(' and '));

/** The top three as a bar chart, 2nd · 1st · 3rd, the players' pictures standing on their bars. */
export function Podium({ bars }: { bars: readonly Bar[] }) {
  const top = bars.slice(0, 3);
  if (!top.length) return null;
  return (
    <ol className="podium" aria-label="Podium">
      {top.map((b, i) => (
        <li key={`${b.place}${b.who[0]?.seat}`} className={`bar${i + 1}`} style={{ order: [1, 0, 2][i], ['--i' as string]: top.length - 1 - i }}>
          <span className="podium-faces">
            {b.who.slice(0, FACES_ON_A_BAR).map((w) => (
              <Avatar key={w.seat} name={w.name} seat={w.seat} />
            ))}
          </span>
          <strong>{namesOn(b)}</strong>
          <span className="podium-bar">
            <b>{b.place}</b>
            {b.value !== undefined && <small>{b.value}</small>}
          </span>
        </li>
      ))}
    </ol>
  );
}

const Page = createContext<{ names: Record<SeatId, string>; chart: (bars: Bar[]) => void } | null>(null);
/** Inside the leaderboard page (else null): who sits where, to put pictures next to names. */
export const useResultPage = () => useContext(Page);

/** A game's result list hands its ranking to the chart on top of the leaderboard page. Outside that page: nothing. */
export function useChart(bars: Bar[] | null) {
  const page = useContext(Page);
  const key = JSON.stringify(bars);
  useLayoutEffect(() => {
    if (bars?.length) page?.chart(bars);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The leaderboard: a page of its own that takes the table's place once a game is over. The chart on top comes from the
 * game's own ranking (`useChart`), else from who won; then the game's stats (`children`), then what to do next (`foot`).
 */
export function ResultPage({ snap, cheer, title, kicker, label = 'Game over', bars, children, foot }: { snap: Snapshot; /** Confetti: only on a winner's phone (on a shared phone, whoever won). */ cheer: boolean; title: string; kicker?: string; label?: string; bars?: Bar[]; children?: ReactNode; foot?: ReactNode }) {
  const [ranked, setChart] = useState<Bar[] | null>(null);
  // Everyone level is nothing to draw.
  const chart = ranked?.length === 1 && ranked[0]!.who.length > FACES_ON_A_BAR ? [] : ranked;
  const seats = snap.seats.filter((s) => s.plays);
  const winners = snap.rules?.winners ?? [];
  const page = useMemo(() => ({ names: Object.fromEntries(snap.seats.map((s) => [s.id, s.name])), chart: setChart }), [snap.seats]);
  const who = (ids: SeatId[]) => ids.map((id) => ({ seat: id, name: page.names[id] ?? '' }));
  const rest = seats.filter((s) => !winners.includes(s.id)).map((s) => s.id);
  const won: Bar[] = winners.length ? [{ place: 1, who: who(winners), value: winners.length > 1 ? 'Winners' : 'Winner' }, ...(rest.length === 1 ? [{ place: winners.length + 1, who: who(rest) }] : [])] : [];
  return (
    <section className="result" aria-label={label}>
      {cheer && <Confetti />}
      <header className="result-head">
        {kicker && <p>{kicker}</p>}
        <h1>{title}</h1>
      </header>
      <Podium bars={bars ?? chart ?? won} />
      <Page value={page}>
        <div className="result-stats">{children}</div>
      </Page>
      {foot && <footer className="result-foot">{foot}</footer>}
    </section>
  );
}
