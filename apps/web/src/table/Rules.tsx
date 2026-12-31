'use client';
import { useDismiss } from '../dismiss';
import type { GameDef } from '@cardtable/schema';
import { gameOfDef, rulesFor } from '@cardtable/templates';
import { useEffect, useRef } from 'react';
import { track } from '../analytics';
import { backdrop } from './backdrop';
import { RulesBody } from './RulesBody';

/** Bottom sheet with a game's rules. Closes on the button, Escape, or a tap outside. */
export function RulesSheet({ def, onClose }: { def: Pick<GameDef, 'id' | 'name' | 'notes'>; onClose: () => void }) {
  const h = rulesFor(def);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => track('rules_viewed', { game_id: gameOfDef(def.id)?.id ?? 'custom' }), [def.id]);
  useEffect(() => close.current?.focus(), []);
  useDismiss(onClose);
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
