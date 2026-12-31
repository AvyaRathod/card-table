'use client';
import { useEffect, useState } from 'react';
import { SiteForm } from './SiteForm';

export const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** A player asks for a game that isn't here. `games` = the ones that are, so nobody asks for those. `?ask=NAME` fills in the name (the app's search). */
export function GameForm({ games }: { games: readonly { id: string; name: string }[] }) {
  const [game, setGame] = useState('');
  useEffect(() => setGame((new URLSearchParams(location.search).get('ask') ?? '').slice(0, 80)), []);
  const typed = plain(game);
  // "whist" is German Whist; two or three letters are too few to tell.
  const have = typed && games.find((g) => plain(g.name) === typed || (typed.length > 3 && plain(g.name).includes(typed)));
  return (
    <SiteForm
      path="/game-requests"
      event="game_requested"
      note="We only use your email to tell you about this game."
      done={
        <>
          <strong>Thank you, it’s on the list.</strong> The games people ask for most get built first.
        </>
      }
    >
      <label className="wide">
        Which game?
        <input name="game" required maxLength={80} value={game} onChange={(e) => setGame(e.target.value)} autoComplete="off" />
      </label>
      <p className="wide have" role="status">
        {have && (
          <>
            We have {have.name}. <a href={`/games/${have.id}`}>Play it now</a>, or send this if you mean another one.
          </>
        )}
      </p>
      <label className="wide">
        How do you play it? (optional)
        <textarea name="how" rows={4} maxLength={1000} placeholder="A few lines, or a link to the rules" />
      </label>
      <label>
        How many usually play? (optional)
        <select name="players" defaultValue="">
          <option value="">Not sure</option>
          <option value="2">2</option>
          <option value="3-4">3 to 4</option>
          <option value="5-8">5 to 8</option>
          <option value="9+">9 or more</option>
        </select>
      </label>
      <label>
        Email, to hear when it’s here (optional)
        <input name="email" type="email" maxLength={120} autoComplete="email" />
      </label>
    </SiteForm>
  );
}
