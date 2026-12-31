import { ALL_GAMES, type GameId, gameById, rulesFor } from '@cardtable/templates';
import type { Metadata } from 'next';
import { BOT_GAMES } from '../../../../bots';
import { CATALOG, playersText } from '../../../../home/catalog';
import { SERVER_URL } from '../../../../net/ws';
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
  return (
    <div className="bt">
      <JsonLd data={structured(g)} />
      <main className="home bt-home game-page">
        <nav aria-label="Breadcrumb" className="game-page-crumbs">
          <a href="/" className="back-link">
            ← All games
          </a>
          <a href="/how-to-play" className="back-link">
            How to play
          </a>
        </nav>
        <img className="game-art game-img" src={`/games/${g.id}.webp`} alt={`${g.name} on Card Table`} width={960} height={600} fetchPriority="high" />
        <h1>{headline(g)}</h1>
        <p className="bt-mu">
          {playersText(g.def)} · {CATALOG[g.id].cat} · No app to install
        </p>
        <p>{h.summary}</p>
        <div className="game-page-play">
          {g.online && (
            <a className="bt-pri" href={`/create?t=${g.id}`}>
              Play online with friends
            </a>
          )}
          {g.local && (
            <a className={g.online ? 'bt-sec' : 'bt-pri'} href={`/play?t=${g.id}`}>
              {solo(g) ? 'Play now' : 'Play on one phone'}
            </a>
          )}
          {BOT_GAMES.has(g.id) && (
            <a className="bt-sec" href={`/play?t=${g.id}&vs=bot`}>
              Play against the computer
            </a>
          )}
        </div>
        <h2>What is {g.name}?</h2>
        {page.about.map((t) => (
          <p key={t}>{t}</p>
        ))}
        <table className="game-page-facts">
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
        <h2>How to play {g.name}</h2>
        <RulesBody h={h} />
        <h2>Questions about {g.name}</h2>
        {page.faq.map(([q, a]) => (
          <section key={q}>
            <h3>{q}</h3>
            <p>{a}</p>
          </section>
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
        {more.length > 0 && (
          <>
            <h2>More like this</h2>
            <ul className="game-page-more">
              {more.map((x) => (
                <li key={x.id}>
                  <a href={`/games/${x.id}`}>{x.name}</a> <span className="bt-mu">{x.pitch}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
