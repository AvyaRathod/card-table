'use client';
import type { GameDef } from '@cardtable/schema';
import { type HowToPlay, gameOfDef, rulesFor } from '@cardtable/templates';
import { useEffect, useRef } from 'react';
import { track } from '../analytics';
import { backdrop } from './backdrop';

/** The full how-to-play text for one game, in reading order. */
export function RulesBody({ h }: { h: HowToPlay }) {
  return (
    <div className="rules-body">
      {h.goal && (
        <section>
          <h3>Goal</h3>
          <p>{h.goal}</p>
        </section>
      )}
      {h.onScreen.length > 0 && (
        <section>
          <h3>What you see</h3>
          <ul>
            {h.onScreen.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>On your turn</h3>
        <ol>
          {h.onYourTurn.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      </section>
      {h.winning.length > 0 && (
        <section>
          <h3>How a round ends</h3>
          <ul>
            {h.winning.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      {h.example && (
        <section>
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
        <section>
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
        <section>
          <h3>Tips</h3>
          <ul>
            {h.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
      {h.variations.length > 0 && (
        <section>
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

/** Bottom sheet with a game's rules. Closes on the button, Escape, or a tap outside. */
export function RulesSheet({ def, onClose }: { def: Pick<GameDef, 'id' | 'name' | 'notes'>; onClose: () => void }) {
  const h = rulesFor(def);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => track('rules_viewed', { game_id: gameOfDef(def.id)?.id ?? 'custom' }), [def.id]);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`How to play ${def.name}`}>
        <header className="sheet-head">
          <h2>How to play {def.name}</h2>
          <button ref={close} type="button" className="btn" onClick={onClose}>
            Done
          </button>
        </header>
        {h ? <RulesBody h={h} /> : <p>No written rules for this game. Play the way your group agrees.</p>}
      </div>
    </div>
  );
}
