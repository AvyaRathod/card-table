'use client';
import type { Seat } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { InProcessTransport } from '../../net/inProcess';
import { engine } from '../../net/inProcessEngine';
import { type TemplateKey, templates } from '../../table/fixtures';
import { Table } from '../../table/Table';
import { useRoom } from '../../table/useRoom';

/** Single-player / pass-and-play on one device (R9): `/play?t=rummy&p=2`. Static page; params are read in the browser. */
export default function Play() {
  const [transport, setTransport] = useState<InProcessTransport | null>(null);
  const { seat, snapshot, log, error, send } = useRoom(transport, engine);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const def = templates[(q.get('t') ?? 'solitaire') as TemplateKey] ?? templates.solitaire;
    const n = Math.min(def.players.max, Math.max(def.players.min, Number(q.get('p')) || def.players.min));
    const seats: Seat[] = Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `Player ${i + 1}`, role: i ? 'player' : 'gm', plays: true }));
    const t = new InProcessTransport(engine, def, seats);
    setTransport(t);
    return () => t.close();
  }, []);

  // Subscribed by useRoom's effect (declared first), so the welcome is not missed.
  useEffect(() => transport?.send({ type: 'hello', roomCode: 'local', lastSeq: 0 }), [transport]);

  if (!snapshot || !seat || !transport) return <main className="loading">Loading…</main>;
  return (
    <main className="play">
      {snapshot.seats.length > 1 && (
        <nav className="seats" aria-label="Pass and play">
          {snapshot.seats.map((s) => (
            <button key={s.id} type="button" className="chip" aria-pressed={s.id === seat} onClick={() => transport.actAs(s.id)}>
              {s.name}
            </button>
          ))}
        </nav>
      )}
      {error && <div className="toast" role="alert">{error}</div>}
      <Table def={snapshot.def} snapshot={snapshot} viewer={seat} send={send} log={log} />
    </main>
  );
}
