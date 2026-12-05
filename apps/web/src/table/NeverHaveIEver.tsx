'use client';
import type { CardId, GameDef, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import { cardText } from './FillBlank';
import { isVisible, seatName } from './model';
import { RulesSheet } from './Rules';

/** Never Have I Ever (the nhie pattern) gets this screen instead of the card table. */
export const isNhie = (def: GameDef) => typeof def.turn === 'object' && def.turn.pattern === 'nhie';

/**
 * Never Have I Ever: whose turn it is and everyone's "I have" count on top; the asker picks 1 of 5 secret options; then
 * everyone taps I have / I have not (thumb dock); once all are in, everyone's answer shows until the next statement.
 */
export function NeverHaveIEver({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const t = snap.rules?.nhie;
  const [rules, setRules] = useState(false);
  const [sel, setSel] = useState<CardId | null>(null);
  useEffect(() => setSel(null), [t?.step, t?.asker]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const asker = t.asker === viewer;
  const options = asker && t.step === 'pick' ? (snap.zones[`hand@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id) : [];
  const answering = t.step === 'answer' && players.includes(viewer) && !t.answered.includes(viewer);
  const waiting = players.filter((s) => !t.answered.includes(s)).length;
  const send = (i: RulesIntent) => sendRules?.(i);
  const text = (id: CardId) => cardText(def, id);

  const status =
    t.step === 'pick' ? (asker ? 'Your turn: pick one to ask everyone' : `${name(t.asker!)} ${t.asker === viewer ? 'are' : 'is'} picking a statement…`)
    : answering ? 'Have you? Answer honestly. Nobody sees until everyone answers.'
    : `Waiting for ${waiting} more answer${waiting === 1 ? '' : 's'}…`;

  return (
    <div className="table fb nhie">
      <header className="fb-top">
        <ul className="fb-scores" aria-label="Players (times they have)">
          {players.map((s) => (
            <li key={s} className={`${s === viewer ? 'me' : ''}${s === t.asker ? ' judge' : ''}`}>
              <span className="fb-name">{name(s)}</span> <strong title="Times they have">{t.haves[s] ?? 0}</strong>
              {s === t.asker && <span className="badge">Asks</span>}
              {t.step === 'answer' && t.answered.includes(s) && (
                <span className="fb-done" aria-label="answered">
                  ✓
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="guide-buttons">
          <button type="button" className="btn icon-btn rules-btn" onClick={() => setRules(true)} aria-haspopup="dialog" aria-label="Rules" title="How to play">
            ?
          </button>
          {hostMenu}
        </div>
      </header>

      {t.step === 'answer' && t.prompt && (
        <section className="fb-card fb-prompt" aria-label="Statement">
          Never have I ever {text(t.prompt)}.
        </section>
      )}
      <p className="fb-status" aria-live="polite">
        {status}
      </p>

      {options.length > 0 && (
        <ul className="tod-options" aria-label="Statements to ask">
          {options.map((id) => (
            <li key={id}>
              <button type="button" className={`fb-card fb-answer${sel === id ? ' picked' : ''}`} aria-pressed={sel === id} onClick={() => setSel(id)}>
                Never have I ever {text(id)}.
              </button>
            </li>
          ))}
        </ul>
      )}

      {t.last && (
        <section className="nhie-last" aria-label="Last answers">
          <p className="nhie-last-q">
            <small>{name(t.last.asker)} asked:</small> Never have I ever {text(t.last.prompt)}.
          </p>
          <div className="nhie-sides">
            {([true, false] as const).map((yes) => {
              const who = Object.keys(t.last!.answers).filter((s) => t.last!.answers[s] === yes);
              return (
                <div key={String(yes)} className={`nhie-side ${yes ? 'have' : 'havenot'}`}>
                  <strong>{yes ? 'I have (take a sip!)' : 'I have not'}</strong>
                  <span>{who.length ? who.map(name).join(', ') : 'Nobody'}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="thumb">
        {options.length > 0 && (
          <button type="button" className="btn primary-btn" disabled={!sel} onClick={() => sel && send({ type: 'ask', card: sel })}>
            Ask everyone
          </button>
        )}
        {answering && (
          <>
            <button type="button" className="btn nhie-have" onClick={() => send({ type: 'answer', yes: true })}>
              I have
            </button>
            <button type="button" className="btn nhie-havenot" onClick={() => send({ type: 'answer', yes: false })}>
              I have not
            </button>
          </>
        )}
      </div>
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
    </div>
  );
}
