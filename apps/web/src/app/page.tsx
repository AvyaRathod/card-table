import { rulesFor, templates } from '@cardtable/templates';
import Link from 'next/link';

export default function Home() {
  return (
    <main className="home">
      <h1>Card Table</h1>
      <p className="lead">Play cards with friends at the same table, each on your own phone.</p>
      <div className="home-actions">
        <Link href="/create" className="primary">
          Host a game
        </Link>
        <Link href="/join" className="secondary">
          Join with a code
        </Link>
      </div>
      <h2>Practise on this phone</h2>
      <p className="muted">No internet needed. In games for 3 or more, pass the phone around.</p>
      <ul className="game-list">
        {templates.map((def) => (
          <li key={def.id}>
            <Link href={`/play?t=${def.id}&p=${def.players.min}`}>
              <strong>{def.name}</strong>
              <span>{rulesFor(def)?.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
