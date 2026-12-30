'use client';
import { type GameId, findGame, resolveGame } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { useDismiss } from '../dismiss';
import { GAME_UI } from '../games/registry';
import { Home } from '../home/Home';
import { playersText, skinOf } from '../home/catalog';
import { getPrefs, setPref } from '../profile';
import { cardsApi } from './api';
import { startingInput } from './config';
import { getContent } from './content';
import { type Pick, readyGame } from './random';

/**
 * The host picks the room's next game without leaving the room: the room's socket stays open, so players never see the
 * host as away. It is the home page's game list, full screen, under a banner naming the room.
 */
export function RoomPicker({ code, playing, onPick, onClose }: { code: string; playing: number; onPick: (pick: Pick) => Promise<void>; onClose: () => void }) {
  useDismiss(onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A game that has something to choose first (Mafia's roles, a pack), or can't start: shown before it is picked. */
  const [setting, setSetting] = useState<GameId | null>(null);
  const choose = (pick: Pick) => {
    setBusy(true);
    setError(null);
    onPick(pick).catch((e: Error) => {
      setError(e.message);
      setBusy(false);
    });
  };
  const onGame = (g: { id: GameId }) => {
    if (busy) return;
    setError(null);
    const ready = !GAME_UI[g.id].setup && readyGame(g.id, playing);
    if (ready) choose(ready);
    else setSetting(g.id);
  };
  return (
    <div className="room-picker-full" data-skin={setting ? skinOf(setting) : undefined} role="dialog" aria-modal="true" aria-label="Pick the next game">
      <div className="room-picker-banner">
        <span>
          You’re still in room <strong>{code}</strong>
        </span>
        <button type="button" onClick={onClose}>
          Back to room
        </button>
      </div>
      {error && !setting && (
        <p className="room-picker-error" role="alert">
          {error}
        </p>
      )}
      {/* The list stays mounted under a game's setup, so search and filters are still there on the way back. */}
      <div hidden={!!setting}>
        <Home pick={{ playing, onGame }} />
      </div>
      {setting && <Setup key={setting} id={setting} playing={playing} busy={busy} error={error} onBack={() => (setSetting(null), setError(null))} onPlay={choose} />}
    </div>
  );
}

/** The chosen game's options and turn timer, as on the "New room" screen. */
function Setup({ id, playing, busy, error, onBack, onPlay }: { id: GameId; playing: number; busy: boolean; error: string | null; onBack: () => void; onPlay: (pick: Pick) => void }) {
  const ui = GAME_UI[id];
  const game = findGame(id)!.game;
  const [input, setInput] = useState<Record<string, unknown>>(() => startingInput(id, 'create', new URLSearchParams()).input);
  const [timer, setTimer] = useState(() => getPrefs().create?.[id]?.timer ?? '');
  const [shared, setShared] = useState<number | null>(null);
  useEffect(() => {
    if (game.sharedCards) cardsApi().then((c) => setShared(c.length), () => setShared(null));
  }, [game.sharedCards]);
  useDismiss(onBack);
  const r = resolveGame(id, input, 'online', getContent());
  const blocked = ui.blocked(input, shared);
  const n = Math.max(2, playing);
  const wrong = !r.ok ? r.error : n < r.def.players.min || n > r.def.players.max ? `${game.name} is for ${playersText(r.def)}. You have ${playing}.` : blocked;
  const play = () => {
    if (!r.ok || wrong) return;
    setPref('create', { ...getPrefs().create, [id]: { options: input, timer, plays: getPrefs().create?.[id]?.plays ?? true } });
    onPlay({ game: id, options: r.options, ...(timer && !ui.ownClock ? { turnSeconds: Number(timer) } : {}) });
  };
  return (
    <form className="home form room-picker-setup" onSubmit={(e) => (e.preventDefault(), play())}>
      <h2>{game.name}</h2>
      <ui.Options value={input} onChange={setInput} {...(game.sharedCards ? { shared } : {})} />
      {!ui.ownClock && (
        <label>
          Turn timer, seconds (optional)
          <input type="number" inputMode="numeric" min={5} max={3600} placeholder="off" value={timer} onChange={(e) => setTimer(e.target.value)} />
        </label>
      )}
      <div className="room-picker-go">
        {(error || wrong) && <p role="alert">{error || wrong}</p>}
        <button type="submit" className="btn primary-btn" disabled={busy || !!wrong}>
          Play this next
        </button>
        <button type="button" className="btn" onClick={onBack}>
          Back to games
        </button>
      </div>
    </form>
  );
}
