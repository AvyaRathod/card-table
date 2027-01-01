'use client';
import { Avatar, TableFaces } from '../avatar/Avatar';
import { engine } from '@cardtable/engine';
import type { GameDef, Transport } from '@cardtable/schema';
import QRCode from 'qrcode';
import { findGame, gameOfDef, knownDef, rulesFor, templates } from '@cardtable/templates';
import { useEffect, useRef, useState } from 'react';
import { reportError, track } from '../analytics';
import { useCafe, lookOfRoom } from '../cafe/look';
import { arrived, goToRoom, useTable } from '../cafe/seat';
import { Code, PoweredBy, TableBar, useAsk } from '../cafe/TableBar';
import { TableRooms } from '../cafe/TableRooms';
import { getPrefs, setPref } from '../profile';
import { type WsOptions, WsTransport } from '../net/ws';
import { NearbyPlayers } from '../nearby/NearbyPlayers';
import { HostAway, LiveTable, Successor } from '../table/LiveTable';
import { LeaveGame, LeaveNight } from '../table/party';
import { RulesSheet } from '../table/Rules';
import { useRoom } from '../table/useRoom';
import { type Skin, playersText, skinOf } from '../home/catalog';
import { joinLink, nextGame } from './api';
import { RoomPicker } from './RoomPicker';
import { Between } from './Between';
import { AutoAccept, JoinToasts, useAutoAccept } from './JoinRequests';
import { type Board, NightGames, NightOver, NightScores } from './Night';
import { type Pick, randomGame } from './random';
import { type SeatRecord, forgetSeat, getSeat, saveSeat } from './db';

const FATAL_TEXT: Record<string, string> = {
  'room-not-found': 'There is no room with that code.',
  'room-closed': 'This room has closed.',
  'bad-token': 'Your seat in this room is no longer valid.',
  denied: "The host didn't let you in.",
  'rate-limited': 'Too many join attempts. Wait a minute and try again.',
};

/** Dropping a message can freeze the game with no error on screen, so it goes to error tracking. */
const onUnreadable = (issues: string[]) => reportError(new Error('Unreadable message from the room'), { where: 'ws.message', issues });

/** One online room: connects with the stored seat (or join request), then shows the lobby or the live table. */
export function Room({ code, connect = (o) => new WsTransport({ onUnreadable, ...o }) }: { code: string; connect?: (o: WsOptions) => Transport }) {
  const [rec, setRec] = useState<SeatRecord | null | undefined>(undefined);
  const [transport, setTransport] = useState<Transport | null>(null);
  const room = useRoom(transport, engine);

  useEffect(() => {
    let t: Transport | undefined;
    let live = true;
    void getSeat(code).then((r) => {
      if (!live) return;
      setRec(r ?? null);
      if (!r) return;
      t = connect({ code, seatToken: r.token, name: r.name, onToken: (token) => void saveSeat({ ...r, token }) });
      setTransport(t);
    }).catch(() => live && setRec(null)); // storage is blocked: offer to join, which says so
    return () => {
      live = false;
      t?.close();
    };
  }, [code]);

  useAutoAccept(room);
  const night = room.lobby?.night;
  const nightOver = !!night?.ended;
  const { seat: tableSeat, table, going } = useTable();
  useEffect(arrived, [code]);
  const { busy, error, ask } = useAsk();
  const ourTable = tableSeat && (table ? table.roomCode : tableSeat.room) === code ? tableSeat : null;
  const board: Board | null = ourTable && table ? { night: table.night, me: table.me } : null;
  // Whose look: our own cafe's table, else ask. Only game nights ask: a table's room always is one, so other rooms send nothing.
  const maybeCafe = !!night;
  useEffect(() => {
    if (ourTable) void lookOfRoom(code, ourTable.cafe);
    else if (maybeCafe && !tableSeat) void lookOfRoom(code);
  }, [code, maybeCafe, !tableSeat, ourTable?.cafe]);
  // The home page leads back here, until the room is over for this phone.
  useEffect(() => {
    if (room.fatal || nightOver) {
      if (getPrefs().lastRoom?.code === code) setPref('lastRoom', undefined);
    } else if (room.seat) setPref('lastRoom', { code, at: Date.now() });
  }, [room.seat, room.fatal, nightOver, code]);
  // A phone that asked to join and was let in (not one coming back to its seat).
  const joined = useRef(false);
  useEffect(() => {
    if (!rec || rec.token || !room.seat || !room.lobby || joined.current) return;
    joined.current = true;
    track('room_joined', { game_id: room.lobby.game?.id ?? null, night: !!room.lobby.night });
  }, [rec, room.seat, room.lobby]);

  // A refused seat or join can't be retried with the same record.
  useEffect(() => {
    if (room.fatal) track('room_refused', { reason: room.fatal });
    if (room.fatal === 'bad-token' || room.fatal === 'denied') void forgetSeat(code);
  }, [room.fatal, code]);

  const [picking, setPicking] = useState(false);
  /** After a game: this phone's choice between its leaderboard and the lobby; `game` = which one, so the next one starts afresh. */
  const [after, setAfter] = useState<{ game: string; view: 'lobby' | 'results'; ready: boolean } | null>(null);
  const finished = room.snapshot?.phase === 'ended';
  // Whoever saw the game end gets its leaderboard first; whoever comes back to the room later lands in the lobby.
  const sawGame = useRef(false);
  if (room.snapshot && !finished) sawGame.current = true;
  useEffect(() => {
    if (!finished) setAfter(null);
  }, [finished]);
  // Let in while a game is on: no table comes for this phone, so it waits in the lobby. Someone who saw the room before the
  // start is only between the start and the table; if the table doesn't come (a cafe's mid-game seat), it's the lobby too.
  const sawIdle = useRef(false);
  const [noTable, setNoTable] = useState(false);
  const playingNow = !!room.lobby?.playing;
  useEffect(() => {
    if (!room.lobby || playingNow) return;
    sawIdle.current = !room.lobby.over;
    setNoTable(false);
  }, [room.lobby, playingNow]);
  /** The host's pick from the in-room picker: the room goes back to the lobby with that game; the sheet closes once it has. */
  const pickGame = async (pick: Pick) => {
    await nextGame(code, (await getSeat(code))?.token ?? '', pick);
    track('next_game_picked', { how: 'chosen', game_id: pick.game });
    setPicking(false);
  };
  const next = async (how: 'again' | 'random') => {
    const now = room.lobby?.game?.id ?? room.snapshot?.def.id;
    const current = now ? findGame(now)?.game.id : undefined;
    const playing = (room.lobby?.seats ?? room.snapshot?.seats ?? []).filter((s) => s.plays).length;
    const pick = how === 'random' ? randomGame(playing, night?.games.map((g) => g.name), current) : undefined;
    if (pick === null) throw new Error(`No game fits ${playing} players.`);
    await nextGame(code, (await getSeat(code))?.token ?? '', pick);
    track('next_game_picked', { how, game_id: pick?.game ?? current ?? null });
  };

  // Leaving for good: the room frees the seat and says so by closing this connection; without an answer the phone goes anyway.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const go = () => {
      setPref('lastRoom', undefined);
      void forgetSeat(code).finally(() => location.assign('/'));
    };
    if (room.fatal) return go();
    const t = setTimeout(go, 2000);
    return () => clearTimeout(t);
  }, [leaving, room.fatal, code]);

  if (leaving) return <main className="loading">Leaving…</main>;
  if (going && room.fatal) return <main className="loading">One moment…</main>; // it gave this seat up to go to another room
  if (rec === undefined) return <main className="loading">Loading…</main>;
  if (rec === null || room.fatal)
    return (
      <main className="home">
        <a href="/" className="back-link">
          ← All games
        </a>
        {tableSeat && (
          <button type="button" className="primary" disabled={busy} onClick={ask(goToRoom)}>
            Go to your table’s game
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        <p>{room.fatal === 'denied' && room.seat ? 'The host removed you.' : room.fatal ? FATAL_TEXT[room.fatal] : 'You have not joined this room on this device.'}</p>
        {room.fatal !== 'room-not-found' && room.fatal !== 'room-closed' && <a className="primary" href={`/join#${code}`}>Join room {code}</a>}
        {(room.fatal === 'room-not-found' || room.fatal === 'room-closed') && <a className="primary" href="/join">Enter another code</a>}
      </main>
    );
  if (!room.seat)
    return (
      <div className="bt">
        <main className="home bt-home bt-wait">
          <a href="/" className="back-link">
            ← All games
          </a>
          <section className="bt-wait-card" role="status">
            <span className="bt-pulse" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <h1>{rec.token ? 'Connecting…' : 'Waiting for the host to let you in…'}</h1>
            <p>{rec.token ? 'Getting you back to your seat.' : 'The host sees your name on their phone. If a game is on, you can come in once it ends. This page moves on by itself.'}</p>
            <p className="bt-wait-code">
              Room <b>{code}</b>
              {rec.name && (
                <>
                  {' '}
                  · joining as <b>{rec.name}</b>
                </>
              )}
            </p>
          </section>
          {room.error && <p role="alert">{room.error}</p>}
        </main>
      </div>
    );
  // Everyone keeps one picture from the lobby through the games to the last leaderboard, also who has left since.
  const here = [...(room.lobby?.seats ?? []), ...(room.snapshot?.seats ?? [])];
  const people = [...here, ...(night?.scores ?? []).map((s) => ({ id: s.seat, name: s.name }))];
  if (night?.ended)
    return (
      <TableFaces people={people}>
        <TableBar back className="over" />
        <NightOver night={night} me={room.seat} />
      </TableFaces>
    );
  const gm = room.role === 'gm';
  const seatsNow = room.lobby?.seats ?? room.snapshot?.seats ?? [];
  const picker = picking && gm && (
    <RoomPicker
      code={code}
      playing={seatsNow.filter((s) => s.plays).length}
      onPick={pickGame}
      onClose={() => setPicking(false)}
    />
  );
  const toasts = gm && <JoinToasts room={room} gameId={room.lobby?.game?.id ?? null} />;
  const snap = room.snapshot;
  const show = (view: 'lobby' | 'results', ready = false) => {
    if (snap) setAfter({ game: snap.deckHash ?? '', view, ready });
    window.scrollTo(0, 0);
  };
  const toLobby = (ready: boolean) => show('lobby', ready);
  const endNight = () => {
    if (!confirm('End the game night? Everyone sees the final leaderboard, and the room closes.')) return;
    room.sendRoom({ type: 'endNight' });
    track('game_night_ended', { games: night?.games.length ?? 0, players: seatsNow.length });
  };
  const chosen = snap && after?.game === (snap.deckHash ?? '') ? after : null;
  // At a cafe's table, leaving is done with the table itself.
  const quit = () => {
    room.sendRoom({ type: 'leave' });
    track('game_night_left', { games: night?.games.length ?? 0, playing: !!snap && snap.phase !== 'ended' });
    setLeaving(true);
  };
  const leave =
    night && !gm && !ourTable ? () => confirm('Leave the game night? Your wins stay on the board, and you can join again with the code.') && quit() : undefined;
  if (snap?.phase === 'ended' && (chosen ? chosen.view === 'lobby' : !sawGame.current))
    return (
      <TableFaces people={people}>
        {toasts}
        <Between
          room={room}
          ready={chosen?.ready}
          game={gameOfDef(snap.def.id)?.name ?? snap.def.name}
          winners={snap.rules?.winners}
          onResults={() => show('results')}
          onPick={() => setPicking(true)}
          again={() => next('again')}
          random={() => next('random')}
          endNight={gm && night && !ourTable ? endNight : undefined}
          leave={leave}
          atTable={!!ourTable}
          board={board}
        />
        {picker}
      </TableFaces>
    );
  if (room.snapshot)
    return (
      <TableFaces people={people}>
        {toasts}
        {room.snapshot.phase === 'ended' && <TableBar offers={false} className="over" />}
        <LeaveNight value={leave}>
        <LeaveGame value={ourTable ? ask(() => goToRoom(false, 'none')) : night ? quit : undefined}>
          {error && ourTable && <p className="toast" role="alert">{error}</p>}
          <main className="play" data-skin={skinOf(gameOfDef(room.snapshot.def.id)?.id)}>
            <LiveTable room={room} online again={() => next('again')} random={() => next('random')} pick={() => {
                // The list opens over the lobby, so closing it leaves the host where everyone waits.
                toLobby(false);
                setPicking(true);
              }} toLobby={toLobby} />
          </main>
        </LeaveGame>
        </LeaveNight>
        {picker}
      </TableFaces>
    );
  // In the room, but not in the game that is on or has just ended.
  if (room.lobby?.over || (playingNow && (noTable || !sawIdle.current)))
    return (
      <TableFaces people={people}>
        {toasts}
        <Between
          room={room}
          now={playingNow ? (room.lobby?.game?.name ?? 'A game') : undefined}
          onPick={() => setPicking(true)}
          again={() => next('again')}
          random={() => next('random')}
          endNight={gm && night && !ourTable && !playingNow ? endNight : undefined}
          leave={leave}
          atTable={!!ourTable}
          board={board}
        />
        {picker}
      </TableFaces>
    );
  // The host started it: everyone sees that, until the table arrives (the snapshot takes a moment after the start).
  if (playingNow) return <Starting onStuck={() => setNoTable(true)} skin={skinOf(findGame(room.lobby?.game?.id ?? '')?.game.id)} name={room.lobby?.game?.name} players={seatsNow.filter((s) => s.plays).map((s) => s.name)} />;
  return (
    <TableFaces people={people}>
      {toasts}
      <Lobby code={code} room={room} game={rec.game} tableCode={ourTable && (table?.code ?? ourTable.code)} random={() => next('random')} onPick={() => setPicking(true)} leave={leave} board={board} />
      {picker}
    </TableFaces>
  );
}

/** Between the host's Start and the table: the same card as the join wait, so the flow reads as one thing. */
function Starting({ name, players, skin, onStuck }: { skin: Skin; name?: string; players: string[]; /** No table came. */ onStuck: () => void }) {
  useEffect(() => {
    const t = setTimeout(onStuck, 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="bt">
      <main className="home bt-home bt-wait" data-skin={skin}>
        <section className="bt-wait-card" role="status" aria-live="polite">
          <span className="bt-pulse" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <h1>Starting {name ?? 'the game'}…</h1>
          <p>At the table: {players.length ? players.join(", ") : "everyone"}.</p>
        </section>
      </main>
    </div>
  );
}

function Lobby({ code, room, game, tableCode, random, onPick, leave, board }: { board: Board | null; /** For everyone but the host of a game night. */ leave?: () => void; code: string; room: ReturnType<typeof useRoom>; game?: string; /** This is the room of the cafe table this phone is at. */ tableCode: string | null; random: () => Promise<void>; onPick: () => void }) {
  const gm = room.role === 'gm';
  const seats = room.lobby?.seats ?? [];
  const playing = seats.filter((s) => s.plays).length;
  const night = room.lobby?.night;
  const [rolling, setRolling] = useState(false);
  // The start is on its way: the room answers with the game (or an error, which gives the button back).
  const [starting, setStarting] = useState(false);
  // A refused start may repeat the same error text, so the button also comes back after a few seconds on its own.
  useEffect(() => {
    setStarting(false);
  }, [room.error]);
  useEffect(() => {
    if (!starting) return;
    const t = setTimeout(() => setStarting(false), 3000);
    return () => clearTimeout(t);
  }, [starting]);
  const [rollError, setRollError] = useState<string | null>(null);
  const roll = () => {
    setRolling(true);
    setRollError(null);
    random()
      .catch((e: Error) => setRollError(e.message))
      .finally(() => setRolling(false));
  };
  // The room names its game; older rooms don't, so fall back to what this phone picked at create time.
  const named = room.lobby?.game;
  const id = named?.id ?? game;
  const known = id ? (knownDef(id) ?? undefined) : undefined;
  const gameName = named?.name ?? known?.name;
  const unpicked = !!night && !named;
  const host = seats.find((s) => s.role === 'gm');
  const endNight = () => {
    if (!confirm('End the game night? Everyone sees the final leaderboard, and the room closes.')) return;
    room.sendRoom({ type: 'endNight' });
    track('game_night_ended', { games: night?.games.length ?? 0, players: seats.length });
  };
  const problem = rollError ?? room.error;
  // For the host it sits on the Start bar, always in view: "needs 3-8 players" at the page's end went unseen.
  const error = problem && (
    <p className="toast" role="alert">
      {problem[0]!.toUpperCase() + problem.slice(1)}
    </p>
  );
  const min = known?.players.min ?? 1;
  const max = known?.players.max ?? Infinity;
  const short = Math.max(0, min - playing);
  const wrongCount = !!known && (short > 0 || playing > max);
  const gameNo = (night?.games.length ?? 0) + 1;
  return (
    <main className={`home lobby${night ? ' gn' : ''}`} data-skin={unpicked ? undefined : skinOf(id ? findGame(id)?.game.id : null)}>
      <header className="lb-top">
        <a href="/" className="back-link">
          ← All games
        </a>
        {gm && night && !tableCode && (
          <button type="button" className="btn small night-end" aria-label="End game night" onClick={endNight}>
            End night
          </button>
        )}
        {leave && (
          <button type="button" className="btn small night-end" aria-label="Leave game night" onClick={leave}>
            Leave night
          </button>
        )}
      </header>
      <TableBar back={!tableCode} />
      {room.status !== 'open' && (
        <div className="banner" role="status">
          Reconnecting…
        </div>
      )}
      {!gm && host && !host.connected && <HostAway room={room} name={host.name} />}
      {night && !unpicked && <p className="lobby-kicker">{tableCode ? `Game ${gameNo}` : `Game night · game ${gameNo}`}</p>}
      <h1 className="lobby-game" aria-live="polite">
        {unpicked ? (tableCode ? 'Let’s play' : 'Game night') : gameName}
      </h1>
      {unpicked && <p className="lobby-hint">{gm ? (night.games.length ? 'Everyone stays. Pick what’s next.' : tableCode ? 'Once your friends are in, pick the first game. You all stay together for the next ones.' : 'Invite everyone, then pick the first game. The same room works all night.') : `${host?.name ?? 'The host'} is picking ${night.games.length ? 'the next' : 'the first'} game.`}</p>}
      {gm && !unpicked && (
        <p className="lobby-change">
          <button type="button" className="btn small" onClick={onPick}>
            Change game
          </button>
          <button type="button" className="btn small" disabled={rolling} onClick={roll}>
            🎲 Random game
          </button>
        </p>
      )}
      {/* Inviting is the job until there are enough players; then the code folds away and Start takes over. */}
      {tableCode && <Code code={tableCode} />}
      <Invite key={short > 0 || playing < 2 ? 'filling' : 'ready'} code={code} gm={gm} remote={!!tableCode} open={gm && !tableCode && !night?.games.length && (short > 0 || playing < 2)} />
      {night && <NightScores night={board?.night ?? night} me={board ? board.me : room.seat} />}
      {night && <NightGames night={board?.night ?? night} />}
      <section className="lb-table" aria-label="At the table">
        <h2>
          {tableCode ? 'In this room' : 'At the table'} · {seats.length}
          {known && !unpicked && (
            <span className={`lb-count${wrongCount ? '' : ' ok'}`}>{short > 0 ? `${playing} of ${min}` : playing > max ? `${max} at most` : 'ready ✓'}</span>
          )}
        </h2>
        <ul>
          {seats.map((s) => (
            <li key={s.id} className={`lb-person${s.connected ? '' : ' off'}`}>
              <Avatar name={s.name} seat={s.id} small host={s.role === 'gm'} />
              <span className="lb-name">
                <strong>
                  {s.name}
                  {s.id === room.seat && ' (you)'}
                </strong>
                {(!s.plays || !s.connected) && <small>{[!s.plays && 'dealing', !s.connected && 'offline'].filter(Boolean).join(' · ')}</small>}
              </span>
              {s.role === 'gm' && <span className="badge">Host</span>}
              {gm && s.id !== room.seat && (
                <button type="button" className="btn small remove" aria-label={`Remove ${s.name}`} onClick={() => room.send({ type: 'remove', seat: s.id })}>
                  ✕
                </button>
              )}
            </li>
          ))}
          {!unpicked && short > 0 && (
            <li className="lb-person lb-empty">
              Waiting for {short} more…
            </li>
          )}
        </ul>
      </section>
      {tableCode && <TableRooms inRoom />}
      {gm && (
        <div className="form lb-settings">
          <AutoAccept />
        </div>
      )}
      {gm && (
        <section id="nearby-slot">
          <NearbyPlayers code={code} gameName={gameName ?? (night ? 'a game night' : 'cards')} from={seats.find((s) => s.id === room.seat)?.name} />
        </section>
      )}
      {!unpicked && <HowTo known={known} />}
      {gm && seats.length > 1 && <Successor room={room} />}
      <PoweredBy />
      {gm ? (
        <div className="start-bar">
          {error}
          {unpicked ? (
            <div className="start-two">
              <button type="button" className="btn" disabled={rolling} onClick={roll}>
                🎲 Random game
              </button>
              <button type="button" className="btn primary-btn" onClick={onPick}>
                {night.games.length ? `Pick game ${gameNo}` : 'Pick a game'}
              </button>
            </div>
          ) : (
            <>
              {known && !error && (playing < known.players.min || playing > known.players.max) && (
                <p className="start-need">
                  {known.name} is for {playersText(known)}. You have {playing}.
                </p>
              )}
              <button
                type="button"
                className="primary"
                disabled={starting || wrongCount}
                onClick={() => {
                  setStarting(true);
                  room.sendRoom({ type: 'start' });
                }}
              >
                {starting ? 'Starting…' : short > 0 && known ? `Need ${short} more ${short === 1 ? 'player' : 'players'}` : `Start ${gameName ?? 'game'}`}
              </button>
            </>
          )}
        </div>
      ) : (
        <p className="lobby-wait">
          <span className="bt-pulse" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {unpicked ? 'Waiting for the host to pick a game…' : 'Waiting for the host to start…'}
        </p>
      )}
      {!gm && error}
    </main>
  );
}

/** Lobby: read how to play while waiting. A known template's rules show directly; a custom game gets the full list. */
function HowTo({ known }: { known?: GameDef }) {
  const [open, setOpen] = useState<string | null>(null);
  const def = open && open === known?.id ? known : templates.find((t) => t.id === open);
  return (
    <section className="howto" aria-label="How to play">
      <h2>How to play</h2>
      {known ? (
        <>
          <p>
            <strong>{known.name}:</strong> {rulesFor(known)?.summary}
          </p>
          <button type="button" className="btn" onClick={() => setOpen(known.id)}>
            Read the rules
          </button>
        </>
      ) : (
        <>
          <div className="howto-list">
            {templates.map((t) => (
              <button key={t.id} type="button" className="btn" onClick={() => setOpen(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
        </>
      )}
      {def && <RulesSheet def={def} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** The room's ticket: the code to read out, one button to send it, and the QR to scan. `open` shows the QR straight away. */
function Invite({ code, gm, open, remote }: { code: string; gm: boolean; open: boolean; /** The group is at a cafe's table: this is for friends elsewhere. */ remote: boolean }) {
  const cafe = useCafe();
  const link = joinLink(code);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(open);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      track('invite_link_shared', { method: 'copy' });
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (insecure origin, denied): Share, the code and the QR still work.
    }
  };
  useEffect(() => {
    if (gm) QRCode.toString(link, { type: 'svg', margin: 1 }).then(setQr, () => setQr(null));
  }, [link, gm]);
  const ticket = (
    <section className={`lb-ticket${showQr ? ' open' : ''}`} aria-label="Invite">
      <div className="lb-ticket-code">
        <small>Room code</small>
        <p className="room-code" aria-label="Room code">
          {code}
        </p>
      </div>
      {gm && showQr && qr && <img className="qr" alt={`QR code for ${link}`} src={`data:image/svg+xml;utf8,${encodeURIComponent(qr)}`} />}
      {gm && (
        <p className="lb-ticket-buttons">
          {canShare && (
            <button type="button" className="btn lb-invite" onClick={() => void navigator.share({ title: cafe?.name ?? 'Banter', url: link }).then(() => track('invite_link_shared', { method: 'share' }), () => {})}>
              Invite friends
            </button>
          )}
          <button type="button" className={`btn${canShare ? '' : ' lb-invite'}`} onClick={() => void copy()} aria-live="polite">
            {copied ? 'Copied ✓' : 'Copy link'}
          </button>
          <button type="button" className="btn" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
            {showQr ? 'Hide QR' : 'Show QR'}
          </button>
        </p>
      )}
    </section>
  );
  // At a cafe's table the table code is the one to share; two big codes side by side confused people.
  return remote ? (
    <details className="table-invite">
      <summary>Invite a friend who isn’t here</summary>
      {ticket}
    </details>
  ) : (
    ticket
  );
}
