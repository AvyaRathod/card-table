'use client';
import type { SeatId } from '@cardtable/schema';
import type { ResultProps, ScreenProps } from '../games/registry';
import { HOTSEAT_SECONDS } from '@cardtable/rules';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, waitingOn, PlayerChip, PlayerStrip, PromptCard, Recap, Standings, StatusLine, twoChoices } from './party';
import { Countdown } from './Rounds';

/**
 * Hot Seat (hotseat pattern): the question and its two choices; the hot seat taps their pick, everyone else taps their
 * guess (thumb dock), all secret; then the pick, who guessed right, and the hot seat (or host) taps Next.
 */
export function HotSeat({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.hotseat;
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const hot = t.seat === viewer;
  const send = sendRules ?? (() => {});
  const mine = snap.rules?.choices?.[viewer];
  const choices = t.prompt ? twoChoices(cardText(def, t.prompt)) : null;
  const hotName = t.seat ? name(t.seat) : '';

  const last = t.last;
  const lastChoices = last ? twoChoices(cardText(def, last.prompt)) : null;

  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'reveal' ? last?.pick === null ? `Time ran out before ${hot ? 'you' : hotName} picked.${hot ? ' Tap Next.' : ''}`
      : (hot ? 'Explain your pick! Then tap Next.' : `${hotName} explains… then moves on.`)
    : !playing ? `${hotName} is in the hot seat. Everyone is answering…`
    : mine !== undefined ? `${hot ? 'You picked' : 'You guessed'} “${choices?.[mine ? 0 : 1]}”. Waiting for ${waitingOn(players.filter((s) => !t.answered.includes(s)), name)}…`
    : hot ? 'You’re in the hot seat! Tap your honest answer. Everyone else is guessing it.'
    : `What would ${hotName} pick? Tap your guess.`;

  return (
    <div className="table fb nhie hotseat">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players (right guesses)">
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={s === t.seat}
              score={t.scores[s] ?? 0}
              scoreTitle="Right guesses"
              badge={s === t.seat && t.step !== 'over' && 'Hot seat'}
              done={t.step === 'answer' && t.answered.includes(s) && 'answered'}
            />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.step === 'answer' && turnAt !== null && <Countdown deadline={turnAt} seconds={HOTSEAT_SECONDS} label={(n) => `${n}s left`} />}
      {t.step === 'answer' && choices && (
        <PromptCard label="Question">
          <small>{hot ? 'Would you rather…' : `Would ${hotName} rather…`}</small> {choices[0]}, or {choices[1]}?
        </PromptCard>
      )}
      <StatusLine>{status}</StatusLine>

      {last && lastChoices && t.step !== 'answer' && (
        <Recap label="The reveal">
          <p className="nhie-last-q">
            <small>{name(last.seat)} would rather:</small> {last.pick === null ? 'didn’t pick in time' : lastChoices[last.pick ? 0 : 1]}
          </p>
          <div className="nhie-sides">
            {([true, false] as const).map((first) => {
              const who = Object.keys(last.guesses).filter((s) => last.guesses[s] === first);
              return (
                <div key={String(first)} className={`nhie-side ${first ? 'have' : 'havenot'}`}>
                  <strong>
                    {lastChoices[first ? 0 : 1]}
                    {last.pick === first && ' ✓'}
                  </strong>
                  <span>{who.length ? who.map(name).join(', ') : 'Nobody'} guessed this</span>
                </div>
              );
            })}
          </div>
        </Recap>
      )}

      <ActionDock>
        {t.step === 'answer' &&
          playing &&
          mine === undefined &&
          choices?.map((c, i) => (
            <button key={c} type="button" className={`btn ${i ? 'nhie-havenot' : 'nhie-have'}`} onClick={() => send({ type: 'answer', yes: i === 0 })}>
              {c}
            </button>
          ))}
        {t.step === 'reveal' && (hot || host) && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {hot ? 'Next' : `Next (for ${hotName})`}
          </button>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: right guesses, best first (players still at the table). */
export function HotSeatStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.hotseat?.scores ?? {};
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
