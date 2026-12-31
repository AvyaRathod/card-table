'use client';
import type { ImposterRole, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { useEffect, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, Standings, StatusLine, waitingOn } from './party';
import { Figure, Flash, Ring, SecretCover, Trio, VoteGrid } from './Stage';

const ROLE: Record<ImposterRole, string> = { civilian: 'Civilian', imposter: 'Imposter', white: 'Mr. White' };

const rows = (snap: Snapshot, scores: Record<SeatId, number>, name: (s: SeatId) => string) =>
  snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s): [SeatId, string, string] => [s.id, name(s.id), String(scores[s.id] ?? 0)])
    .sort((a, b) => Number(b[2]) - Number(a[2]));

/** What is under the card: who you are, and the word, the hint or nothing. */
function RoleCard({ role, word, hint }: { role: ImposterRole; word: string | null; hint: string | null }) {
  const text = word ?? hint;
  return (
    <>
      <Figure who={role} size={110} />
      <strong className={`st-role ${role}`}>{ROLE[role]}</strong>
      {text ? (
        <>
          <span>{word ? 'Your word is:' : 'Your hint is:'}</span>
          <strong className="st-big">“{text}”</strong>
        </>
      ) : (
        <span>{role === 'white' ? 'No word and no hint.' : 'You don’t get the word.'} Listen, bluff, blend in.</span>
      )}
    </>
  );
}

/**
 * Imposter: look at your role and word (under a card, only while you hold it up), clues and argument against the clock, the host
 * enters the group's vote, a caught Mr. White guesses, then the word, the roles and the leaderboard. One phone or one each.
 */
export function Imposter({ snap, viewer, sendRules, hostMenu, turnAt = null, local }: ScreenProps) {
  const t = snap.rules?.imposter;
  const [voting, setVoting] = useState(false);
  const [board, setBoard] = useState(false);
  const [guess, setGuess] = useState('');
  const [pick, setPick] = useState<SeatId | null>(null);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    setVoting(false);
    setBoard(false);
    setGuess('');
    setPick(null);
    setPeek(false);
  }, [t?.step, t?.round, t?.cycle]);
  if (!t) return null;
  // On one phone "You" means nothing: always the name.
  const name = (s: SeatId) => (local ? (snap.seats.find((x) => x.id === s)?.name ?? '') : seatName(snap, viewer, s));
  const host = !!local || snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const send = (i: RulesIntent) => sendRules?.(i);
  const mine = snap.rules?.imposterMine?.[viewer];
  const at = `${t.round}:${t.cycle}`;
  const me = local ? name(viewer) : 'You';
  const first = t.first ? (t.first === viewer && !local ? 'You go first' : `${name(t.first)} goes first`) : '';
  const card = mine && <RoleCard {...mine} />;
  const hidden = t.counts.imposters + t.counts.white;
  const left = hidden - t.out.filter((o) => o.role !== 'civilian').length;

  let body;
  if (t.step === 'deal') body = <StatusLine>Picking the words…</StatusLine>;
  else if (t.step === 'look') {
    const waiting = t.alive.filter((s) => !t.seen.includes(s));
    body = waiting.includes(viewer) ? (
      <SecretCover
        key={`${viewer}:${at}`}
        name={me}
        ask={local ? `Only ${me} looks. Swipe the card up and hold it to see your secret role.` : 'Swipe the card up and hold it to see your secret role. Keep it to yourself.'}
        again={local ? (waiting.length > 1 ? 'Got it? Pass the phone to the next player.' : 'Got it? Put the phone where everyone can see it.') : 'Got it? You can swipe up again to check.'}
        action={
          <button type="button" className="primary" onClick={() => send({ type: 'done' })}>
            {local && waiting.length > 1 ? 'Next player' : 'Continue'}
          </button>
        }
      >
        {card}
      </SecretCover>
    ) : (
      <>
        <Trio />
        <h2>Keep it secret</h2>
        <StatusLine>Waiting for {waitingOn(waiting, name)} to look at their card…</StatusLine>
      </>
    );
  } else if (t.step === 'talk' && peek && mine) {
    body = (
      <SecretCover
        key={`peek:${at}`}
        before
        name={me}
        ask=""
        again="Swipe the card up and hold it to check your role."
        action={
          <button type="button" className="primary" onClick={() => setPeek(false)}>
            Back to the discussion
          </button>
        }
      >
        {card}
      </SecretCover>
    );
  } else if ((t.step === 'talk' && voting) || t.step === 'vote') {
    body = (
      <>
        <span className="st-emoji" aria-hidden="true">🗳️</span>
        <h2>{t.step === 'vote' ? 'Time’s up: vote' : 'Time to vote'}</h2>
        <StatusLine>{host ? 'Agree as a group, then pick who you are voting out.' : 'Agree as a group. The host enters the vote.'}</StatusLine>
        <p className="st-first">Who do you think is {t.counts.imposters ? 'the Imposter' : 'Mr. White'}?</p>
        {host && <VoteGrid players={t.alive} verb="Vote out" mine={pick} name={name} onPick={setPick} />}
        {host && (
          <ActionDock>
            <button type="button" className="primary" disabled={!pick} onClick={() => pick && send({ type: 'target', seat: pick })}>
              {pick ? `Vote out ${name(pick)}` : 'Pick a player'}
            </button>
            {t.step === 'talk' && (
              <button type="button" className="secondary" onClick={() => (setVoting(false), setPick(null))}>
                Keep talking
              </button>
            )}
          </ActionDock>
        )}
      </>
    );
  } else if (t.step === 'talk') {
    body = (
      <>
        <Flash key={`first:${at}`} title={first} sub="Get ready!" count />
        <span className="st-emoji" aria-hidden="true">💬</span>
        <h2>Discussion</h2>
        <p>One by one, say a word or phrase about the secret word. Then argue about who sounded off.</p>
        <p className="st-first">{first}</p>
        <Ring key={at} until={turnAt} seconds={t.seconds} />
        {mine && !local && (
          <button type="button" className="secondary st-peek" onClick={() => setPeek(true)}>
            Check my card
          </button>
        )}
        {!t.alive.includes(viewer) && !local && <StatusLine>You are out. Watch quietly, and no hints!</StatusLine>}
        {host && (
          <ActionDock>
            <button type="button" className="primary" onClick={() => setVoting(true)}>
              Vote
            </button>
          </ActionDock>
        )}
      </>
    );
  } else if (t.step === 'guess' && t.last) {
    const up = t.last.seat === viewer;
    body = (
      <>
        <Flash key={at} icon="👀" title="Someone’s about to get caught" />
        <Figure who="white" />
        <h2>{up && !local ? 'You are caught, Mr. White!' : 'You caught Mr. White!'}</h2>
        <StatusLine>{up ? `${local ? `Pass the phone to ${name(viewer)}. ` : ''}Guess the secret word to win the round.` : `${name(t.last.seat)} gets one guess at the word…`}</StatusLine>
        {up && (
          <form
            className="st-guess"
            onSubmit={(e) => {
              e.preventDefault();
              if (guess.trim()) send({ type: 'write', answers: [guess] });
            }}
          >
            <input aria-label="Your guess" placeholder="Type the word here" maxLength={40} autoComplete="off" value={guess} onChange={(e) => setGuess(e.target.value)} />
            <button type="submit" className="primary" disabled={!guess.trim()}>
              Confirm guess
            </button>
            <button type="button" className="secondary" onClick={() => send({ type: 'done' })}>
              I don’t know the word
            </button>
          </form>
        )}
      </>
    );
  } else if (t.step === 'out' && t.last) {
    const { role, seat } = t.last;
    body = (
      <>
        <Flash key={`${at}:${seat}`} icon="👀" title="Someone’s about to get caught" />
        <Figure who={role} />
        <h2>{role === 'white' ? 'Mr. White didn’t know the word!' : role === 'imposter' ? (seat === viewer && !local ? 'You got caught!' : 'You caught an Imposter!') : 'Wrong guess!'}</h2>
        <p className="st-who">
          <Avatar name={name(seat)} seat={seat} />
          <strong>{name(seat)}</strong>
          <span>{ROLE[role]}</span>
        </p>
        <p>
          {role === 'civilian' ? 'You voted out a civilian. ' : ''}
          {left === 1 ? '1 faker is' : `${left} fakers are`} still among you. Same word, new clues.
        </p>
        {!host && <StatusLine>Waiting for the host…</StatusLine>}
        {host && (
          <ActionDock>
            <button type="button" className="primary" onClick={() => send({ type: 'done' })}>
              Continue
            </button>
          </ActionDock>
        )}
      </>
    );
  } else if (t.result && t.step === 'result' && !board) {
    const r = t.result;
    const seats = (role: ImposterRole) => Object.keys(r.roles).filter((s) => r.roles[s] === role);
    const faces = (role: ImposterRole) =>
      seats(role).map((s) => (
        <span className="st-face" key={s}>
          <Avatar name={name(s)} seat={s} small />
          {name(s)}
        </span>
      ));
    // On their own phone, a faker reads their own ending.
    const faker = !local && r.roles[viewer] !== undefined && r.roles[viewer] !== 'civilian';
    const them = t.counts.imposters && t.counts.white ? 'the fakers' : t.counts.white ? (hidden > 1 ? 'every Mr. White' : 'Mr. White') : hidden > 1 ? 'the Imposters' : 'the Imposter';
    body = (
      <>
        <Flash key={`${t.round}:result`} icon="👀" title={t.last?.role === 'white' ? 'And the answer is…' : 'Someone’s about to get caught'} />
        <Trio />
        <h2>{faker && r.winner === 'civilians' ? 'You got caught!' : faker && r.winner === 'hidden' && t.alive.includes(viewer) ? 'You got away with it!' : r.winner === 'white' ? 'Mr. White guessed the word!' : r.winner === 'civilians' ? `You caught ${them}!` : `${them[0]!.toUpperCase()}${them.slice(1)} got away!`}</h2>
        <p>{r.winner === 'civilians' ? 'Civilians win this round.' : r.winner === 'white' ? 'Mr. White wins this round.' : 'Only one civilian is left.'}</p>
        <dl className="st-tiles">
          <div>
            <dt>Secret word</dt>
            <dd>{r.word}</dd>
          </div>
          {t.hints && seats('imposter').length > 0 && (
            <div>
              <dt>Imposter’s hint</dt>
              <dd>{r.hint}</dd>
            </div>
          )}
          {seats('imposter').length > 0 && (
            <div>
              <dt>{seats('imposter').length > 1 ? 'Imposters' : 'Imposter'}</dt>
              <dd>{faces('imposter')}</dd>
            </div>
          )}
          {seats('white').length > 0 && (
            <div>
              <dt>Mr. White</dt>
              <dd>{faces('white')}</dd>
            </div>
          )}
        </dl>
        <ActionDock>
          <button type="button" className="primary" onClick={() => setBoard(true)}>
            Leaderboard
          </button>
        </ActionDock>
      </>
    );
  } else {
    const more = t.rounds - t.round;
    const won = (s: SeatId) => {
      const r = t.result;
      if (!r) return 0;
      if (r.winner === 'white') return s === t.last?.seat ? 10 : 0;
      if (r.winner === 'civilians') return r.roles[s] === 'civilian' ? 5 : 0;
      return r.roles[s] !== 'civilian' && t.alive.includes(s) ? 10 : 0;
    };
    body = (
      <>
        <span className="st-emoji" aria-hidden="true">🏆</span>
        <h2>Leaderboard</h2>
        <p>{more ? `${more} round${more === 1 ? '' : 's'} left` : 'That was the last round'}</p>
        <ol className="st-board">
          {rows(snap, t.scores, name).map(([s, label, score]) => (
            <li key={s}>
              <Avatar name={label} seat={s} />
              <span>{label}</span>
              {won(s) > 0 && <small>+{won(s)}</small>}
              <strong>{score}</strong>
            </li>
          ))}
        </ol>
        {t.step === 'result' && (
          <ActionDock>
            {host ? (
              <button type="button" className="primary" onClick={() => send({ type: 'done' })}>
                {more ? 'Next round' : 'Finish'}
              </button>
            ) : (
              <StatusLine>Waiting for the host…</StatusLine>
            )}
          </ActionDock>
        )}
      </>
    );
  }

  // Blue when the civilians win, red when the fakers do.
  const mood = t.step === 'result' && t.result && !board ? (t.result.winner === 'civilians' ? ' won' : ' lost') : '';
  return (
    <div className={`table fb stage imposter${mood}`}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <span className="st-round">
          Round {t.round} of {t.rounds}
        </span>
      </PartyTop>
      <div className="st-body">{body}</div>
    </div>
  );
}

export function ImposterStandings({ snap, viewer }: ResultProps) {
  const t = snap.rules?.imposter;
  return t ? <Standings ranked rows={rows(snap, t.scores, (s) => seatName(snap, viewer, s))} /> : null;
}
