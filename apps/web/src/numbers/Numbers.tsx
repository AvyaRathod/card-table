'use client';
import type { Numbers as Figures } from '@cardtable/schema';
import { nameOfGame } from '@cardtable/templates';
import { type ReactNode, useEffect, useState } from 'react';
import { accessToken, signOutLocal } from '../auth/auth';
import { money } from '../bills/money';
import { SERVER_URL } from '../net/ws';
import { cafeApi } from '../partner/lib';
import { NoteLine, useAction } from '../partner/parts';
import { useRange } from './range';
import { DASH, busyHours, count, hour, percent, stay } from './words';

const GAMES_FIRST = 10;

/** /partner, Numbers: what happened at this cafe's tables. */
export function Numbers({ cafeId, slug, timezone }: { cafeId: string; slug: string; timezone: string }) {
  const { range, picker } = useRange(timezone);
  const { from, to } = range ?? { from: '', to: '' };
  const [got, setGot] = useState<{ of: string; numbers: Figures } | null>(null);
  const { busy, note, run } = useAction();
  const file = useAction();
  const of = `${from} ${to}`;
  const load = () => run(async () => setGot({ of, numbers: await cafeApi<Figures>(cafeId, 'GET', `/numbers?from=${from}&to=${to}`) }));
  useEffect(() => void (from && to && load()), [from, to]);
  /** Figures of other days than those chosen are never on the screen. */
  const n = got?.of === of ? got.numbers : null;
  const download = () =>
    file.run(async () => {
      const res = await fetch(`${SERVER_URL}/partner/api/${cafeId}/numbers.csv?from=${from}&to=${to}`, { headers: { Authorization: `Bearer ${(await accessToken()) ?? ''}` } }).catch(() => null);
      if (!res) throw new Error('Could not reach the server.');
      if (res.status === 401) signOutLocal();
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `server error ${res.status}`);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = `${slug}-${from}-to-${to}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    });
  return (
    <div className="numbers ph-no-capture">
      <p className="lead">What happened at your tables. A stay is one group at one table, from opening it until it is closed. It counts on the day it began.</p>
      {picker}
      {note && !busy ? (
        <>
          <NoteLine note={note} />
          <button type="button" className="btn" onClick={() => void load()}>
            Try again
          </button>
        </>
      ) : !range ? (
        <p className="muted">Pick a first and a last day.</p>
      ) : !n ? (
        <p className="muted">Loading…</p>
      ) : n.sessions === 0 && !n.byHour.some(Boolean) && !n.offers.length ? (
        <p>No table was opened in these days. A stay appears here when a guest scans a table’s QR, or when staff seat a table.</p>
      ) : (
        <>
          <Report n={n} />
          <section>
            <h2>Every stay, as a file</h2>
            <p className="muted">One line for each stay in these days, with its times, games and bill. It opens in Excel or Google Sheets.</p>
            <NoteLine note={file.note} />
            <button type="button" className="btn" disabled={file.busy} onClick={() => void download()}>
              {file.busy ? 'One moment…' : 'Download the file (CSV)'}
            </button>
          </section>
        </>
      )}
    </div>
  );
}

function Tiles({ of }: { of: [string, ReactNode][] }) {
  return (
    <dl className="admin-tiles">
      {of.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Light rows: a name, a bar, a figure. */
function Bars({ rows, label }: { label: string; rows: { key: string | number; name: string; value: number; text: string }[] }) {
  const most = Math.max(...rows.map((r) => r.value));
  return (
    <ul className="num-bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key}>
          <span>{r.name}</span>
          <i aria-hidden="true">
            <b style={{ width: `${most ? (r.value / most) * 100 : 0}%` }} />
          </i>
          <span>{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

const plural = (n: number, one: string, more: string) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

function Report({ n }: { n: Figures }) {
  const cash = (minor: number | null) => (minor === null ? DASH : money(minor, n.currency));
  const { restarted, short } = n.leftOut;
  const out = [short && `${short.toLocaleString()} shorter than 2 minutes`, restarted && `${restarted.toLocaleString()} restarted by staff`].filter(Boolean).join(' and ');
  const games = n.games.map((g) => ({ key: g.gameId, name: nameOfGame(g.gameId) ?? g.gameId, value: g.plays, text: `${g.plays.toLocaleString()} × · ${stay(g.minutes * 60)}` }));
  const hours = busyHours(n.byHour);
  return (
    <>
      <section>
        <h2>Stays</h2>
        <Tiles
          of={[
            ['Stays', n.sessions.toLocaleString()],
            ['Average stay', stay(n.averageStaySeconds)],
            ['Played a game', percent(n.playedShare)],
            ['Phones at once per stay', count(n.averagePhones)],
          ]}
        />
        {out && <p>Left out of all averages: {out}.</p>}
        {n.estimated > 0 && <p>{plural(n.estimated, 'stay', 'stays')} ended without staff closing the table. Their end is the last time a phone was seen there, so it’s an estimate.</p>}
        <p>
          {n.averageParty
            ? `People per stay: ${count(n.averageParty.people)}, from the ${plural(n.averageParty.sessions, 'stay', 'stays')} where staff entered it.`
            : 'People per stay: not known. Staff can enter it for each table on the live tables page.'}{' '}
          Phones aren’t people: some share one, some never join.
        </p>
        <p className="muted">Tables that are open now count as stays, but not in the average stay.</p>
      </section>
      <section>
        <h2>Bills</h2>
        <Tiles
          of={[
            ['Average bill', cash(n.bills.average)],
            ['Spend per person', cash(n.bills.perPerson)],
            ['Spend per table and hour', cash(n.bills.perTableHour)],
            ['Bills used', n.bills.paid.toLocaleString()],
          ]}
        />
        <p className="muted">
          {n.bills.paid
            ? `Only bills marked paid, with an amount in ${n.currency}. Spend per person uses only the stays where staff entered how many people sat there. Spend per table and hour is all those bills together, divided by the hours their tables were taken; it shows once those add up to 5 hours.`
            : 'No bill in these days was marked paid with an amount. Staff do that on the live tables page.'}
        </p>
      </section>
      {hours.length > 0 && (
        <section>
          <h2>Tables in use, by hour</h2>
          <Bars label="Tables in use, by hour" rows={hours.map((h) => ({ key: h, name: hour(h), value: n.byHour[h]!, text: n.byHour[h]! > 0 && n.byHour[h]! < 0.1 ? 'under 0.1' : count(n.byHour[h]!) }))} />
          <p className="muted">How many tables were taken on average in that hour, over all the days you picked. Days you were closed count too, and pull it down.</p>
        </section>
      )}
      <section>
        <h2>Games</h2>
        {games.length ? (
          <>
            <Bars label="Games" rows={games.slice(0, GAMES_FIRST)} />
            {games.length > GAMES_FIRST && (
              <details>
                <summary>{games.length - GAMES_FIRST} more</summary>
                <Bars label="Other games" rows={games.slice(GAMES_FIRST)} />
              </details>
            )}
            <p className="muted">How often each game was started at a table, and for how long in all. Games are kept for 12 months.</p>
          </>
        ) : (
          <p>No game was played at a table in these days.</p>
        )}
      </section>
      {n.offers.length > 0 && (
        <section>
          <h2>Offers</h2>
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Offer</th>
                <th scope="col">Shown</th>
                <th scope="col">Closed</th>
                <th scope="col">Claimed</th>
                <th scope="col">Redeemed</th>
              </tr>
            </thead>
            <tbody>
              {n.offers.map((o) => (
                <tr key={o.id}>
                  <th scope="row">{o.headline}</th>
                  <td>{o.shown.toLocaleString()}</td>
                  <td>{o.closed.toLocaleString()}</td>
                  <td>{o.claimed.toLocaleString()}</td>
                  <td>{o.redeemed.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Claimed: a guest asked for the code. Redeemed: staff entered it, so the guest got the offer. This is kept for 12 months.</p>
        </section>
      )}
      <section>
        <h2>Did they play?</h2>
        {n.compare ? (
          <>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Paid stays</th>
                  <th scope="col">Played</th>
                  <th scope="col">Didn’t play</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['How many', (s) => s.sessions.toLocaleString()],
                    ['Average stay', (s) => stay(s.averageStaySeconds)],
                    ['Average bill', (s) => cash(s.averageBill)],
                    ['Spend per table and hour', (s) => cash(s.perTableHour)],
                  ] as [string, (s: NonNullable<Figures['compare']>['played']) => string][]
                ).map(([label, of]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{of(n.compare!.played)}</td>
                    <td>{of(n.compare!.didNot)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Groups that play may differ in other ways, so this is not proof that games raise spending.</p>
          </>
        ) : (
          <p className="muted">Groups that played next to groups that didn’t. This appears once there are at least 30 paid bills on both sides: fewer would say nothing. Try more days.</p>
        )}
      </section>
    </>
  );
}
