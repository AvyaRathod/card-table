import type { HowToPlay } from '@cardtable/templates';

/** The full how-to-play text for one game, in reading order. Its own file, not 'use client': the public pages send it as plain HTML. */
export function RulesBody({ h }: { h: HowToPlay }) {
  return (
    <div className="rules-body">
      {h.goal && (
        <section id="goal">
          <h3>Goal</h3>
          <p>{h.goal}</p>
        </section>
      )}
      {h.onScreen.length > 0 && (
        <section id="what-you-see">
          <h3>What you see</h3>
          <ul>
            {h.onScreen.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      <section id="on-your-turn">
        <h3>On your turn</h3>
        <ol>
          {h.onYourTurn.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      </section>
      {h.winning.length > 0 && (
        <section id="how-it-ends">
          <h3>How a round ends</h3>
          <ul>
            {h.winning.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      {h.example && (
        <section id="example">
          <h3>Example round</h3>
          <ol>
            {h.example.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </section>
      )}
      <section className="app-checks">
        <h3>What the app does</h3>
        <p>{h.appChecks}</p>
      </section>
      {h.glossary && (
        <section id="words">
          <h3>Words</h3>
          <dl>
            {h.glossary.map(([term, meaning]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {h.tips && (
        <section id="tips">
          <h3>Tips</h3>
          <ul>
            {h.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      {h.variations.length > 0 && (
        <section id="variations">
          <h3>House variations</h3>
          <ul>
            {h.variations.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
