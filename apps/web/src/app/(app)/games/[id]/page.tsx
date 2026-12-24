import { ALL_GAMES, type GameId, gameById, rulesFor } from '@cardtable/templates';
import type { Metadata } from 'next';
import { CATALOG, playersText } from '../../../../home/catalog';
import { GameArt } from '../../../../home/Home';
import { RulesBody } from '../../../../table/Rules';

type Props = { params: Promise<{ id: string }> };

export const generateStaticParams = () => ALL_GAMES.map((g) => ({ id: g.id }));
export const dynamicParams = false;

const headline = (g: { name: string; online: boolean }) => (g.online ? `Play ${g.name} online with friends` : `Play ${g.name} free`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = gameById((await params).id as GameId);
  const title = `${headline(g)}: rules and how to play | Card Table`;
  const description = `${g.pitch} ${playersText(g.def)}. ${rulesFor(g.def)!.summary}`;
  const image = { url: `/og/${g.id}.png`, width: 1200, height: 630, alt: g.name };
  return { title, description, alternates: { canonical: `/games/${g.id}` }, openGraph: { title: headline(g), description, url: `/games/${g.id}`, images: [image] }, twitter: { card: 'summary_large_image' } };
}

/** `/games/ID`: one game's own page, for search and for sharing: what it is, how to play, and the way in. */
export default async function GamePage({ params }: Props) {
  const g = gameById((await params).id as GameId);
  const h = rulesFor(g.def)!;
  const more = ALL_GAMES.filter((x) => x.id !== g.id && CATALOG[x.id].cat === CATALOG[g.id].cat);
  return (
    <div className="bt">
      <main className="home bt-home game-page">
        <a href="/" className="back-link">
          ← All games
        </a>
        <GameArt id={g.id} />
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
              {g.def.players.max > 1 ? 'Play on one phone' : 'Play now'}
            </a>
          )}
        </div>
        <h2>How to play {g.name}</h2>
        <RulesBody h={h} />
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
