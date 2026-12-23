'use client';
import { engine } from '@cardtable/engine';
import type { GameDef, Transport } from '@cardtable/schema';
import QRCode from 'qrcode';
import { findGame, gameOfDef, knownDef, rulesFor, templates } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { type WsOptions, WsTransport } from '../net/ws';
import { NearbyPlayers } from '../nearby/NearbyPlayers';
import { LiveTable, Successor } from '../table/LiveTable';
import { RulesSheet } from '../table/Rules';
import { useRoom } from '../table/useRoom';
import { hueOf, initials } from '../table/model';
import { skinOf } from '../home/catalog';
import { joinLink, nextGame } from './api';
import { type SeatRecord, forgetSeat, getSeat, saveSeat } from './db';

const FATAL_TEXT: Record<string, string> = {
  'room-not-found': 'There is no room with that code.',
  'room-closed': 'This room has closed.',
  'bad-token': 'Your seat in this room is no longer valid.',
  denied: "The host didn't let you in.",
  'rate-limited': 'Too many join attempts. Wait a minute and try again.',
};

/** One online room: connects with the stored seat (or join request), then shows the lobby or the live table. */
export function Room({ code, connect = (o) => new WsTransport(o) }: { code: string; connect?: (o: WsOptions) => Transport }) {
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
    });
    return () => {
      live = false;
      t?.close();
    };
  }, [code]);

  // A refused seat or join can't be retried with the same record.
  useEffect(() => {
    if (room.fatal === 'bad-token' || room.fatal === 'denied') void forgetSeat(code);
  }, [room.fatal, code]);

  if (rec === undefined) return <main className="loading">Loading…</main>;
  if (rec === null || room.fatal)
    return (
      <main className="home">
        <a href="/" className="back-link">
          ← All games
        </a>
        <p>{room.fatal === 'denied' && room.seat ? 'The host removed you.' : room.fatal ? FATAL_TEXT[room.fatal] : 'You have not joined this room on this device.'}</p>
        {room.fatal !== 'room-not-found' && room.fatal !== 'room-closed' && <a href={`/join#${code}`}>Join room {code}</a>}
        <p>
          <a href="/">Home</a>
        </p>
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
            <p>{rec.token ? 'Getting you back to your seat.' : 'Ask the host to tap “Let in” on their phone. This page moves on by itself.'}</p>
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
  if (room.snapshot)
    return (
      <main className="play" data-skin={skinOf(gameOfDef(room.snapshot.def.id)?.id)}>
        <LiveTable room={room} online again={async () => nextGame(code, (await getSeat(code))?.token ?? '')} pickHref={`/?room=${code}`} />
      </main>
    );
  return <Lobby code={code} room={room} game={rec.game} />;
}

function Lobby({ code, room, game }: { code: string; room: ReturnType<typeof useRoom>; game?: string }) {
  const gm = room.role === 'gm';
  const seats = room.lobby?.seats ?? [];
  // The room names its game; older rooms don't, so fall back to what this phone picked at create time.
  const named = room.lobby?.game;
  const id = named?.id ?? game;
  const known = id ? (knownDef(id) ?? undefined) : undefined;
  const gameName = named?.name ?? known?.name;
  // For the host it sits on the Start bar, always in view: "needs 3-8 players" at the page's end went unseen.
  const error = room.error && (
    <p className="toast" role="alert">
      {room.error[0]!.toUpperCase() + room.error.slice(1)}
    </p>
  );
  return (
    <main className="home lobby" data-skin={skinOf(id ? findGame(id)?.game.id : null)}>
      <a href="/" className="back-link">
        ← All games
      </a>
      {room.status !== 'open' && (
        <div className="banner" role="status">
          Reconnecting…
        </div>
      )}
      {gameName && <h1 className="lobby-game">{gameName}</h1>}
      {gm && (
        <p className="lobby-change">
          <a href={`/?room=${code}`}>Play a different game</a>
        </p>
      )}
      <p className="room-code" aria-label="Room code">
        {code}
      </p>
      {gm && room.lobby && room.lobby.pending.length > 0 && (
        <section className="lb-pending" aria-label="Waiting to join">
          <header className="lb-pending-head">
            <h2>
              <span className="lb-dot" aria-hidden="true" />
              {room.lobby.pending.length} waiting to join
            </h2>
            {room.lobby.pending.length > 1 && (
              <button type="button" className="btn small lb-all" onClick={() => room.lobby!.pending.forEach((p) => room.sendRoom({ type: 'approveJoin', joinId: p.joinId }))}>
                Let everyone in
              </button>
            )}
          </header>
          <ul>
            {room.lobby.pending.map((p) => (
              <li key={p.joinId} className="lb-person">
                <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(p.name) }}>
                  {initials(p.name)}
                </span>
                <span className="lb-name">
                  <strong>{p.name}</strong>
                  <small>wants to join</small>
                </span>
                <button type="button" className="btn lb-deny" onClick={() => room.sendRoom({ type: 'denyJoin', joinId: p.joinId })}>
                  Deny
                </button>
                <button type="button" className="btn primary-btn lb-let" onClick={() => room.sendRoom({ type: 'approveJoin', joinId: p.joinId })}>
                  Let in
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {gm && <Share code={code} />}
      {gm && (
        <section id="nearby-slot">
          <NearbyPlayers code={code} gameName={gameName ?? 'cards'} from={seats.find((s) => s.id === room.seat)?.name} />
        </section>
      )}
      <section className="lb-table" aria-label="At the table">
        <h2>At the table · {seats.length}</h2>
        <ul>
          {seats.map((s) => (
            <li key={s.id} className={`lb-person${s.connected ? '' : ' off'}`}>
              <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(s.name) }}>
                {initials(s.name)}
              </span>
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
        </ul>
      </section>
      <HowTo known={known} />
      {gm && seats.length > 1 && <Successor room={room} />}
      {gm ? (
        <div className="start-bar">
          {error}
          <button type="button" className="primary" onClick={() => room.sendRoom({ type: 'start' })}>
            Start game
          </button>
        </div>
      ) : (
        <p className="lobby-wait">
          <span className="bt-pulse" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Waiting for the host to start…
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

function Share({ code }: { code: string }) {
  const link = joinLink(code);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (insecure origin, denied): Share, the code and the QR still work.
    }
  };
  useEffect(() => {
    QRCode.toString(link, { type: 'svg', margin: 1 }).then(setQr, () => setQr(null));
  }, [link]);
  return (
    <section className="share" aria-label="Invite">
      {qr && <img className="qr" alt={`QR code for ${link}`} src={`data:image/svg+xml;utf8,${encodeURIComponent(qr)}`} />}
      <p>
        <button type="button" className="btn small" onClick={() => void copy()} aria-live="polite">
          {copied ? 'Copied ✓' : 'Copy link'}
        </button>
        {typeof navigator !== 'undefined' && 'share' in navigator && (
          <button type="button" className="btn small" onClick={() => void navigator.share({ title: 'Card Table', url: link }).catch(() => {})}>
            Share
          </button>
        )}
      </p>
    </section>
  );
}
