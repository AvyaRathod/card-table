'use client';
import { engine } from '@cardtable/engine';
import type { Seat } from '@cardtable/schema';
import { type JudgementOptions, judgementDef, kaaliTeeriDef, solitaire, templates } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { InProcessTransport } from '../../net/inProcess';
import { LiveTable } from '../../table/LiveTable';
import { claimPattern, ordinal } from '../../table/model';
import { useRoom } from '../../table/useRoom';

/** Single-player / pass-and-play on one device (R9): `/play?t=rummy-13&p=2`. Static page; params are read in the browser. */
export default function Play() {
  const [transport, setTransport] = useState<InProcessTransport | null>(null);
  const room = useRoom(transport, engine);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    // Judgement setup from the URL: &rounds=taash|down|downUp&max=7&scoring=taash|tenPlusBid.
    const def =
      q.get('t') === 'judgement'
        ? judgementDef({ rounds: (q.get('rounds') as JudgementOptions['rounds']) || undefined, maxCards: Number(q.get('max')) || undefined, scoring: (q.get('scoring') as JudgementOptions['scoring']) || undefined })
        : q.get('t') === 'kaali-teeri'
          ? kaaliTeeriDef({ decks: q.get('d') === '2' ? 2 : 1, rounds: Number(q.get('r')) || undefined }) // &d=2 two decks, &r=3 rounds
          : (templates.find((t) => t.id === q.get('t')) ?? solitaire);
    const n = Math.min(def.players.max, Math.max(def.players.min, Number(q.get('p')) || def.players.min));
    const seats: Seat[] = Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `Player ${i + 1}`, role: i ? 'player' : 'gm', plays: true }));
    const t = new InProcessTransport(engine, def, seats);
    setTransport(t);
    return () => t.close();
  }, []);

  // Subscribed by useRoom's effect (declared first), so the welcome is not missed.
  useEffect(() => transport?.send({ type: 'hello', roomCode: 'local', lastSeq: 0 }), [transport]);

  const { snapshot, seat } = room;
  if (!snapshot || !seat || !transport) return <main className="loading">Loading…</main>;
  return (
    <main className="play">
      {snapshot.seats.length > 1 && (
        <nav className="seats" aria-label="Pass and play">
          <span className="seats-label">Phone is with:</span>
          {snapshot.seats.map((s) => {
            // Bluff: finished players have nothing left to do; their chip shows the place and is skipped.
            const place = claimPattern(snapshot.def) ? (snapshot.rules?.winners.indexOf(s.id) ?? -1) : -1;
            return (
              <button key={s.id} type="button" className="chip" aria-pressed={s.id === seat} disabled={place >= 0 && s.id !== seat} onClick={() => transport.actAs(s.id)}>
                {s.name}
                {place >= 0 && ` · ${ordinal(place + 1)}`}
              </button>
            );
          })}
        </nav>
      )}
      <LiveTable room={room} />
    </main>
  );
}
