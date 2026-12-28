'use client';
import type { GameIntent, Night, SeatId, Snapshot } from '@cardtable/schema';
import { BEATEN } from '@cardtable/rules';
import { gameOfDef } from '@cardtable/templates';
import { type ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { FinalStandings, winLine } from './Rounds';
import { claimPattern, plainReason, toPick } from './model';
import { type LocalControls, uiOfDef } from '../games/registry';
import { Table } from './Table';
import type { useRoom } from './useRoom';
import { Confetti } from './Confetti';
import { noteStarted, recordFinished } from '../progress';
import { track } from '../analytics';
import { NightScores } from '../lobby/Night';

type Room = ReturnType<typeof useRoom>;

/** How long the finished table stays in view, under a bar naming the winner, before the game-over panel covers it. */
export const LOOK_MS = 8000;

/**
 * Host: collect every card back into the deck face down, then run the setup steps again (shuffle, deal, flip).
 * Counters (chips, points) carry over. GM perms pass every check, so each step is a plain intent.
 */
export function newRoundIntents(snap: Snapshot): GameIntent[] {
  const def = snap.def;
  const first = def.setup[0];
  const deck = first && 'shuffle' in first ? first.shuffle : def.zones.find((z) => z.owner === 'table')!.id;
  const out: GameIntent[] = [];
  for (const [key, { cards }] of Object.entries(snap.zones)) {
    if (key === deck || !cards.length) continue;
    const [zone, seat] = key.split('@');
    const from = seat ? { zone: zone!, seat } : { zone: zone! };
    out.push({ type: 'move', from, to: { zone: deck }, cards: toPick(cards, [...cards.keys()]), faceUp: false });
  }
  for (const s of def.setup) {
    if ('shuffle' in s) out.push({ type: 'shuffle', zone: { zone: s.shuffle } });
    else if ('deal' in s) out.push({ type: 'deal', from: { zone: s.deal.from }, to: s.deal.to, count: s.deal.count, ...(s.deal.faceUp !== undefined && { faceUp: s.deal.faceUp }) });
    else out.push({ type: 'move', from: { zone: s.move.from }, to: { zone: s.move.to }, cards: { top: s.move.count }, faceUp: s.move.faceUp ?? false });
  }
  return out;
}
const hasRules = (s: Snapshot) => s.def.turn !== undefined || !!s.def.rules?.length;

/**
 * Table plus live-game chrome (C5): reconnecting banner, plain-language refusals, paused/ended overlay, and the Host menu.
 * Online, `again` restarts the game with everyone still here, `random` moves on to a random one and `pickHref` is where
 * the host picks another.
 */
export function LiveTable({ room, online = false, local, again, random, pick, pickHref }: { room: Room; online?: boolean; local?: LocalControls; again?: () => Promise<void>; random?: () => Promise<void>; pick?: () => void; pickHref?: string }) {
  const { snapshot: snap, seat, send, sendRules, status, error, info, pending, log, lobby } = room;
  const [toast, setToast] = useState<string | null>(null);
  // Ten Rush: losing a race for a card, or for the game, is no mistake, and its screen shows it.
  const message = error === BEATEN || /^you can't (cover|lay) now$/.test(error ?? '') ? null : (error ?? info);
  useEffect(() => {
    setToast(message);
    if (!message) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [message]);
  // A join request mid-game has nowhere else to show: the lobby list is gone until the next game.
  const asking = lobby?.pending.at(-1)?.name;
  const playingNow = snap?.phase === 'playing' && snap.seats.find((s) => s.id === seat)?.role === 'gm';
  useEffect(() => {
    if (!playingNow || !asking) return;
    setToast(`${asking} is waiting to join. Let them in once this game ends.`);
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [asking, playingNow]);
  // XP: count the game once when it ends. On a shared phone (pass-and-play, CPU seats) the device's player is the first seat.
  const ended = snap?.phase === 'ended';
  useEffect(() => {
    // Once per game, from one phone: the host's.
    if (!ended && snap && noteStarted(snap) && online && snap.seats.find((s) => s.id === seat)?.role === 'gm')
      track('online_game_started', { game_id: gameOfDef(snap.def.id)?.id ?? 'custom', seat_count: snap.seats.length, night: !!lobby?.night, games_before: lobby?.night?.games.length ?? 0 });
    if (ended && snap && seat) recordFinished(snap, local ? 's1' : seat);
  }, [ended, snap?.deckHash]); // once when a game starts, once when it ends
  // A game won in front of the player leaves the table in view for a while. One already over on arrival, or ended by the
  // host, doesn't. Games of set rounds finish on the last round's scores, where the host ends the game or plays on.
  const [look, setLook] = useState(false);
  const rv = snap?.rules;
  const lastRound = !ended && rv?.phase === 'summary' && !!rv.rounds && rv.round >= rv.rounds;
  const done = lastRound || ended;
  const looking = look && (lastRound || (ended && !!rv?.winners.length));
  useEffect(() => {
    if (snap && !done) setLook(true);
  }, [!snap, done]);
  useEffect(() => {
    if (!looking) return;
    const t = setTimeout(() => setLook(false), LOOK_MS);
    return () => clearTimeout(t);
  }, [looking]);
  if (!snap || !seat) return null;
  const gm = snap.seats.find((s) => s.id === seat)?.role === 'gm';
  const gmSeat = snap.seats.find((s) => s.role === 'gm');
  const gmOffline = online && !gm && !!gmSeat && lobby?.seats.find((s) => s.id === gmSeat.id)?.connected === false;
  // The game's own screen and game-over panel, if it registered them (games/registry.tsx); else the card table.
  const { Screen, Result } = uiOfDef(snap.def) ?? {};
  const hostMenu = gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined;
  const afterGame = snap.phase === 'ended' && (
    <AfterGame local={local} {...(gm && { again, random, pick, pickHref, waiting: lobby?.pending, decide: (joinId, ok) => room.sendRoom({ type: ok ? 'approveJoin' : 'denyJoin', joinId }) })} {...(lobby?.night && { night: lobby.night, me: seat, endNight: gm ? () => room.sendRoom({ type: 'endNight' }) : undefined })} waitingFor={online && !gm ? { name: gmSeat?.name ?? 'the host', here: !gmOffline } : undefined} />
  );
  const connected = online && lobby ? Object.fromEntries(lobby.seats.map((s) => [s.id, s.connected])) : undefined;

  return (
    <>
      {online && status !== 'open' && (
        <div className="banner" role="status">
          Reconnecting…
        </div>
      )}
      {online && pending.length > 0 && (
        <div className="statusline">
          <span className="sending">Sending…</span>
        </div>
      )}
      {gmOffline && <HostAway room={room} name={gmSeat!.name} />}
      {toast && (
        <div className="toast float" role={toast === error ? 'alert' : 'status'}>
          {toast === error ? plainReason(toast, snap, seat) : toast}
        </div>
      )}
      {looking && (
        <div className="banner over-look" role="status">
          <span>{lastRound ? 'Last round over' : `🏆 ${winLine(snap, seat)}`}</span>
          <button type="button" className="btn small" onClick={() => setLook(false)}>
            See results
          </button>
        </div>
      )}
      {Screen ? (
        <Suspense fallback={<div className="loading">Loading…</div>}>
          <Screen snap={snap} viewer={seat} sendRules={sendRules} hostMenu={hostMenu} turnAt={room.turnAt} drawing={room.drawing} sendDraw={room.sendDraw} local={local} />
        </Suspense>
      ) : (
      <Table key={seat} def={snap.def} snapshot={snap} viewer={seat} send={send} sendRules={sendRules} log={log}
        online={connected}
        turnSound={online ? 'mine' : 'any'}
        turnAt={room.turnAt}
        hostMenu={hostMenu}
        afterGame={afterGame}
        looking={looking}
      />
      )}
      {/* A finished Bluff game shows its standings (with these buttons) inside the Table instead. */}
      {snap.phase !== 'playing' && !looking && !(snap.phase === 'ended' && claimPattern(snap.def) && snap.rules?.winners.length) && (
        // One boundary for the whole panel: the game's own scorecard loads lazily, so the panel appears in one piece
        // (box, scorecard and confetti together) instead of growing once the scorecard arrives.
        <Suspense fallback={null}>
          <div className="overlay" role="dialog" aria-label={snap.phase === 'paused' ? 'Paused' : 'Game over'}>
            {snap.phase === 'ended' && !!snap.rules?.winners?.length && <Confetti />}
            <div className={`overlay-box over-box${snap.phase === 'ended' ? ' ended' : ''}`}>
              <span className="over-icon" aria-hidden="true">
                {snap.phase === 'paused' ? '⏸' : '🏆'}
              </span>
              <h2>{snap.phase === 'paused' ? 'Paused' : 'Game over'}</h2>
              {snap.phase === 'ended' && !!snap.rules?.history?.length && <FinalStandings snap={snap} viewer={seat} />}
              {snap.phase === 'ended' && Result && <Result snap={snap} viewer={seat} />}
              {snap.phase === 'paused' &&
                (gm ? (
                  <button type="button" className="btn primary-btn" onClick={() => send({ type: 'resume' })}>
                    Resume
                  </button>
                ) : (
                  <p>Waiting for the host to resume.</p>
                ))}
              {afterGame}
            </div>
          </div>
        </Suspense>
      )}
    </>
  );
}

/** What to do once a game is over: play again, pick another game (online: the host decides, the others wait), or leave. */
type AfterGameProps = {
  local?: LocalControls;
  again?: () => Promise<void>;
  random?: () => Promise<void>;
  pick?: () => void;
  pickHref?: string;
  waitingFor?: { name: string; here: boolean };
  /** Host: people asking to join. Let in / Deny, once the game is over (Deny any time). */
  waiting?: { joinId: string; name: string }[];
  decide?: (joinId: string, ok: boolean) => void;
  /** Game night: the wins so far, and the host's way to finish it. */
  night?: Night;
  me?: SeatId;
  endNight?: () => void;
};
function AfterGame({ local, again, random, pick, pickHref, waitingFor, waiting, decide, night, me, endNight }: AfterGameProps): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (move: () => Promise<void>) => () => {
    setBusy(true);
    setError(null);
    // On success the room sends everyone to the lobby, which takes this panel away.
    move().catch((e: Error) => (setError(e.message), setBusy(false)));
  };
  const onAgain = local?.restart ?? (again && go(again));
  const end = endNight && night && (() => {
    if (!confirm('End the game night? Everyone sees the final leaderboard, and the room closes.')) return;
    endNight();
    track('game_night_ended', { games: night.games.length, players: night.scores.length });
  });
  return (
    <>
      {night && <NightScores night={night} me={me} />}
      {waitingFor?.here && (
        <p className="over-wait" role="status">
          Stay here: {waitingFor.name} can start another game.
        </p>
      )}
      {!!waiting?.length && (
        <section className="over-wait over-pending" aria-label="Waiting to join">
          <p role="status">
            {waiting.length === 1 ? `${waiting[0]!.name} is` : `${waiting.length} people are`} waiting to join.
          </p>
          <ul>
            {waiting.map((p) => (
              <li key={p.joinId}>
                <span className="lb-name">{p.name}</span>
                {decide && (
                  <>
                    <button type="button" className="btn lb-deny" onClick={() => decide(p.joinId, false)}>
                      Deny
                    </button>
                    <button type="button" className="btn primary-btn lb-let" onClick={() => decide(p.joinId, true)}>
                      Let in
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="over-buttons">
        {onAgain && (
          <button type="button" className="btn primary-btn" disabled={busy} onClick={onAgain}>
            {busy ? 'One moment…' : 'Play again'}
          </button>
        )}
        {pick && (
          <button type="button" className="btn" disabled={busy} onClick={pick}>
            Another game
          </button>
        )}
        {!pick && pickHref && (
          <a className="btn" href={pickHref}>
            Another game
          </a>
        )}
        {random && (
          <button type="button" className="btn" disabled={busy} onClick={go(random)}>
            🎲 Random game
          </button>
        )}
        {end ? (
          <button type="button" className="btn" disabled={busy} onClick={end}>
            End game night
          </button>
        ) : (
        <a className={`btn${onAgain || waitingFor?.here ? '' : ' primary-btn'}`} href="/">
          Back to home
        </a>
        )}
      </div>
    </>
  );
}

/** Everything only the host can do, in one labelled menu so players aren't shown buttons they can't use. */
function HostMenu({ room, online }: { room: Room; online: boolean }) {
  const snap = room.snapshot!;
  const { send, seat } = room;
  const menu = useRef<HTMLDetailsElement>(null);
  // A tap anywhere else, or Escape, puts the menu away: it covers the players at the top of the table.
  useEffect(() => {
    const away = (e: Event) => {
      const el = menu.current;
      if (el?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node))) el.open = false;
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', away);
    };
  }, []);
  return (
    <details className="host" ref={menu}>
      <summary className="btn icon-btn" aria-label="Host menu" title="Host menu">
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
          <circle cx="9" cy="7" r="2" />
          <circle cx="15" cy="12" r="2" />
          <circle cx="8" cy="17" r="2" />
        </svg>
      </summary>
      <div className="host-panel" role="group" aria-label="Host controls">
        <p className="host-note">Only you (the host) see these.</p>
        {snap.phase === 'playing' ? (
          <button type="button" className="btn" onClick={() => send({ type: 'pause' })}>
            Pause
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => send({ type: 'resume' })}>
            Resume
          </button>
        )}
        {!hasRules(snap) && (
          <button type="button" className="btn" onClick={() => confirm('Collect all cards and deal a new round? Chips and points stay.') && newRoundIntents(snap).forEach(send)}>
            New round (collect and deal)
          </button>
        )}
        {snap.turn && !hasRules(snap) && (
          <button type="button" className="btn" onClick={() => send({ type: 'skip' })}>
            Skip this turn
          </button>
        )}
        <button type="button" className="btn danger" onClick={() => confirm('End the game for everyone?') && send({ type: 'end' })}>
          End game
        </button>
        {online && (
          <div className="players">
            <h3>Players</h3>
            <ul>
              {snap.seats
                .filter((s) => s.id !== seat)
                .map((s) => (
                  <li key={s.id}>
                    {s.name}{' '}
                    <button type="button" className="btn small" onClick={() => confirm(`Remove ${s.name}?`) && send({ type: 'remove', seat: s.id })}>
                      Remove
                    </button>
                  </li>
                ))}
            </ul>
            <Successor room={room} />
          </div>
        )}
      </div>
    </details>
  );
}

/** GM: who takes over automatically if the GM stays disconnected. */
export function Successor({ room }: { room: Room }) {
  const seats = (room.lobby?.seats ?? room.snapshot?.seats ?? []).filter((s) => s.id !== room.seat && s.role !== 'spectator');
  return (
    <label className="successor">
      If I drop, the host role goes to{' '}
      <select value={room.lobby?.successor ?? ''} onChange={(e) => room.sendRoom({ type: 'setSuccessor', seat: e.target.value || null })}>
        <option value="">a vote</option>
        {seats.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The room takes votes once the host has been gone this long (its gmTimeoutSeconds default). */
const HOST_BACK_MS = 60_000;

/** The host's phone is offline: say so, and after a minute let the others vote for a new host (`handover` from a non-GM is a vote). */
export function HostAway({ room, name }: { room: Room; name: string }) {
  const seats = (room.snapshot?.seats ?? room.lobby?.seats ?? []).filter((s) => s.role !== 'gm');
  const [pick, setPick] = useState(room.seat ?? '');
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGone(true), HOST_BACK_MS);
    return () => clearTimeout(t);
  }, []);
  const votes = room.lobby?.votes ?? {};
  if (!gone)
    return (
      <div className="banner" role="status">
        {name} (host) lost connection. Waiting for them to come back…
      </div>
    );
  return (
    <div className="banner vote" role="region" aria-label="Vote for a new host">
      <span>{name} (host) is still away. Vote for a new host:</span>{' '}
      <select aria-label="New host" value={pick} onChange={(e) => setPick(e.target.value)}>
        {seats.map((s) => (
          <option key={s.id} value={s.id}>
            {s.id === room.seat ? 'Me' : s.name}
            {votes[s.id] ? ` (${votes[s.id]})` : ''}
          </option>
        ))}
      </select>{' '}
      <button type="button" className="btn small" disabled={!pick} onClick={() => room.send({ type: 'handover', seat: pick })}>
        Vote
      </button>
    </div>
  );
}
