import type { Game, GameId } from '@cardtable/templates';
import { playersText } from '../home/catalog';

/** Games as picture cards, each a way to its page, in a row that scrolls sideways. */
export function GameCards({ games }: { games: readonly Game<GameId>[] }) {
  return (
    <ul className="gp-cards">
      {games.map((g) => (
        <li key={g.id}>
          <a href={`/games/${g.id}`}>
            <img src={`/games/${g.id}.webp`} alt="" loading="lazy" width={960} height={600} />
            <span>
              <strong>{g.name}</strong>
              <span>{playersText(g.def)}</span>
              <span>{g.pitch}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
