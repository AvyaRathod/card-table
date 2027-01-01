import { ALL_GAMES } from '@cardtable/templates';
import type { Metadata } from 'next';
import { CATALOG, CATEGORIES } from '../../../home/catalog';
import { SERVER_URL } from '../../../net/server';
import { GAME_PAGES } from '../../../seo/gamePages';
import { JsonLd } from '../../../seo/JsonLd';
import { AllGames } from '../../../site/AllGames';
import { GameCover } from '../../../site/Games';

const title = 'All games: card, party and board game rules | Card Table';
const description = `Clear rules for ${ALL_GAMES.length} card games, party games and board games, with the number of players for each. Play any of them free in your browser.`;
export const metadata: Metadata = { title, description, alternates: { canonical: '/all-games' }, openGraph: { title, description, url: '/all-games', images: [{ url: '/og/card-table.jpg', width: 1200, height: 630 }] } };

const list = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Games on Card Table',
  itemListElement: ALL_GAMES.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.name, url: `${SERVER_URL}/games/${g.id}` })),
};

/** The cover at the top of the page: the main picture, so it must not wait. */
const firstShown = ALL_GAMES.find((g) => CATALOG[g.id].cat === CATEGORIES[0]);

/** `/all-games`, not `/games`: that address is the app's own data. */
export default function AllGamesPage() {
  return (
    <>
      <JsonLd data={list} />
      <section className="intro lime band">
        <h1>All {ALL_GAMES.length} games</h1>
        <p className="lead">Pick one to see how it’s played. Every game is free and runs in your browser.</p>
      </section>
      <section className="band">
        <AllGames categories={CATEGORIES} games={ALL_GAMES.map((g) => ({ id: g.id, category: CATALOG[g.id].cat, names: [g.name, ...GAME_PAGES[g.id].also], cover: <GameCover id={g.id} full first={g === firstShown} /> }))} />
      </section>
    </>
  );
}
