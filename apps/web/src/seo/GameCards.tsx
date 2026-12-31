import type { Game, GameId } from '@cardtable/templates';
import { playersText } from '../home/catalog';
import { GAME_PAGES } from './gamePages';

/** Games as picture cards, each a way to its page: a row that scrolls sideways, or a grid. */
export function GameCards({ games, grid = false }: { games: readonly Game<GameId>[]; grid?: boolean }) {
  return (
    <ul className={`gp-cards${grid ? ' grid' : ''}`}>
      {games.map((g) => (
        <li key={g.id}>
          <a href={`/games/${g.id}`}>
            <img src={`/games/${g.id}.webp`} alt="" loading="lazy" width={960} height={600} />
            <span>
              <strong>{g.name}</strong>
              <span>{playersText(g.def)}</span>
              <span>{g.pitch}</span>
              {grid && GAME_PAGES[g.id].also.length > 0 && <span>Also called {GAME_PAGES[g.id].also.join(', ')}</span>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
