import { ALL_GAMES } from '@cardtable/templates';
import type { Metadata } from 'next';
import { CATALOG, CATEGORIES, playersText } from '../../../home/catalog';
import { SERVER_URL } from '../../../net/ws';
import { GAME_PAGES } from '../../../seo/gamePages';
import { JsonLd } from '../../../seo/JsonLd';

const title = 'How to play: rules for card, party and board games | Card Table';
const description = `Clear rules for ${ALL_GAMES.length} card games, party games and board games, with the number of players for each. Play any of them free in your browser.`;
export const metadata: Metadata = { title, description, alternates: { canonical: '/how-to-play' }, openGraph: { title, description, url: '/how-to-play', images: [{ url: '/og/card-table.jpg', width: 1200, height: 630 }] } };

const list = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Games on Card Table',
  itemListElement: ALL_GAMES.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.name, url: `${SERVER_URL}/games/${g.id}` })),
};

/** `/how-to-play`: every game with its players and a way to its page. Not `/games`: that address is the app's own data. */
export default function HowToPlayPage() {
  return (
    <div className="bt">
      <JsonLd data={list} />
      <main className="home bt-home game-page">
        <a href="/" className="back-link">
          ← All games
        </a>
        <h1>How to play every game</h1>
        <p>Rules, tips and common questions for all {ALL_GAMES.length} games on Card Table. Every one is free and runs in your browser, with no app to install and no account.</p>
        {CATEGORIES.map((c) => (
          <section key={c}>
            <h2>{c}</h2>
            <ul className="game-page-more">
              {ALL_GAMES.filter((g) => CATALOG[g.id].cat === c).map((g) => (
                <li key={g.id}>
                  <a href={`/games/${g.id}`}>{g.name}</a>
                  <span className="bt-mu">
                    {playersText(g.def)}. {g.pitch}
                    {GAME_PAGES[g.id].also.length > 0 && ` Also called ${GAME_PAGES[g.id].also.join(', ')}.`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
