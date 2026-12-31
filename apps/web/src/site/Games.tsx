import { type GameId, gameById } from '@cardtable/templates';
import { playersText } from '../home/catalog';
import { GAME_PAGES } from '../seo/gamePages';

/** One game's cover and name, a way to its page. `full` adds what the game is and its other names. */
export function GameCover({ id, full = false }: { id: GameId; full?: boolean }) {
  const g = gameById(id);
  const { also } = GAME_PAGES[id];
  return (
    <a href={`/games/${id}`}>
      <img src={`/games/${id}.webp`} alt="" width={960} height={600} loading="lazy" />
      <strong>{g.name}</strong>
      <span>{playersText(g.def)}</span>
      {full && <span className="pitch">{g.pitch}</span>}
      {full && also.length > 0 && <span>Also called {also.join(', ')}</span>}
    </a>
  );
}

export function Games({ ids }: { ids: readonly GameId[] }) {
  return (
    <ul className="covers">
      {ids.map((id) => (
        <li key={id}>
          <GameCover id={id} />
        </li>
      ))}
    </ul>
  );
}
