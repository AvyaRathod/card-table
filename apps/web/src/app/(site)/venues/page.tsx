import type { GameId } from '@cardtable/templates';
import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { SERVER_URL } from '../../../net/server';
import { Games } from '../../../site/Games';
import { VenueForm } from '../../../site/VenueForm';

const title = 'Game nights for cafes, breweries and bars | Banter';
const description = 'Put a code on every table. Guests scan it and play together on their own phones. No app, no equipment, free for your guests.';
export const metadata: Metadata = { title, description, alternates: { canonical: '/venues' }, openGraph: { title, description, url: '/venues', images: ['/og/banter.jpg'] } };

const GAMES: GameId[] = ['bluff', 'housie', 'trivia', 'charades', 'draw-guess', 'most-likely-to', 'judgement', 'two-truths'];

export default async function Venues() {
  const qr = await QRCode.toString(`${SERVER_URL}/?utm_source=venues_page&utm_medium=qr`, { type: 'svg', margin: 0, color: { dark: '#17302b', light: '#ffffff' } });
  return (
    <>
      <section className="hero dark band">
        <div>
          <h1>Give your quiet nights a game</h1>
          <p className="lead">Put a code on every table. Guests scan it and play together on their own phones, and order another round while they do.</p>
          <p className="actions">
            <a className="button" href="#write">
              Ask for a game night
            </a>
            <span>Free for your guests, always.</span>
          </p>
        </div>
        <a className="tent" href="/?play" aria-label="Try it: open the games">
          <span className="tent-card">
            <strong>Bored? Play something.</strong>
            <span className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
            <span>Scan, pick a game, play together</span>
          </span>
          <span className="tent-note">This one works. Scan it.</span>
        </a>
      </section>
      <section className="band">
        <h2>How a night works</h2>
        <ol className="steps">
          <li>
            <strong>We bring the table cards</strong>
            One for each table. There is nothing to buy, plug in or install.
          </li>
          <li>
            <strong>Guests scan and play</strong>
            It opens in the browser on any phone. No account, and mobile data is enough.
          </li>
          <li>
            <strong>We help run the first nights</strong>
            We come along, get the first tables going and suggest games for the crowd.
          </li>
        </ol>
      </section>
      <section className="band tint">
        <h2>Games that suit a full table</h2>
        <Games ids={GAMES} />
        <p>
          <a href="/all-games">See every game</a>
        </p>
      </section>
      <section className="band lime split">
        <h2>Our first five venues get four weeks free</h2>
        <div>
          <p>Pick your slowest evening and we’ll run a game night on it for four weeks. If it doesn’t bring people in, stop. You owe nothing.</p>
          <p>If it does, it becomes a paid plan, at a price we agree with you first. Your guests never pay.</p>
        </div>
      </section>
      <section className="band">
        <h2>Fair questions</h2>
        <dl className="faq">
          <div>
            <dt>Is it gambling?</dt>
            <dd>No. Nobody can bet or win money. Chips and points are only for keeping score.</dd>
          </div>
          <div>
            <dt>Does my staff need to learn it?</dt>
            <dd>No. Every game has a short how-to-play on the phone, and we’re there for the first nights.</dd>
          </div>
          <div>
            <dt>Is everything fit for families?</dt>
            <dd>Not everything. Some party question packs are for adults, and the table picks its own. We’ll suggest games for a family crowd.</dd>
          </div>
          <div>
            <dt>Can it carry our name?</dt>
            <dd>Not yet. Your logo and your own choice of games are what we want to build next, with our first venues.</dd>
          </div>
        </dl>
      </section>
      <section className="band tint split" id="write">
        <div>
          <h2>Ask for a game night</h2>
          <p>Tell us where you are and how to reach you. We’re starting small, with places we can visit.</p>
        </div>
        <VenueForm />
      </section>
    </>
  );
}
