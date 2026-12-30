'use client';
import type { CardId, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import { cardText } from './FillBlank';
import { isVisible, seatName } from './model';
import { ActionDock, ChoiceCard, PartyTop, waitingOn, PlayerChip, PlayerStrip, PromptCard, Recap, StatusLine } from './party';

/**
 * Never Have I Ever: whose turn it is and everyone's "I have" count on top; the asker picks 1 of 5 secret options; then
 * everyone taps I have / I have not (thumb dock); once all are in, everyone's answer shows until the next statement.
 */
export function NeverHaveIEver({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const t = snap.rules?.nhie;
  const [sel, setSel] = useState<CardId | null>(null);
  useEffect(() => setSel(null), [t?.step, t?.asker]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const asker = t.asker === viewer;
  const options = asker && t.step === 'pick' ? (snap.zones[`hand@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id) : [];
  const answering = t.step === 'answer' && players.includes(viewer) && !t.answered.includes(viewer);
  const send = (i: RulesIntent) => sendRules?.(i);
  /** Someone else is picking: the last question and its answers get the screen, the wait one line. */
  const watching = t.step === 'pick' && !asker && !!t.last;
  const text = (id: CardId) => cardText(def, id);

  const status =
    t.step === 'pick' ? (asker ? 'Your turn: pick one to ask everyone' : `${name(t.asker!)} ${t.asker === viewer ? 'are' : 'is'} picking a statement…`)
    : answering ? 'Have you? Answer honestly. Nobody sees until everyone answers.'
    : `Waiting for ${waitingOn(players.filter((s) => !t.answered.includes(s)), name)}…`;

  return (
    <div className={`table fb nhie${watching ? ' watching' : ''}`}>
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players (times they have)">
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={s === t.asker}
              score={t.haves[s] ?? 0}
              scoreTitle="Times they have"
              badge={s === t.asker && 'Asks'}
              done={t.step === 'answer' && t.answered.includes(s) && 'answered'}
            />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.last && t.step !== 'answer' && (
        <Recap label="Last answers">
          <p className="nhie-last-q">
            <small>{name(t.last.asker)} asked:</small> Never have I ever {text(t.last.prompt)}.
          </p>
          <div className="nhie-sides">
            {([true, false] as const).map((yes) => {
              const who = Object.keys(t.last!.answers).filter((s) => t.last!.answers[s] === yes);
              return (
                <div key={String(yes)} className={`nhie-side ${yes ? 'have' : 'havenot'}`}>
                  <strong>{yes ? 'I have (take a sip!)' : 'I have not'}</strong>
                  {watching && who.length > 0 ? (
                    <ul>
                      {who.map((s) => (
                        <li key={s}>
                          <Avatar name={name(s)} seat={s} small /> {name(s)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span>{who.length ? who.map(name).join(', ') : 'Nobody'}</span>
                  )}
                </div>
              );
            })}
          </div>
        </Recap>
      )}

      <section className="nh-stage">
        {t.step === 'answer' && t.prompt && (
          <PromptCard label="Statement" className="fb-prompt nh-prompt">
            <span className="nh-lead">Never have I ever </span>
            <span className="nh-big">{text(t.prompt)}.</span>
          </PromptCard>
        )}
        {t.step === 'pick' && !asker && !watching && (
          <div className="nh-wait" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="88" height="88">
              <path d="M22 34V14a4 4 0 0 1 8 0v16M30 30V10a4 4 0 0 1 8 0v20M38 30V13a4 4 0 0 1 8 0v23M22 34v-6a4 4 0 0 0-8 0v10c0 12 8 20 19 20s15-8 15-18V24a4 4 0 0 0-8 0" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        )}
        <StatusLine className="nh-status">
          {watching && (
            <span className="bt-pulse" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          {status}
        </StatusLine>
        {t.step === 'answer' && !answering && (
          <ul className="nh-progress" aria-label="Who has answered">
            {players.map((s) => (
              <li key={s} className={t.answered.includes(s) ? 'in' : ''}>
                {name(s)}
              </li>
            ))}
          </ul>
        )}
        {options.length > 0 && (
          <ul className="tod-options nh-options" aria-label="Statements to ask">
            {options.map((id) => (
              <li key={id}>
                <ChoiceCard picked={sel === id} onPick={() => setSel(id)}>
                  Never have I ever {text(id)}.
                </ChoiceCard>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ActionDock>
        {options.length > 0 && (
          <button type="button" className="btn primary-btn nh-ask" disabled={!sel} onClick={() => sel && send({ type: 'ask', card: sel })}>
            Ask everyone
          </button>
        )}
        {answering && (
          <>
            <button type="button" className="btn nhie-have nh-big-btn" onClick={() => send({ type: 'answer', yes: true })}>
              <span aria-hidden="true" className="nh-ico">🙋</span>
              I have
            </button>
            <button type="button" className="btn nhie-havenot nh-big-btn" onClick={() => send({ type: 'answer', yes: false })}>
              <span aria-hidden="true" className="nh-ico">🙅</span>
              I have not
            </button>
          </>
        )}
      </ActionDock>
    </div>
  );
}
