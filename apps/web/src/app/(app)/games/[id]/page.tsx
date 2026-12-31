import { ALL_GAMES, type GameId, gameById, rulesFor } from '@cardtable/templates';
import type { Metadata } from 'next';
import { BOT_GAMES } from '../../../../bots';
import { CATALOG, playersText } from '../../../../home/catalog';
import { SERVER_URL } from '../../../../net/ws';
import { Contents, type Part } from '../../../../seo/Contents';
import { GameCards } from '../../../../seo/GameCards';
import { GAME_PAGES } from '../../../../seo/gamePages';
import { JsonLd } from '../../../../seo/JsonLd';
import { RulesBody } from '../../../../table/Rules';

type Props = { params: Promise<{ id: string }> };
type Game = ReturnType<typeof gameById>;

export const generateStaticParams = () => ALL_GAMES.map((g) => ({ id: g.id }));
export const dynamicParams = false;

const solo = (g: Game) => g.def.players.max === 1;
const headline = (g: Game) => (g.online ? `Play ${g.name} online with friends` : `Play ${g.name} free`);
const describe = (g: Game) => `${g.pitch} Play ${g.name} free online, ${playersText(g.def)}. No app, no account. Rules, tips and answers.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = gameById((await params).id as GameId);
  const also = GAME_PAGES[g.id].also[0];
  const title = `Play ${g.name}${also ? ` (${also})` : ''} Online Free, with Rules | Card Table`;
  const description = describe(g);
  const image = { url: `/og/${g.id}.png`, width: 1200, height: 630, alt: g.name };
  return { title, description, alternates: { canonical: `/games/${g.id}` }, openGraph: { title: headline(g), description, url: `/games/${g.id}`, images: [image] }, twitter: { card: 'summary_large_image' } };
}

/** What a search engine should know about the game: only things the page itself says. */
function structured(g: Game) {
  const url = `${SERVER_URL}/games/${g.id}`;
  const { min, max } = g.def.players;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['VideoGame', 'WebApplication'],
        '@id': `${url}#game`,
        name: g.name,
        ...(GAME_PAGES[g.id].also.length > 0 && { alternateName: GAME_PAGES[g.id].also }),
        url,
        description: rulesFor(g.def)!.summary,
        image: `${SERVER_URL}/og/${g.id}.png`,
        genre: CATALOG[g.id].cat,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        gamePlatform: 'Web browser',
        playMode: solo(g) ? 'https://schema.org/SinglePlayer' : 'https://schema.org/MultiPlayer',
        numberOfPlayers: { '@type': 'QuantitativeValue', minValue: min, maxValue: max },
        inLanguage: 'en',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'INR' },
        publisher: { '@type': 'Organization', name: 'Card Table', url: SERVER_URL },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Card Table', item: SERVER_URL },
          { '@type': 'ListItem', position: 2, name: 'How to play', item: `${SERVER_URL}/how-to-play` },
          { '@type': 'ListItem', position: 3, name: g.name, item: url },
        ],
      },
    ],
  };
}

/** `/games/ID`: one game's own page, for search and for sharing: what it is, how to play, and the way in. */
export default async function GamePage({ params }: Props) {
  const g = gameById((await params).id as GameId);
  const h = rulesFor(g.def)!;
  const page = GAME_PAGES[g.id];
  const more = ALL_GAMES.filter((x) => x.id !== g.id && CATALOG[x.id].cat === CATALOG[g.id].cat);
  const where = [g.online && 'Online, each on your own phone', g.local && (solo(g) ? 'On your phone, also offline' : 'Passing one phone round'), BOT_GAMES.has(g.id) && 'Against the computer'].filter(Boolean);
  const parts: Part[] = [
    ['about', `What is ${g.name}?`],
    ['how-to-play', 'How to play'],
    ...(h.goal ? [['goal', 'Goal', true] as const] : []),
    ['on-your-turn', 'On your turn', true],
    ...(h.winning.length > 0 ? [['how-it-ends', 'How a round ends', true] as const] : []),
    ...(h.example ? [['example', 'Example round', true] as const] : []),
    ...(h.tips ? [['tips', 'Tips', true] as const] : []),
    ...(h.variations.length > 0 ? [['variations', 'House variations', true] as const] : []),
    ['questions', 'Questions'],
    ...(more.length > 0 ? [['more', 'More like this'] as const] : []),
  ];
  return (
    <div className="bt">
      <JsonLd data={structured(g)} />
      <main className="home bt-home game-page">
        <header className="gp-hero">
          <nav aria-label="Breadcrumb" className="gp-crumbs">
            <a href="/">Card Table</a>
            <a href="/how-to-play">How to play</a>
            <span aria-current="page">{g.name}</span>
          </nav>
          <img className="gp-art" src={`/games/${g.id}.webp`} alt={`${g.name} on Card Table`} width={960} height={600} fetchPriority="high" />
          <div>
            <h1>{headline(g)}</h1>
            <p className="bt-mu">
              {playersText(g.def)} · {CATALOG[g.id].cat} · No app to install
            </p>
            <p className="gp-lead">{h.summary}</p>
            {/* Opens the app with this game's sheet, where people choose how to play (Home.tsx). */}
            <a className="bt-pri gp-play" href={`/?t=${g.id}`}>
              Play game
            </a>
          </div>
        </header>
        <div className="gp-cols">
          <Contents parts={parts} />
          <div className="gp-body">
            <section id="about" className="gp-text">
              <h2>What is {g.name}?</h2>
              {page.about.map((t) => (
                <p key={t}>{t}</p>
              ))}
              <table className="gp-facts">
                <tbody>
                  {page.also.length > 0 && (
                    <tr>
                      <th scope="row">Also called</th>
                      <td>{page.also.join(', ')}</td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">Players</th>
                    <td>{playersText(g.def)}</td>
                  </tr>
                  <tr>
                    <th scope="row">Ways to play</th>
                    <td>{where.join('. ')}</td>
                  </tr>
                  <tr>
                    <th scope="row">Kind of game</th>
                    <td>
                      {CATALOG[g.id].cat}, {CATALOG[g.id].sub.toLowerCase()}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Cost</th>
                    <td>Free, with no app and no account</td>
                  </tr>
                </tbody>
              </table>
            </section>
            <section id="how-to-play" className="gp-text">
              <h2>How to play {g.name}</h2>
              <RulesBody h={h} />
            </section>
            <section id="questions" className="gp-text">
              <h2>Questions about {g.name}</h2>
              {page.faq.map(([q, a]) => (
                <div key={q}>
                  <h3>{q}</h3>
                  <p>{a}</p>
                </div>
              ))}
              {page.sources && (
                <p className="bt-mu">
                  Read more:{' '}
                  {page.sources.map(([title, url], i) => (
                    <span key={url}>
                      {i > 0 && ', '}
                      <a href={url}>{title}</a>
                    </span>
                  ))}
                </p>
              )}
            </section>
            {more.length > 0 && (
              <section id="more">
                <h2>More like this</h2>
                <GameCards games={more} />
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
