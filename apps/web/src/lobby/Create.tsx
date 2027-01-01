'use client';
import type { GameDef } from '@cardtable/schema';
import { ALL_GAMES, type GameId, findGame, packsFor, resolveGame, rulesFor } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { useCafe } from '../cafe/look';
import { getPrefs, getProfile, setName as saveName, setPref, usePrefs } from '../profile';
import { RulesSheet } from '../table/Rules';
import { GAME_UI } from '../games/registry';
import { startingInput } from './config';
import { PackStep } from './GameOptions';
import { cardsApi, createRoom, nextGame, refreshOffGames } from './api';
import { refreshContent, useContent } from './content';
import { getSeat, saveSeat } from './db';
import { AutoAccept } from './JoinRequests';
import { type MyRoom, OneRoom, myRooms } from './OneRoom';
import { useSeatHeld } from './useSeatHeld';

/**
 * GM: pick a template (or arrive with `game` picked on the home page), its options, your name, play or deal only →
 * POST /rooms → store the GM token → `onCreated(code)`. Name and per-game options are prefilled from this device.
 * With `room`, the game is the next one for that room's people instead: no new code, name or seats to set up.
 */
export function Create({ onCreated, game, room }: { onCreated: (code: string) => void; game?: string; room?: string }) {
  // Games anyone can start a room for, in home-page order, minus those switched off in /admin.
  const off = usePrefs()?.offGames ?? [];
  const hidden = useCafe()?.games.hidden ?? [];
  const online = ALL_GAMES.filter((g) => g.online && !off.includes(g.id) && !hidden.includes(g.id));
  useEffect(() => void (refreshOffGames(), refreshContent()), []);
  const content = useContent();
  useSeatHeld(room);
  const asked = game === undefined ? null : findGame(game);
  const [id, setId] = useState<GameId>(asked?.game.id ?? online[0]!.id);
  const [name, setName] = useState('');
  const [plays, setPlays] = useState(true);
  const [timer, setTimer] = useState(''); // seconds per turn; empty = no timer
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inRooms, setInRooms] = useState<MyRoom[] | null>(null);
  const [rules, setRules] = useState<GameDef | null>(null);
  const [input, setInput] = useState<Record<string, unknown>>({});
  const [linkError, setLinkError] = useState<string | null>(null);
  const [shared, setShared] = useState<number | null>(null); // how many shared Fill the Blank cards; null = loading/offline
  const setup = resolveGame(id, input, 'online', content);
  const sharedCards = findGame(id)!.game.sharedCards;
  const ui = GAME_UI[id];
  const [picking, setPicking] = useState(false); // on the pack step
  const packStep = !!ui.packsNext && packsFor(id, content).length > 1;
  const goPick = (on: boolean) => {
    setPicking(on);
    const page = document.querySelector('main');
    if (page) page.scrollTop = 0;
  };
  const blocked = ui.blocked(input, shared);
  useEffect(() => {
    if (sharedCards) cardsApi().then((c) => setShared(c.length), () => setShared(null));
  }, [sharedCards]);
  useEffect(() => setName(getProfile().name), []);
  // Each game starts from a shared link's options, else the options it was last created with on this device.
  useEffect(() => {
    const last = getPrefs().create?.[id];
    const start = startingInput(id, 'create', new URLSearchParams(location.search));
    setInput(start.input);
    setLinkError(start.error);
    setTimer(last?.timer ?? '');
    setPlays(last?.plays ?? true);
  }, [id]);

  if (game !== undefined && !asked) return <p role="alert">Unknown game “{game}”. <a className="btn small" href="/">Pick a game</a></p>;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!setup.ok) return;
    if (packStep && !picking) return goPick(true);
    setBusy(true);
    setError(null);
    const clock = timer && !ui.ownClock ? { turnSeconds: Number(timer) } : {};
    try {
      setPref('lastGame', id);
      setPref('create', { ...getPrefs().create, [id]: { options: input, timer, plays } });
      if (room) {
        await nextGame(room, (await getSeat(room))?.token ?? '', { game: id, options: setup.options, ...clock });
        track('next_game_picked', { how: 'chosen', game_id: id });
        return onCreated(room);
      }
      saveName(name);
      const mine = await myRooms();
      if (mine.length) return setInRooms(mine), setBusy(false);
      const { code, gmToken } = await createRoom(id, setup.options, name.trim(), plays, clock);
      await saveSeat({ code, name: name.trim(), token: gmToken, game: id });
      track('room_created', { game_id: id, host_plays: plays, has_turn_timer: !!clock.turnSeconds, from_game_page: game !== undefined });
      onCreated(code);
    } catch (err) {
      track('room_create_failed', { game_id: id, night: false });
      setError(`Could not ${room ? 'change the game' : 'create the room'}: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <>
    <form className="form setup" onSubmit={submit}>
      {packStep && picking ? (
        <PackStep game={findGame(id)!.game} value={input} onChange={setInput} onBack={() => goPick(false)} />
      ) : (
      <>
      <h1>{room ? `Next game${game ? `: ${findGame(id)!.game.name}` : ''}` : game ? `New ${findGame(id)!.game.name.replace(/^The /, '')} room` : 'New game'}</h1>
      {game ? (
        <p className="muted">
          {setup.ok && rulesFor(setup.def)?.summary}{' '}
          <button type="button" className="linkish inline" onClick={() => setup.ok && setRules(setup.def)}>
            How to play
          </button>
        </p>
      ) : (
      <fieldset>
        <legend>Game</legend>
        {online.map(({ id: gid, def: t }) => (
          <div key={gid} className={`game-option${id === gid ? ' picked' : ''}`}>
            <label className="option">
              <input type="radio" name="template" value={gid} checked={id === gid} onChange={() => setId(gid)} />
              <span>
                <strong>{t.name}</strong> <small>{t.players.min === t.players.max ? `${t.players.min} player` : `${t.players.min}–${t.players.max} players`}</small>
                <span className="summary">{rulesFor(t)?.summary}</span>
              </span>
            </label>
            <button type="button" className="btn small" onClick={() => setRules(t)}>
              How to play
            </button>
          </div>
        ))}
      </fieldset>
      )}
      <ui.Options value={input} onChange={setInput} {...(sharedCards ? { shared } : {})} />
      {linkError && <p role="alert">{linkError}</p>}
      {!setup.ok && <p role="alert">{setup.error}</p>}
      {!room && (
      <>
      <label>
        Your name
        <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      </label>
      <label className="option">
        <input type="checkbox" checked={!plays} onChange={(e) => setPlays(!e.target.checked)} />
        I'm only dealing (not playing)
      </label>
      <AutoAccept />
      </>
      )}
      {!ui.ownClock && (
        <label>
          Turn timer, seconds (optional)
          <input type="number" inputMode="numeric" min={5} max={3600} placeholder="off" value={timer} onChange={(e) => setTimer(e.target.value)} />
        </label>
      )}
      </>
      )}
      {rules && <RulesSheet def={rules} onClose={() => setRules(null)} />}
      {/* Pinned to the bottom, with what went wrong above it, in view. */}
      <div className="start-bar">
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || (!room && !name.trim()) || !setup.ok || !!blocked}>
          {packStep && !picking ? 'Next: pick your words' : room ? (busy ? 'One moment…' : 'Play this next') : busy ? 'Creating…' : 'Create room'}
        </button>
      </div>
    </form>
      {inRooms && <OneRoom rooms={inRooms} onClose={() => setInRooms(null)} onFree={() => (setInRooms(null), void submit())} />}
    </>
  );
}
