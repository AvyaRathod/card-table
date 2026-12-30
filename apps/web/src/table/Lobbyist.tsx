'use client';
import { DEAD_SECONDS, VOTE_SECONDS, tally } from '@cardtable/rules';
import type { SeatId } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';
import { Flash, Ring, VoteGrid } from './Stage';

const side = (yes: boolean | undefined) => (yes ? 'YES' : 'NO');
/** Ink on the ballot: green YES, red NO (`data-side`), blue for the rest. */
const Stamp = ({ yes, children }: { yes?: boolean; children: ReactNode }) => (
  <b className="lob-stamp" data-side={yes === undefined ? undefined : side(yes)}>
    {children}
  </b>
);

/**
 * The Lobbyist: answer yes or no in secret, argue the side your phone gives you, vote for who was arguing against their
 * own answer, then the reveal. The Lobbyist's debate screen has the same lines in the same places as everyone else's.
 */
export function Lobbyist({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.lobbyist;
  const [sel, setSel] = useState<SeatId | null>(null);
  useEffect(() => setSel(null), [t?.turn]);
  if (!t) return null;
  const round = snap.rules!.round;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const mine = snap.rules!.choices?.[viewer];
  const argue = snap.rules!.sides?.[viewer];
  const ballot = snap.rules!.ballots?.[viewer];
  const isIn = (done: SeatId[], what: string) => `${done.length} of ${players.length} ${what} in`;
  const question = t.prompt && <h2 className="lob-q">{cardText(snap.def, t.prompt)}</h2>;
  const clock = (seconds: number, label: (n: number) => string) => <Countdown key={`${t.turn}:${t.step}`} deadline={turnAt} seconds={seconds} label={label} />;
  const who = (done: SeatId[], what: string) => (
    <ul className="fb-scores lob-who" aria-label={`Who has ${what}`}>
      {players.map((s) => (
        <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} done={done.includes(s) && what} />
      ))}
    </ul>
  );
  const next = (label: string) => (
    <button type="button" className="btn primary-btn" onClick={() => sendRules?.({ type: 'done' })}>
      {label}
    </button>
  );

  let body: ReactNode = null;
  let dock: ReactNode = null;
  if (t.step === 'answer') {
    const can = playing && mine === undefined && !!t.prompt;
    body = (
      <>
        <section className="lob-ballot" aria-label="The question">
          {question}
          {mine !== undefined && <Stamp>Sealed</Stamp>}
        </section>
        <StatusLine>{can ? 'Answer Yes or No honestly. It stays secret until the reveal.' : `${mine === undefined ? '' : `You answered ${side(mine)}. `}${isIn(t.answered, 'answers')}`}</StatusLine>
        {clock(VOTE_SECONDS, (n) => `${n}s to answer`)}
        {who(t.answered, 'answered')}
      </>
    );
    dock = can && [true, false].map((yes) => (
      <button key={String(yes)} type="button" className="btn lob-box" data-side={side(yes)} onClick={() => sendRules?.({ type: 'answer', yes })}>
        {yes ? 'Yes' : 'No'}
      </button>
    ));
  } else if (t.step === 'talk') {
    body = (
      <>
        <div className="lob-ballot">
          {question}
          {/* Same four short lines for everyone, none long enough to wrap, so a glance at a neighbour's phone gives nothing away. */}
          <section className="lob-side" aria-label="Your side">
            <span>{argue === undefined ? 'You have no side' : argue === mine ? 'You’re not the Lobbyist' : 'You’re the Lobbyist'}</span>
            <strong>{argue === undefined ? 'Just listen' : <>Argue for <Stamp yes={argue}>{side(argue)}</Stamp></>}</strong>
            <span>{argue === undefined ? 'You didn’t answer' : `You answered ${side(mine)}`}</span>
            <span>{argue === undefined ? 'You still vote' : argue === mine ? 'Stick to your answer' : 'Don’t get caught'}</span>
          </section>
        </div>
        <Ring key={t.turn} until={turnAt} seconds={t.seconds} />
        <StatusLine>Talk it out loud. One of you is arguing against their own answer.{host && ' Done early? Start the vote.'}</StatusLine>
      </>
    );
    dock = host && next('Start the vote');
  } else if (t.step === 'vote') {
    const can = playing && ballot === undefined;
    body = (
      <>
        <h2>Who is the Lobbyist?</h2>
        <StatusLine>{can ? 'Mark one name. The Lobbyist votes too.' : `${ballot ? `You voted for ${name(ballot)}. ` : ''}${isIn(t.voted, 'votes')}`}</StatusLine>
        {clock(VOTE_SECONDS, (n) => `${n}s to vote`)}
        {can ? <VoteGrid players={players.filter((s) => s !== viewer)} verb="Pick" mine={sel} name={name} onPick={setSel} /> : who(t.voted, 'voted')}
      </>
    );
    dock = can && (
      <button type="button" className="btn primary-btn" disabled={!sel} onClick={() => sel && sendRules?.({ type: 'target', seat: sel })}>
        {sel ? `Vote for ${name(sel)}` : 'Vote'}
      </button>
    );
  } else if (t.step === 'dead') {
    const all = players.every((s) => t.answered.includes(s)) ? 'Everyone' : 'Everyone who answered';
    body = (
      <>
        <h2>{t.dead === 'left' ? 'The Lobbyist left the game' : t.dead === 'none' ? 'Nobody answered in time' : `${all} said ${side(t.dead === 'yes')}`}</h2>
        <section className="lob-ballot" aria-label="The question">
          {question}
          <Stamp>Void</Stamp>
        </section>
        <StatusLine>
          {(t.dead === 'yes' || t.dead === 'no') && 'There’s nobody to argue against. '}This question doesn’t count.{t.dead === 'none' && (host ? ' Tap New question when you’re all here.' : ' Waiting for the host…')}
        </StatusLine>
        {t.dead !== 'none' && clock(DEAD_SECONDS, (n) => `New question in ${n}s`)}
      </>
    );
    dock = host && next('New question');
  } else if (t.last) {
    const { seat, caught, answers, votes, points, prompt } = t.last;
    const got = Object.values(votes).filter((v) => v === seat).length;
    const count = got === 1 ? '1 vote' : `${got || 'No'} votes`;
    const lastRound = round >= t.rounds;
    // Someone who has left since keeps their line only if they were the Lobbyist.
    const rows = players.includes(seat) ? players : [seat, ...players];
    body = (
      <>
        <Flash key={t.turn} title="The Lobbyist was…" />
        <section className="lob-ballot lob-reveal" aria-label="The Lobbyist’s ballot">
          <h2>{seat === viewer ? 'You were the Lobbyist' : `${name(seat)} was the Lobbyist`}</h2>
          <p>{cardText(snap.def, prompt)}</p>
          <dl>
            <div>
              <dt>Answered</dt>
              <dd>
                <s data-side={side(answers[seat])}>{side(answers[seat])}</s>
              </dd>
            </div>
            <div>
              <dt>Argued</dt>
              <dd>
                <Stamp yes={!answers[seat]}>{side(!answers[seat])}</Stamp>
              </dd>
            </div>
          </dl>
          <p className="lob-result">
            <Stamp>{caught ? 'Caught' : 'Got away'}</Stamp>
            <small>{!caught && got > 0 && tally(votes).includes(seat) ? `Tied on ${count}` : count}</small>
          </p>
        </section>
        <ul className="lob-rows" aria-label="Answers, votes and points">
          {rows.map((s) => (
            <li key={s}>
              <strong className="lob-name">{name(s)}</strong>
              <span>
                {answers[s] === undefined ? 'No answer' : `Answered ${side(answers[s])}`}
                {' · '}
                {votes[s] ? `Voted for ${votes[s] === viewer ? 'you' : name(votes[s])}` : 'No vote'}
              </span>
              <span className="lob-points">
                <strong>{points[s] ? `+${points[s]}` : 0}</strong>
                <small>{t.scores[s] ?? 0} total</small>
              </span>
            </li>
          ))}
        </ul>
        {t.step === 'reveal' && <StatusLine>{host ? (lastRound ? 'That was the last round' : 'Go on when everyone has looked') : 'Waiting for the host to go on'}</StatusLine>}
      </>
    );
    dock = host && t.step === 'reveal' && next(lastRound ? 'Finish' : 'Next question');
  }

  return (
    <div className="table fb stage lobbyist">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <span className="st-round">
          Round {round} of {t.rounds}
        </span>
      </PartyTop>
      <div className="st-body">{body}</div>
      {dock && <ActionDock>{dock}</ActionDock>}
    </div>
  );
}

/** Points, best first, for the game-over box; and why, when the game stopped early. */
export function LobbyistStandings({ snap, viewer }: ResultProps) {
  const t = snap.rules?.lobbyist;
  if (!t) return null;
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, seatName(snap, viewer, s.id), t.scores[s.id] ?? 0] as const)
    .sort((a, b) => b[2] - a[2]);
  return (
    <>
      {rows.length < snap.def.players.min && <p>Too few players left: this game needs {snap.def.players.min}.</p>}
      <Standings ranked rows={rows} />
    </>
  );
}
