import { templates } from '@cardtable/templates';
import Link from 'next/link';

export default function Home() {
  return (
    <main className="home">
      <h1>Card Table</h1>
      <p>
        <Link href="/create" className="primary">
          Create a room
        </Link>{' '}
        <Link href="/join" className="primary">
          Join with a code
        </Link>
      </p>
      <h2>Play on this device</h2>
      <p>No network needed.</p>
      <ul>
        {templates.map((def) => (
          <li key={def.id}>
            <Link href={`/play?t=${def.id}&p=${def.players.min}`}>{def.name}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
