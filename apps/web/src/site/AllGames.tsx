'use client';
import { type ReactNode, useState } from 'react';
import { plain } from './GameForm';

type Item = { id: string; category: string; names: readonly string[]; cover: ReactNode };

/** Every game under its category, with a search and a category filter. The covers come ready-made, so the game rules stay out of this page's script. */
export function AllGames({ games, categories }: { games: readonly Item[]; categories: readonly string[] }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const typed = plain(query);
  const shown = games.filter((g) => (category === 'All' || g.category === category) && g.names.some((n) => plain(n).includes(typed)));
  return (
    <>
      <div className="find">
        {/* A search looks in every category, and picking a category ends the search: "nothing found" is then always true. */}
        <input type="search" aria-label="Search games" placeholder="Search games" autoComplete="off" value={query} onChange={(e) => (setQuery(e.target.value), setCategory('All'))} />
        <div className="chips" role="group" aria-label="Category">
          {['All', ...categories].map((c) => (
            <button key={c} type="button" aria-pressed={c === category} onClick={() => (setCategory(c), setQuery(''))}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div role="status">
        {shown.length === 0 && (
          <p>
            No game called “{query.trim()}” here yet. <a href={`/about?ask=${encodeURIComponent(query.trim())}#ask`}>Ask us for it</a>
          </p>
        )}
      </div>
      {categories.map((c) => {
        const own = shown.filter((g) => g.category === c);
        return (
          own.length > 0 && (
            <section key={c} className="group">
              <h2>{c}</h2>
              <ul className="covers">
                {own.map((g) => (
                  <li key={g.id}>{g.cover}</li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}
