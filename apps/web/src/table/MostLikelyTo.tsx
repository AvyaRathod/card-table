'use client';
import type { SeatId } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, waitingOn, PlayerChip, PlayerStrip, PlayerVote, PromptCard, Recap, Standings, StatusLine } from './party';

/** Votes per player, most first. */
const counts = (votes: Record<SeatId, SeatId>) => {
  const n: Record<SeatId, number> = {};
  for (const s of Object.values(votes)) n[s] = (n[s] ?? 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1]);
};

/**
 * Most Likely To: the prompt, then a tap on the player who fits it and Vote (one vote, never yourself). Votes stay
 * secret until all are in; then everyone sees who voted for whom, and the host moves on.
 */
export function MostLikelyTo({ snap, viewer, sendRules, hostMenu }: ScreenProps) {
  const t = snap.rules?.mlt;
  const round = snap.rules?.round ?? 1;
  const [sel, setSel] = useState<SeatId | null>(null);
  useEffect(() => setSel(null), [round]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const mine = snap.rules?.ballots?.[viewer] ?? null;
  const voted = t.voted.includes(viewer);
  const canVote = t.step === 'vote' && !!t.prompt && players.includes(viewer) && !voted;
  const left = players.filter((s) => !t.voted.includes(s)).length;
  const lastRound = round >= t.rounds;

  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'reveal' ? (host ? (lastRound ? 'Last round! Tap Finish to see who won.' : 'Tap Next prompt when everyone has seen the votes.') : 'Waiting for the host to move on…')
    : canVote ? 'Tap the player who fits best, then Vote. One vote, and not yourself.'
    : voted ? `You voted${mine ? ` for ${name(mine)}` : ''}. Waiting for ${waitingOn(players.filter((s) => !t.voted.includes(s)), name)}…`
    : `Waiting for ${left} vote${left === 1 ? '' : 's'}…`;

  return (
    <div className="table fb mlt">
      <PartyTop def={def} hostMenu={hostMenu} extra={<span className="fb-target">{t.step === 'over' ? 'Done' : `Round ${round} of ${t.rounds}`}</span>}>
        <PlayerStrip label="Players (rounds won)">
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={t.step === 'reveal' && !!t.last?.winners.includes(s)}
              score={t.scores[s] ?? 0}
              scoreTitle="Rounds won"
              done={t.step === 'vote' && t.voted.includes(s) && 'voted'}
            />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.step === 'vote' && t.prompt && <PromptCard label="Prompt">Who is most likely to {cardText(def, t.prompt)}?</PromptCard>}
      {t.step !== 'vote' && t.last && (
        <Recap label="The vote">
          <p className="nhie-last-q">
            <small>Who is most likely to</small> {cardText(def, t.last.prompt)}?
          </p>
          <strong>
            {t.last.winners.length ? `${t.last.winners.map(name).join(' & ')} ${t.last.winners.length > 1 ? 'tie' : t.last.winners[0] === viewer ? 'win' : 'wins'} the round` : 'Nobody voted'}
          </strong>
          {Object.keys(t.last.votes).length > 0 && (
            <>
              <p>{counts(t.last.votes).map(([s, n]) => `${name(s)} ${n}`).join(' · ')}</p>
              <small>
                {Object.entries(t.last.votes)
                  .map(([a, b]) => `${name(a)} → ${name(b)}`)
                  .join(' · ')}
              </small>
            </>
          )}
        </Recap>
      )}
      <StatusLine>{status}</StatusLine>

      {canVote && <PlayerVote players={players.filter((s) => s !== viewer)} verb="Pick" mine={sel} name={name} onPick={setSel} />}
      {(canVote || (host && t.step === 'reveal')) && (
        <ActionDock>
          {canVote ? (
            <button type="button" className="btn primary-btn" disabled={!sel} onClick={() => sel && sendRules?.({ type: 'target', seat: sel })}>
              {sel ? `Vote for ${name(sel)}` : 'Vote'}
            </button>
          ) : (
            <button type="button" className="btn primary-btn" onClick={() => sendRules?.({ type: 'done' })}>
              {lastRound ? 'Finish' : 'Next prompt'}
            </button>
          )}
        </ActionDock>
      )}
    </div>
  );
}

/** Rounds won, best first, for the game-over box. */
export function MostLikelyToStandings({ snap, viewer }: ResultProps) {
  // Players still at the table (a removed player's seat has no name left to show).
  const scores = Object.entries(snap.rules?.mlt?.scores ?? {})
    .filter(([s]) => snap.seats.some((x) => x.id === s))
    .sort((a, b) => b[1] - a[1]);
  return <Standings ranked rows={scores.map(([s, n]) => [s, seatName(snap, viewer, s), n])} />;
}
