import { ALL_GAMES } from '@cardtable/templates';
import type { Metadata } from 'next';
import { CATALOG, CATEGORIES } from '../../../home/catalog';
import { SERVER_URL } from '../../../net/ws';
import { Contents, type Part } from '../../../seo/Contents';
import { GameCards } from '../../../seo/GameCards';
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

const idOf = (c: string) => c.toLowerCase().replace(/[^a-z]+/g, '-');
const PARTS: Part[] = CATEGORIES.map((c) => [idOf(c), c]);

/** `/how-to-play`: every game with its players and a way to its page. Not `/games`: that address is the app's own data. */
export default function HowToPlayPage() {
  return (
    <div className="bt">
      <JsonLd data={list} />
      <main className="home bt-home game-page">
        <nav aria-label="Breadcrumb" className="gp-crumbs">
          <a href="/">Card Table</a>
          <span aria-current="page">How to play</span>
        </nav>
        <h1>How to play every game</h1>
        <p className="gp-lead gp-text">Rules, tips and common questions for all {ALL_GAMES.length} games on Card Table. Every one is free and runs in your browser, with no app to install and no account.</p>
        <div className="gp-cols">
          <Contents parts={PARTS} />
          <div className="gp-body">
            {CATEGORIES.map((c) => (
              <section key={c} id={idOf(c)}>
                <h2>{c}</h2>
                <GameCards games={ALL_GAMES.filter((g) => CATALOG[g.id].cat === c)} grid />
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
