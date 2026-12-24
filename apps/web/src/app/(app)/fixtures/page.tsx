'use client';
import type { GameIntent, RulesIntent } from '@cardtable/schema';
import { notFound } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fixtures } from '../../../table/fixtures';
import { Table } from '../../../table/Table';

/** Dev-only: hand-written snapshots so the table UI is reviewable without an engine. Intents are shown, not applied. */
export default function Fixtures() {
  if (process.env.NODE_ENV === 'production') notFound();
  const [i, setI] = useState(0);
  const [last, setLast] = useState<GameIntent | RulesIntent | null>(null);
  // `#2` opens the third fixture, for review links and screenshots.
  useEffect(() => setI(Math.min(fixtures.length - 1, Number(location.hash.slice(1)) || 0)), []);
  const f = fixtures[i]!;
  return (
    <main className="play">
      <nav className="seats" aria-label="Fixtures">
        {fixtures.map((x, j) => (
          <button key={x.name} type="button" className="chip" aria-pressed={i === j} onClick={() => (setI(j), setLast(null))}>
            {x.name}
          </button>
        ))}
      </nav>
      {last && <pre className="toast">{JSON.stringify(last)}</pre>}
      <Table key={f.name} def={f.def} snapshot={f.snapshot} viewer={f.viewer} send={setLast} sendRules={setLast} log={f.log} coach={false} />
    </main>
  );
}
