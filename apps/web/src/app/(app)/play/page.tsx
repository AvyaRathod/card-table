'use client';
import { engine } from '@cardtable/engine';
import type { GameDef, Seat } from '@cardtable/schema';
import { type GameId, findGame, linkOptions, resolveGame } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { track } from '../../../analytics';
import { BOT_GAMES, type BotLevel, makeBot } from '../../../bots';
import { offGames } from '../../../cafe/look';
import { sendTable } from '../../../cafe/seat';
import { TableBar } from '../../../cafe/TableBar';
import { PlaySetup } from '../../../lobby/PlaySetup';
import { getPrefs } from '../../../profile';
import { InProcessTransport } from '../../../net/inProcess';
import { clearSaved, loadSaved, writeSaved } from '../../../net/saved';
import { getContent } from '../../../lobby/content';
import { TableFaces } from '../../../avatar/Avatar';
import { useFollow } from '../../../table/party';
import { LiveTable } from '../../../table/LiveTable';
import { claimPattern, ordinal } from '../../../table/model';
import { GAME_UI, type LocalControls, uiOfDef } from '../../../games/registry';
import { useRoom } from '../../../table/useRoom';
import { skinOf } from '../../../home/catalog';
import { TEST_MODE, playModeFor } from '../../../testMode';
import { pickCpuIntent } from '../../../testBots/cpu';

/**
 * Single-player / pass-and-play on one device (R9). `/play?t=judgement` opens the setup (players, names, options);
 * links may carry options (`&o=…`); old links with a player count (`/play?t=bluff&p=4`, plus Judgement / Kaali Teeri /
 * Last Card params) start straight away. Unknown games are an error, never another game. Games registered with `saves`
 * are saved on this device after every move; their setup offers Continue.
 * Static page; params are read in the browser.
 */
export default function Play() {
  const [transport, setTransport] = useState<InProcessTransport | null>(null);
  const [setupFor, setSetupFor] = useState<GameId | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The game being set up or played. */
  const [game, setGame] = useState<GameId | null>(null);
  /** A saved game of it is on this device. */
  const [hasSave, setHasSave] = useState(false);
  const room = useRoom(transport, engine);
  /** `&vs=bot`: the other player is the computer. */
  const [vsBot, setVsBot] = useState(false);
  const [level, setLevel] = useState<BotLevel>();

  const open = (id: GameId, t: InProcessTransport, level?: BotLevel) => {
    if (GAME_UI[id].saves) t.onChange = () => writeSaved(id, t);
    const bot = level && makeBot(level);
    if (bot) t.enableBots(bot.pick, bot.delay);
    else if (TEST_MODE) t.enableBots(pickCpuIntent); // test mode only: every other seat is a CPU player
    setGame(id);
    setSetupFor(null);
    setTransport(t);
  };
  const start = (id: GameId, def: GameDef, names: string[], level?: BotLevel) => {
    const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
    clearSaved(id);
    open(id, new InProcessTransport(engine, def, seats, GAME_UI[id].dealRng?.(def, seats)), level);
  };
  const setup = (id: GameId) => {
    setGame(id);
    setHasSave(!!GAME_UI[id].saves && !!loadSaved(id));
    setTransport(null);
    setSetupFor(id);
  };
  const resume = (id: GameId) => {
    const saved = loadSaved(id);
    if (saved) open(id, InProcessTransport.restore(engine, saved));
    else setHasSave(false);
  };
  useEffect(() => () => transport?.close(), [transport]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const asked = q.get('t') ?? getPrefs().lastGame;
    if (!asked) return setProblem('No game picked.');
    const found = findGame(asked);
    if (!found) return setProblem(`Unknown game “${asked}”.`);
    if (offGames().includes(found.game.id)) return setProblem(`${found.game.name} is switched off for now.`);
    setVsBot(q.get('vs') === 'bot' && BOT_GAMES.has(found.game.id));
    if (!q.has('p')) return setup(found.game.id);
    // Old links with a player count start straight away, with the link's options (`o=`, or the game's old parameters).
    const link = linkOptions(found.game, q);
    const r = link.ok ? resolveGame(asked, link.input, playModeFor(asked), getContent()) : link;
    if (!r.ok) return setProblem(r.error);
    const n = Math.min(r.def.players.max, Math.max(r.def.players.min, Number(q.get('p')) || r.def.players.min));
    start(found.game.id, r.def, Array.from({ length: n }, (_, i) => `Player ${i + 1}`));
  }, []);

  // Subscribed by useRoom's effect (declared first), so the welcome is not missed.
  useEffect(() => transport?.send({ type: 'hello', roomCode: 'local', lastSeq: 0 }), [transport]);

  const { snapshot, seat } = room;
  const over = snapshot?.phase === 'ended';
  // At a cafe's table: this game has no room to count its time, so the phone says when it is on.
  const playing = !!snapshot && !over && !setupFor && game;
  useEffect(() => {
    if (!playing) return;
    sendTable({ type: 'solo', game: playing });
    return () => sendTable({ type: 'solo', game: null });
  }, [playing]);
  // Some party games pass the phone themselves (their registered `handoff`).
  const follow = (snapshot && uiOfDef(snapshot.def)?.handoff?.(snapshot)) ?? null;
  useEffect(() => {
    if (follow && follow !== seat) transport?.actAs(follow);
  }, [follow]);
  // A long table scrolls: the phone's holder stays in view.
  const holder = useFollow<HTMLElement>('[aria-pressed="true"]');
  if (problem)
    return (
      <main className="home">
        <p role="alert">
          {problem} <a className="btn small" href="/">Pick a game</a>
        </p>
      </main>
    );
  if (setupFor)
    return (
      <main className="home" data-skin={skinOf(setupFor)}>
        <TableBar back />
        <PlaySetup
          game={setupFor}
          computer={vsBot}
          onStart={(def, names, level) => {
            if (hasSave && !confirm('Start a new game? Your saved game will be lost.')) return;
            track('local_game_started', { game_id: setupFor, player_count: names.length, replaced_saved_game: hasSave, ...(level && { bot: level }) });
            setLevel(level);
            start(setupFor, def, names, level);
          }}
          {...(hasSave && { onResume: () => resume(setupFor) })}
        />
      </main>
    );
  if (!snapshot || !seat || !transport || !game) return <main className="loading">Loading…</main>;
  const local: LocalControls = {
    undoCount: transport.undoCount,
    undo: (n) => transport.undo(n),
    // Against the computer, "Play again" is a new deal.
    restart: level ? () => start(game, snapshot.def, snapshot.seats.map((s) => s.name), level) : () => transport.restart(),
    bot: !!level,
    newGame: (options) => {
      const r = resolveGame(game, options, playModeFor(game), getContent());
      if (r.ok) start(game, r.def, snapshot.seats.map((s) => s.name), level);
    },
    home: () => setup(game),
  };
  return (
    <TableFaces people={snapshot.seats}>
    {over && <TableBar back offers={false} className="over" />}
    <main className="play" data-skin={skinOf(game)}>
      {snapshot.seats.length > 1 && !level && !uiOfDef(snapshot.def)?.ownPass && (
        <nav className="seats" aria-label="Pass and play" ref={holder}>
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
      <LiveTable room={room} local={local} />
    </main>
    </TableFaces>
  );
}
