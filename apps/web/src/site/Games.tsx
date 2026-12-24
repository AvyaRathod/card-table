import { type GameId, gameById } from '@cardtable/templates';
import { playersText } from '../home/catalog';

/** Game covers with their names, each a way to that game's page. */
export function Games({ ids }: { ids: readonly GameId[] }) {
  return (
    <ul className="covers">
      {ids.map((id) => {
        const g = gameById(id);
        return (
          <li key={id}>
            <a href={`/games/${id}`}>
              <img src={`/games/${id}.webp`} alt="" width={960} height={600} loading="lazy" />
              <strong>{g.name}</strong>
              <span>{playersText(g.def)}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
