import Link from 'next/link';
import { templates } from '../table/fixtures';

export default function Home() {
  return (
    <main className="home">
      <h1>Card Table</h1>
      <p>Play on this device, no network needed.</p>
      <ul>
        {Object.entries(templates).map(([key, def]) => (
          <li key={key}>
            <Link href={`/play?t=${key}&p=${def.players.min}`}>{def.name}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
