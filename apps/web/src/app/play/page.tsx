'use client';
import { engine } from '@cardtable/engine';
import type { GameDef, Seat } from '@cardtable/schema';
import { type GameId, findGame, linkOptions, resolveGame } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { PlaySetup } from '../../lobby/PlaySetup';
import { getPrefs } from '../../profile';
import { InProcessTransport } from '../../net/inProcess';
import { LiveTable } from '../../table/LiveTable';
import { claimPattern, ordinal } from '../../table/model';
import { uiOfDef } from '../../games/registry';
import { useRoom } from '../../table/useRoom';

/**
 * Single-player / pass-and-play on one device (R9). `/play?t=judgement` opens the setup (players, names, options);
 * links may carry options (`&o=…`); old links with a player count (`/play?t=rummy-13&p=2`, plus Judgement / Kaali Teeri /
 * Last Card params) start straight away. Unknown games are an error, never another game.
 * Static page; params are read in the browser.
 */
export default function Play() {
  const [transport, setTransport] = useState<InProcessTransport | null>(null);
  const [setupFor, setSetupFor] = useState<GameId | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const room = useRoom(transport, engine);

  const start = (def: GameDef, names: string[]) => {
    const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
    setSetupFor(null);
    setTransport(new InProcessTransport(engine, def, seats));
  };
  useEffect(() => () => transport?.close(), [transport]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const asked = q.get('t') ?? getPrefs().lastGame;
    if (!asked) return setProblem('No game picked.');
    const found = findGame(asked);
    if (!found) return setProblem(`Unknown game “${asked}”.`);
    if (!q.has('p')) return setSetupFor(found.game.id);
    // Old links with a player count start straight away, with the link's options (`o=`, or the game's old parameters).
    const link = linkOptions(found.game, q);
    const r = link.ok ? resolveGame(asked, link.input, 'local') : link;
    if (!r.ok) return setProblem(r.error);
    const n = Math.min(r.def.players.max, Math.max(r.def.players.min, Number(q.get('p')) || r.def.players.min));
    start(r.def, Array.from({ length: n }, (_, i) => `Player ${i + 1}`));
  }, []);

  // Subscribed by useRoom's effect (declared first), so the welcome is not missed.
  useEffect(() => transport?.send({ type: 'hello', roomCode: 'local', lastSeq: 0 }), [transport]);

  const { snapshot, seat } = room;
  // Some party games pass the phone themselves (their registered `handoff`).
  const follow = (snapshot && uiOfDef(snapshot.def)?.handoff?.(snapshot)) ?? null;
  useEffect(() => {
    if (follow && follow !== seat) transport?.actAs(follow);
  }, [follow]);
  if (problem)
    return (
      <main className="home">
        <p role="alert">
          {problem} <a href="/">Pick a game</a>
        </p>
      </main>
    );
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
