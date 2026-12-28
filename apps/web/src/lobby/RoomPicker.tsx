'use client';
import { ALL_GAMES } from '@cardtable/templates';
import { useState } from 'react';
import { useDismiss } from '../dismiss';
import { playersText } from '../home/catalog';
import { usePrefs } from '../profile';
import { backdrop } from '../table/backdrop';
import { type Pick, randomGame, readyGame } from './random';

/**
 * The host picks the room's next game without leaving the room: the room's socket stays open, so players never see the
 * host as away. Games that can start now come first, the ones made for a group this size at the top. The rest are dimmed
 * at the bottom with how many they need, the nearest to starting first.
 */
export function RoomPicker({ playing, current, played, onPick, onClose }: { playing: number; current?: string; played?: string[]; onPick: (pick: Pick) => Promise<void>; onClose: () => void }) {
  useDismiss(onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const off = usePrefs()?.offGames ?? [];
  const games = ALL_GAMES.filter((g) => g.online && !off.includes(g.id))
    .map((g) => {
      const { min, max } = g.def.players;
      const fits = !!readyGame(g.id, playing) && g.id !== current;
      // Playable: fewest seats first (a 2-player game before a 2-20 one, for two). Dimmed: how many people too few or too many.
      return { g, fits, rank: fits ? max : Math.max(min - playing, playing - max, 0) };
    })
    .sort((a, b) => Number(b.fits) - Number(a.fits) || a.rank - b.rank);
  const choose = (pick: Pick | null) => {
    if (!pick) return setError(`No game fits ${playing} ${playing === 1 ? 'player' : 'players'}.`);
    setBusy(true);
    setError(null);
    onPick(pick).catch((e: Error) => {
      setError(e.message);
      setBusy(false);
    });
  };
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet room-picker" role="dialog" aria-modal="true" aria-label="Pick the next game">
        <h2>Pick the next game</h2>
        <p className="muted">
          {playing} {playing === 1 ? 'person' : 'people'} at the table. Everyone stays; the game starts when you tap Start.
        </p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="btn primary-btn room-picker-random" disabled={busy} onClick={() => choose(randomGame(playing, played, current))}>
          🎲 Random game
        </button>
        <ul className="room-picker-list">
          {games.map(({ g, fits }) => (
            <li key={g.id}>
              <button type="button" className="room-picker-game" disabled={!fits || busy} onClick={() => choose(readyGame(g.id, playing))}>
                <strong>{g.def.name}</strong>
                <small>{fits ? playersText(g.def) : `${g.id === current ? 'Just played' : `Needs ${playersText(g.def)}`}`}</small>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn room-picker-close" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
