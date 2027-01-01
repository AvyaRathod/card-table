import { ALL_GAMES, type GameId } from '@cardtable/templates';
import type { Metadata } from 'next';
import { GameForm } from '../../../site/GameForm';
import { Games } from '../../../site/Games';

const title = 'Banter: party and card games on everyone’s own phone';
const description = 'Pick a game, share a code and play together, each on your own phone. Free, no ads, nothing to install.';
export const metadata: Metadata = { title, description, alternates: { canonical: '/about' }, openGraph: { title, description, url: '/about', images: ['/og/banter.jpg'] } };

const FAN: GameId[] = ['charades', 'scat', 'mafia'];
const GAMES: GameId[] = ['bluff', 'mafia', 'charades', 'judgement', 'draw-guess', 'most-likely-to', 'housie', 'who-is-it'];

export default function About() {
  return (
    <>
      <section className="hero lime band">
        <div>
          <h1>Nobody brought cards. Play anyway.</h1>
          <p className="lead">Card games and party games for the people you’re already sitting with. Everyone plays on their own phone.</p>
          <p className="actions">
            <a className="button" href="/all-games">
              Pick a game
            </a>
            <span>Free. No app, no account.</span>
          </p>
        </div>
        <div className="fan" aria-hidden="true">
          {FAN.map((id) => (
            <img key={id} src={`/games/${id}.webp`} alt="" width={960} height={600} />
          ))}
        </div>
      </section>
      <section className="band">
        <h2>At the table in under a minute</h2>
        <ol className="steps">
          <li>
            <strong>Pick a game</strong>
            Tell it how many you are, or let it roll the dice for you.
          </li>
          <li>
            <strong>Share the code</strong>
            Friends scan it or open the link. It runs in the browser.
          </li>
          <li>
            <strong>Play</strong>
            Your cards stay on your phone. The app deals and shows you how to play.
          </li>
        </ol>
      </section>
      <section className="band tint">
        <h2>Something for two, something for twenty</h2>
        <Games ids={GAMES} />
        <p>
          <a href="/all-games">See every game</a>
        </p>
      </section>
      <section className="band split" id="makers">
        <h2>Who makes Banter</h2>
        <div>
          <p>Avya, Tanya and Utkarsh went on a trip to Goa with no games. So they put together a collection to entertain any group, anywhere, and keep the conversation flowing.</p>
          <p>
            Say hello: <a href="mailto:avyarathod20@gmail.com">avyarathod20@gmail.com</a>
          </p>
        </div>
      </section>
      <section className="band split" id="ask">
        <div>
          <h2>Is your game missing?</h2>
          <p>Tell us what your family or friends play. Card games have different names and rules from one house to the next, so a line on how you play it helps us build the right one.</p>
        </div>
        <GameForm games={ALL_GAMES.map(({ id, name }) => ({ id, name }))} />
      </section>
      <section className="band dark split">
        <h2>Free for players, and it stays that way</h2>
        <div>
          <p>No ads, no coins, no betting. Playing with friends costs nothing.</p>
          <p>Banter is meant to be paid for by the places people play in. Run a cafe, a brewery or a bar?</p>
          <a className="button" href="/venues">
            See what it does for venues
          </a>
        </div>
      </section>
    </>
  );
}
