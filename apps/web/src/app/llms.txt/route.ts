import { ALL_GAMES } from '@cardtable/templates';
import { CATALOG, CATEGORIES, playersText } from '../../home/catalog';
import { SERVER_URL } from '../../net/ws';
import { GAME_PAGES } from '../../seo/gamePages';

export const dynamic = 'force-static';

/** `/llms.txt`: the site in plain text for AI assistants (llmstxt.org). */
export function GET() {
  const game = (g: (typeof ALL_GAMES)[number]) => {
    const { also } = GAME_PAGES[g.id];
    return `- [${g.name}](${SERVER_URL}/games/${g.id}): ${playersText(g.def)}. ${g.pitch}${also.length ? ` Also called ${also.join(', ')}.` : ''}`;
  };
  const text = [
    '# Card Table',
    `> ${ALL_GAMES.length} card games, party games and board games to play free in a web browser. Most are played by friends on their own phones with a shared room code. No app, no account and no betting.`,
    ...CATEGORIES.map((c) => [`## ${c}`, ...ALL_GAMES.filter((g) => CATALOG[g.id].cat === c).map(game)].join('\n')),
    ['## More', `- [How to play every game](${SERVER_URL}/how-to-play): all the rules pages in one list`, `- [About](${SERVER_URL}/about): what Card Table is`, `- [For cafes and bars](${SERVER_URL}/venues): game nights for venues`].join('\n'),
  ];
  return new Response(`${text.join('\n\n')}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
