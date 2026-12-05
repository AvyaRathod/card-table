'use client';
import { engine } from '@cardtable/engine';
import type { GameDef, Seat } from '@cardtable/schema';
import { type JudgementOptions, LAST_CARD, type LastCardVariant, judgementDef, kaaliTeeriDef, lastCardDef, solitaire, templates } from '@cardtable/templates';
import { gameId } from '../../lobby/GameOptions';
import { useEffect, useState } from 'react';
import { PlaySetup } from '../../lobby/PlaySetup';
import { getPrefs } from '../../profile';
import { InProcessTransport } from '../../net/inProcess';
import { LiveTable } from '../../table/LiveTable';
import { claimPattern, ordinal } from '../../table/model';
import { useRoom } from '../../table/useRoom';

/**
 * Single-player / pass-and-play on one device (R9). `/play?t=judgement` opens the setup (players, names, options);
 * old links with a player count (`/play?t=rummy-13&p=2`, plus Judgement / Kaali Teeri params) start straight away.
 * Static page; params are read in the browser.
 */
export default function Play() {
  const [transport, setTransport] = useState<InProcessTransport | null>(null);
  const [setupFor, setSetupFor] = useState<string | null>(null);
  const room = useRoom(transport, engine);

  const start = (def: GameDef, names: string[]) => {
    const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
    setSetupFor(null);
    setTransport(new InProcessTransport(engine, def, seats));
  };
  useEffect(() => () => transport?.close(), [transport]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const id = gameId(q.get('t') ?? getPrefs().lastGame ?? solitaire.id);
    if (!q.has('p')) return setSetupFor(id);
    // Judgement setup from the URL: &rounds=taash|down|downUp&max=7&scoring=taash|tenPlusBid.
    const def =
      id === 'judgement'
        ? judgementDef({ rounds: (q.get('rounds') as JudgementOptions['rounds']) || undefined, maxCards: Number(q.get('max')) || undefined, scoring: (q.get('scoring') as JudgementOptions['scoring']) || undefined })
        : id === LAST_CARD
          ? lastCardDef((q.get('v') as LastCardVariant) || undefined) // &v=liar etc.
          : id === 'kaali-teeri'
          ? kaaliTeeriDef({ decks: q.get('d') === '2' ? 2 : 1, rounds: Number(q.get('r')) || undefined }) // &d=2 two decks, &r=3 rounds
          : (templates.find((t) => t.id === id) ?? solitaire);
    const n = Math.min(def.players.max, Math.max(def.players.min, Number(q.get('p')) || def.players.min));
    start(def, Array.from({ length: n }, (_, i) => `Player ${i + 1}`));
  }, []);

  // Subscribed by useRoom's effect (declared first), so the welcome is not missed.
  useEffect(() => transport?.send({ type: 'hello', roomCode: 'local', lastSeq: 0 }), [transport]);

  const { snapshot, seat } = room;
  // Truth or Dare on one phone: the screen follows whoever acts next (answerer, then asker).
  // Never Have I Ever: the asker, then each player still to answer.
  const pattern = snapshot && typeof snapshot.def.turn === 'object' ? snapshot.def.turn.pattern : null;
  const nhie = snapshot?.rules?.nhie;
  const follow =
    pattern === 'spin' ? snapshot!.turn
    : pattern === 'nhie' && nhie ? (nhie.step === 'pick' ? nhie.asker : (snapshot!.seats.find((s) => s.plays && !nhie.answered.includes(s.id))?.id ?? null))
    : null;
  useEffect(() => {
    if (follow && follow !== seat) transport?.actAs(follow);
  }, [follow]);
  if (setupFor)
    return (
      <main className="home">
        <PlaySetup game={setupFor} onStart={start} />
      </main>
    );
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
