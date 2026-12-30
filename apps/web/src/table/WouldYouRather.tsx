'use client';
import type { CardId, SeatId } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import type { ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { isVisible, seatName } from './model';
import { ActionDock, ChoiceCard, PartyTop, waitingOn, PlayerChip, PlayerStrip, PromptCard, Recap, StatusLine, twoChoices } from './party';

/**
 * Would You Rather, on the nhie rules (Never Have I Ever's flow): the asker picks 1 of 5 secret questions; everyone taps
 * one of the two choices (thumb dock; `yes` = the first); once all are in, everyone's pick shows until the next question.
 */
export function WouldYouRather({ snap, viewer, sendRules, hostMenu }: ScreenProps) {
  const t = snap.rules?.nhie;
  const [sel, setSel] = useState<CardId | null>(null);
  useEffect(() => setSel(null), [t?.step, t?.asker]);
  const [mine, setMine] = useState<boolean | null>(null);
  useEffect(() => setMine(null), [t?.step, t?.prompt]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const asker = t.asker === viewer;
  const options = asker && t.step === 'pick' ? (snap.zones[`hand@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id) : [];
  const playing = t.step === 'answer' && players.includes(viewer);
  const answering = playing && !t.answered.includes(viewer);
  const choices = (id: CardId) => twoChoices(cardText(def, id));
  const question = (id: CardId) => {
    const [a, b] = choices(id);
    return `Would you rather ${a}, or ${b}?`;
  };

  const status =
    t.step === 'pick' ? (asker ? 'Your turn: pick one to ask everyone' : `${name(t.asker!)} is picking a question…`)
    : answering ? 'Which would you rather? Nobody sees until everyone picks.'
    : `${playing ? 'Picked (tap the other to change). ' : ''}Waiting for ${waitingOn(players.filter((s) => !t.answered.includes(s)), name)}…`;

  return (
    <div className="table fb nhie wyr">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players">
          {players.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={s === t.asker} badge={s === t.asker && 'Asks'} done={t.step === 'answer' && t.answered.includes(s) && 'picked'} />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.step === 'answer' && t.prompt && <PromptCard label="Question">{question(t.prompt)}</PromptCard>}
      <StatusLine>{status}</StatusLine>

      {options.length > 0 && (
        <ul className="tod-options" aria-label="Questions to ask">
          {options.map((id) => (
            <li key={id}>
              <ChoiceCard picked={sel === id} onPick={() => setSel(id)}>
                {question(id)}
              </ChoiceCard>
            </li>
          ))}
        </ul>
      )}

      {t.last && (
        <Recap label="Last picks">
          <p className="nhie-last-q">
            <small>{name(t.last.asker)} asked:</small> {question(t.last.prompt)}
          </p>
          <div className="nhie-sides">
            {([true, false] as const).map((first) => {
              const who = Object.keys(t.last!.answers).filter((s) => t.last!.answers[s] === first);
              return (
                <div key={String(first)} className={`nhie-side ${first ? 'have' : 'havenot'}`}>
                  <strong>{choices(t.last!.prompt)[first ? 0 : 1]}</strong>
                  <span>{who.length ? who.map(name).join(', ') : 'Nobody'}</span>
                </div>
              );
            })}
          </div>
        </Recap>
      )}

      <ActionDock>
        {options.length > 0 && (
          <button type="button" className="btn primary-btn" disabled={!sel} onClick={() => sel && sendRules?.({ type: 'ask', card: sel })}>
            Ask everyone
          </button>
        )}
        {playing &&
          choices(t.prompt!).map((c, i) => (
            <button key={c} type="button" className={`btn ${i ? 'nhie-havenot' : 'nhie-have'}${mine === (i === 0) ? ' picked' : ''}`} aria-pressed={mine === (i === 0)} onClick={() => (setMine(i === 0), sendRules?.({ type: 'answer', yes: i === 0 }))}>
              {c}
            </button>
          ))}
      </ActionDock>
    </div>
  );
}
