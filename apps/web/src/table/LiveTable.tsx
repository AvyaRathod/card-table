'use client';
import type { GameIntent, Snapshot } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { FillBlank, FillBlankStandings, isFillBlank } from './FillBlank';
import { FinalStandings } from './Rounds';
import { AuctionResult } from './KaaliTeeri';
import { claimPattern, plainReason, toPick } from './model';
import { Table } from './Table';
import { TruthOrDare, isTruthOrDare } from './TruthOrDare';
import { NeverHaveIEver, isNhie } from './NeverHaveIEver';
import { Mafia, MafiaWinner, isMafia } from './Mafia';
import { Housie, HousieWinners, isHousie } from './Housie';
import type { useRoom } from './useRoom';

type Room = ReturnType<typeof useRoom>;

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

/** Table plus live-game chrome (C5): reconnecting banner, plain-language refusals, paused/ended overlay, and the Host menu. */
export function LiveTable({ room, online = false }: { room: Room; online?: boolean }) {
  const { snapshot: snap, seat, send, sendRules, status, error, info, pending, log, lobby } = room;
  const [toast, setToast] = useState<string | null>(null);
  const message = error ?? info;
  useEffect(() => {
    setToast(message);
    if (!message) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [message]);
  if (!snap || !seat) return null;
  const gm = snap.seats.find((s) => s.id === seat)?.role === 'gm';
  const gmSeat = snap.seats.find((s) => s.role === 'gm');
  const gmOffline = online && !gm && !!gmSeat && lobby?.seats.find((s) => s.id === gmSeat.id)?.connected === false;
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
      {gmOffline && snap.phase !== 'ended' && <Vote room={room} gmName={gmSeat!.name} />}
      {toast && (
        <div className="toast float" role={toast === error ? 'alert' : 'status'}>
          {toast === error ? plainReason(toast, snap, seat) : toast}
        </div>
      )}
      {isNhie(snap.def) ? (
        <NeverHaveIEver snap={snap} viewer={seat} sendRules={sendRules} hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined} />
      ) : isHousie(snap.def) ? (
        <Housie snap={snap} viewer={seat} sendRules={sendRules} hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined} />
      ) : isMafia(snap.def) ? (
        <Mafia snap={snap} viewer={seat} sendRules={sendRules} hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined} />
      ) : isTruthOrDare(snap.def) ? (
        <TruthOrDare snap={snap} viewer={seat} sendRules={sendRules} hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined} />
      ) : isFillBlank(snap.def) ? (
        <FillBlank snap={snap} viewer={seat} sendRules={sendRules} hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined} />
      ) : (
      <Table key={seat} def={snap.def} snapshot={snap} viewer={seat} send={send} sendRules={sendRules} log={log}
        online={connected}
        turnSound={online ? 'mine' : 'any'}
        hostMenu={gm && snap.phase !== 'ended' ? <HostMenu room={room} online={online} /> : undefined}
      />
      )}
      {/* A finished Bluff game shows its standings (with Back to home) inside the Table instead. */}
      {snap.phase !== 'playing' && !(snap.phase === 'ended' && claimPattern(snap.def) && snap.rules?.winners.length) && (
        <div className="overlay" role="dialog" aria-label={snap.phase === 'paused' ? 'Paused' : 'Game over'}>
          <div className="overlay-box">
            <h2>{snap.phase === 'paused' ? 'Paused' : 'Game over'}</h2>
            {snap.phase === 'ended' && snap.rules?.auction && !snap.rules.history?.length && <AuctionResult snap={snap} viewer={seat} a={snap.rules.auction} />}
            {snap.phase === 'ended' && !!snap.rules?.history?.length && <FinalStandings snap={snap} viewer={seat} />}
            {snap.phase === 'ended' && snap.rules?.judge && <FillBlankStandings snap={snap} viewer={seat} />}
            {snap.phase === 'ended' && snap.rules?.mafia && <MafiaWinner snap={snap} viewer={seat} />}
            {snap.phase === 'ended' && snap.rules?.housie && <HousieWinners snap={snap} viewer={seat} />}
            {snap.phase === 'paused' &&
              (gm ? (
                <button type="button" className="btn primary-btn" onClick={() => send({ type: 'resume' })}>
                  Resume
                </button>
              ) : (
                <p>Waiting for the host to resume.</p>
              ))}
            {snap.phase === 'ended' && (
              <p>
                <a href="/">Back to home</a>
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Everything only the host can do, in one labelled menu so players aren't shown buttons they can't use. */
function HostMenu({ room, online }: { room: Room; online: boolean }) {
  const snap = room.snapshot!;
  const { send, seat } = room;
  return (
    <details className="host">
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

/** Non-GM while the GM seat is disconnected: vote a new GM (`handover` from a non-GM is a vote). */
function Vote({ room, gmName }: { room: Room; gmName: string }) {
  const seats = (room.snapshot?.seats ?? []).filter((s) => s.role !== 'gm');
  const [pick, setPick] = useState(room.seat ?? '');
  const votes = room.lobby?.votes ?? {};
  return (
    <div className="banner vote" role="region" aria-label="Vote for new GM">
      {gmName} (GM) is offline — vote for a new GM:{' '}
      <select aria-label="Candidate" value={pick} onChange={(e) => setPick(e.target.value)}>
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
