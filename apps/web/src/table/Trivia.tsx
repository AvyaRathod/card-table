'use client';
import type { CardId, SeatId } from '@cardtable/schema';
import { triviaRight } from '@cardtable/rules';
import { useEffect, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, waitingOn, PlayerChip, PromptCard, Recap, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

/**
 * Team Trivia (trivia pattern): the question and its four answers (one tap, final, secret); then the right answer and
 * who picked what; the host moves on.
 */
export function Trivia({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.trivia;
  const [mine, setMine] = useState<number | null>(null);
  useEffect(() => setMine(null), [t?.turn]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const send = sendRules ?? (() => {});
  const answered = t.answered.includes(viewer);
  const waiting = players.filter((s) => !t.answered.includes(s)).length;
  const lastQuestion = t.turn >= t.rounds;

  /** The question and its answers in the order every phone shows them (the right one at triviaRight). */
  const card = (id: CardId) => {
    const [q = '', ...answers] = cardText(def, id).split('|');
    const r = triviaRight(id);
    const shown: string[] = [];
    answers.slice(0, 4).forEach((a, k) => (shown[(k + r) % 4] = a));
    return { q, shown };
  };

  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'reveal' ? (host ? `Tap ${lastQuestion ? 'Finish' : 'Next question'} when everyone has seen the answer.` : 'The host moves on…')
    : !playing ? `Everyone is answering… ${waiting} still thinking.`
    : answered ? `Locked in. Waiting for ${waitingOn(players.filter((s) => !t.answered.includes(s)), name)}…`
    : 'Tap your answer. One try, and nobody sees it until everyone is in.';

  const now = t.step === 'answer' && t.prompt ? card(t.prompt) : null;
  const last = t.last;
  const then = last ? card(last.prompt) : null;

  return (
    <div className="table fb trivia">
      <PartyTop def={def} hostMenu={hostMenu}>
        <ul className="fb-scores" aria-label="Players (right answers)">
          {players.map((s) => (
            <PlayerChip key={s} name={name(s)} me={s === viewer} score={t.scores[s] ?? 0} scoreTitle="Right answers" done={t.step === 'answer' && t.answered.includes(s) && 'answered'} />
          ))}
        </ul>
      </PartyTop>

      {t.step === 'answer' && turnAt !== null && <Countdown deadline={turnAt} seconds={t.seconds} label={(n) => `${n}s left`} />}
      {now && (
        <PromptCard label="Question">
          <small>
            Question {t.turn} of {t.rounds}
          </small>{' '}
          {now.q}
        </PromptCard>
      )}
      <StatusLine>{status}</StatusLine>

      {last && then && t.step !== 'answer' && (
        <Recap label="The answer">
          <p className="nhie-last-q">{then.q}</p>
          <ul className="tt-reveal">
            {then.shown.map((a, i) => {
              const who = Object.keys(last.picks).filter((s) => last.picks[s] === i);
              return (
                <li key={i} className={i === last.right ? 'tt-lie' : ''}>
                  <strong>
                    {a}
                    {i === last.right && ' ✓'}
                  </strong>
                  {who.length > 0 && <span>{who.map(name).join(', ')}</span>}
                </li>
              );
            })}
          </ul>
        </Recap>
      )}

      <ActionDock>
        {now &&
          playing &&
          now.shown.map((a, i) => (
            <button
              key={i}
              type="button"
              className={`btn trivia-choice${mine === i ? ' picked' : ''}`}
              disabled={answered}
              aria-pressed={mine === i}
              onClick={() => {
                setMine(i);
                send({ type: 'pick', group: i });
              }}
            >
              {a}
            </button>
          ))}
        {t.step === 'reveal' && host && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {lastQuestion ? 'Finish' : 'Next question'}
          </button>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: right answers, best first (players still at the table). */
export function TriviaStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.trivia?.scores ?? {};
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
