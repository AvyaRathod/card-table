'use client';
import type { useRoom } from '../table/useRoom';
import { Avatar } from '../avatar/Avatar';
import { PoweredBy, TableBar } from '../cafe/TableBar';
import { TableRooms } from '../cafe/TableRooms';
import type { Board } from './Night';
import { HostAway } from '../table/LiveTable';
import { useState } from 'react';

/**
 * The lobby between games: nobody leaves the room. Who is here, what was played, three small numbers, and the host's
 * buttons for what comes next. Once the host has picked, the room moves every phone on to that game's own lobby.
 */
export function Between({ room, ready = false, game, winners = [], now, onResults, onPick, again, random, endNight, leave, atTable, board }: { /** The cafe table's own game night, over all its rooms. */ board: Board | null; room: ReturnType<typeof useRoom>; /** They asked to play again. */ ready?: boolean; /** The game that just ended, for someone who was in it. */ game?: string; winners?: readonly string[]; /** The game the others are playing: this phone came in during it. */ now?: string; /** Open the leaderboard of the game that just ended. */ onResults?: () => void; onPick: () => void; again: () => Promise<void>; random: () => Promise<void>; endNight?: () => void; /** For everyone but the host. */ leave?: () => void; /** This is a cafe table's room. */ atTable: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (move: () => Promise<void>) => () => {
    setBusy(true);
    setError(null);
    move().catch((e: Error) => (setError(e.message), setBusy(false)));
  };
  const gm = room.role === 'gm';
  const seats = room.lobby?.seats ?? room.snapshot?.seats.map((s) => ({ ...s, connected: true })) ?? [];
  const host = seats.find((s) => s.role === 'gm');
  const night = board?.night ?? room.lobby?.night;
  const me = board ? board.me : room.seat;
  const winsOf = (seat: string) => night?.scores.find((s) => s.seat === seat)?.wins ?? 0;
  // Someone who won and has left since still shows by name in the list of games.
  const nameOf = (seat: string) => seats.find((s) => s.id === seat)?.name ?? night?.scores.find((s) => s.seat === seat)?.name ?? 'Someone';
  const games = night?.games.length ? night.games : game ? [{ name: game, winners }] : [];
  const most = Math.max(0, ...(night?.scores ?? []).map((s) => s.wins));
  const lead = most ? night!.scores.filter((s) => s.wins === most) : [];
  return (
    <main className="home gn lobby between">
      <header className="lb-top">
        <a className="back-link" href="/">
          ← Home
        </a>
        {endNight && (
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
      <TableBar back={!atTable} />
      {room.status !== 'open' && (
        <div className="banner" role="status">
          Reconnecting…
        </div>
      )}
      {!gm && host && !host.connected && <HostAway room={room} name={host.name} />}
      <h1>Lobby</h1>
      <p className="gn-lead">{now ? `You’re in! They’re playing ${now}, and you play from the next game.` : gm ? 'Everyone is here. Pick what’s next.' : ready ? 'You’re in for the next game.' : 'Hang out here until the next game.'}</p>
      <ul className="bw-people" aria-label="In the room">
        {seats.map((s) => (
          <li key={s.id} className={s.connected ? undefined : 'off'}>
            <Avatar name={s.name} seat={s.id} host={s.role === 'gm'} />
            <strong>{s.id === room.seat ? 'You' : s.name}</strong>
            {(s.role === 'gm' || !s.connected) && <small>{s.connected ? 'Host' : 'Offline'}</small>}
          </li>
        ))}
      </ul>
      {night && games.length > 0 && (
        <dl className="bw-stats">
          <div>
            <dt>{games.length === 1 ? 'Game' : 'Games'} played</dt>
            <dd>{games.length}</dd>
          </div>
          <div>
            <dt>Your wins</dt>
            <dd>{winsOf(me ?? '')}</dd>
          </div>
          <div>
            <dt>{lead.length > 1 ? 'Tied for the lead' : 'In the lead'}</dt>
            <dd>{lead.length > 1 ? lead.length : lead[0] ? (lead[0].seat === me ? 'You' : lead[0].name) : '–'}</dd>
          </div>
        </dl>
      )}
      {atTable && <TableRooms inRoom />}
      {games.length > 0 && (
        <section className="bw-games" aria-label="Played so far">
          <h2>Played so far</h2>
          <ol>
            {games.map((g, i) => (
              <li key={i}>
                <strong>{g.name}</strong>
                {g.winners.length ? (
                  <span>
                    {g.winners.slice(0, 3).map((w) => (
                      <Avatar key={w} name={nameOf(w)} seat={w} small />
                    ))}
                    {g.winners.length === 1 ? nameOf(g.winners[0]!) : `${g.winners.length} winners`}
                  </span>
                ) : (
                  <span>No winner</span>
                )}
              </li>
            ))}
          </ol>
          {onResults && (
            <button type="button" className="btn" onClick={onResults}>
              🏆 {night && games.length > 1 ? 'Last leaderboard' : 'See the leaderboard'}
            </button>
          )}
        </section>
      )}
      <PoweredBy />
      {gm && !now ? (
        <div className="start-bar">
          {error && (
            <p className="toast" role="alert">
              {error}
            </p>
          )}
          <div className="start-two">
            <button type="button" className="btn" disabled={busy} onClick={go(again)}>
              Play again
            </button>
            <button type="button" className="btn primary-btn" disabled={busy} onClick={onPick}>
              Pick a game
            </button>
          </div>
          <div className="over-more">
            <button type="button" className="btn" disabled={busy} onClick={go(random)}>
              🎲 Random game
            </button>
          </div>
        </div>
      ) : (
        <div className="start-bar">
          <p className="lobby-wait" role="status">
            <span className="bt-pulse" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {now ? `${now} is on…` : `${host?.name ?? 'The host'} is picking the next game…`}
          </p>
        </div>
      )}
    </main>
  );
}
