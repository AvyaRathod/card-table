'use client';
import type { CardId, SeatId } from '@cardtable/schema';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, PromptCard, Recap, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

/** Charades team names, by team number. */
const TEAM = ['Red', 'Blue'] as const;

/**
 * Forehead (guess pattern): the guesser's phone shows only the clock and Pass; everyone else's shows the word, Got it
 * and Pass. Between turns, the last turn's words and who guesses next (they tap Start).
 * Charades (the same pattern with teams): the actor and the other team see the word and the buttons; the actor's
 * teammates see only the clock and guess.
 */
export function Forehead({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.guess;
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  // Secret Word cards are "word|forbidden, …": the word alone wherever a card is named.
  const card = (id: CardId) => cardText(def, id).split('|');
  const text = (id: CardId) => card(id)[0]!;
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const guessing = t.guesser === viewer;
  const word = snap.rules?.words?.[viewer] ?? null;
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const send = sendRules ?? (() => {});
  const guesserName = t.guesser ? name(t.guesser) : '';
  const deadline = t.step === 'play' ? turnAt : null;
  const teams = t.teams;
  const actorTeam = teams && t.guesser ? (teams[t.guesser] ?? 0) : 0;
  const teammate = !!teams && !guessing && teams[viewer] === actorTeam; // guesses: never sees the word
  // How the player up gives clues: Secret Word and Fishbowl's first two stages talk; Charades and stage 3 act.
  const stage = t.bowl?.stage;
  const how = stage === 2 ? 'one' : stage === 1 || def.id === 'secret-word' ? 'describe' : 'act';
  const describe = how !== 'act';
  const [act, acts] = how === 'one' ? ['give a one-word clue', 'gives a one-word clue'] : describe ? ['describe', 'describes'] : ['act', 'acts'];
  const foul = how === 'one' ? 'says more than one word' : stage === 1 ? 'says the word' : describe ? 'says a forbidden word' : 'talks';
  const rule = how === 'one' ? 'One word only!' : stage === 1 ? 'Describe it without saying the word!' : describe ? 'Describe it without saying the word or the forbidden words!' : 'Act it out, no talking!';
  const total = (k: 0 | 1) => players.filter((s) => teams?.[s] === k).reduce((n, s) => n + (t.scores[s] ?? 0), 0);

  // Same text while the next word lands: nothing above the buttons may move mid-turn.
  const status =
    t.step === 'over' ? 'Game over'
    : teams ? (
      t.step === 'ready' ? (
        guessing ? `Your turn to ${act} for ${TEAM[actorTeam]}! Only you and the other team will see the word. Tap Start when ready.`
        : teammate ? `${guesserName} ${acts} next for your team. Get ready to guess!`
        : `${guesserName} ${acts} next for ${TEAM[actorTeam]}. You’ll see the word too.`)
      : guessing ? `${rule} Tap Got it when your team says it.`
      : teammate ? `${describe ? 'Listen to' : 'Watch'} ${guesserName} and shout your guesses!`
      : `Tap Got it when their team says it, or Buzz if ${guesserName} ${foul}.`)
    : t.step === 'ready' ? (guessing ? 'Your turn to guess! Everyone else will see the word, you won’t. Tap Start when they’re ready.' : `${guesserName} guesses next. Get ready to give clues.`)
    : guessing ? 'Listen to the clues and shout your guesses!'
    : `Give clues without saying the word. Tap Got it when ${guesserName} says it.`;

  return (
    <div className="table fb forehead">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label={teams ? 'Players (words acted)' : 'Players (words guessed)'}>
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={s === t.guesser}
              score={t.scores[s] ?? 0}
              scoreTitle={teams ? 'Words acted' : 'Words guessed'}
              badge={s === t.guesser && t.step !== 'over' ? (teams ? (describe ? 'Describing' : 'Acting') : 'Guessing') : teams ? TEAM[teams[s] ?? 0] : false}
            />
          ))}
        </PlayerStrip>
      </PartyTop>
      {teams && (
        <p className="ch-teams" aria-label="Team scores">
          {TEAM[0]} <strong>{total(0)}</strong> · {TEAM[1]} <strong>{total(1)}</strong>
        </p>
      )}
      {t.bowl && t.step !== 'over' && (
        <p className="ch-teams" aria-label="Fishbowl round">
          Round {t.bowl.stage} of 3: <strong>{how === 'one' ? 'One word' : describe ? 'Describe' : 'Act'}</strong> · {t.bowl.left} left in the bowl
        </p>
      )}

      {t.step === 'play' &&
        (deadline !== null ? <Countdown deadline={deadline} seconds={t.seconds} label={(n) => `${n}s left`} /> : <p className="hint">The clock is running.</p>)}

      {t.step === 'play' && (
        <PromptCard label={teams && guessing ? (describe ? 'Describe this' : 'Act this') : guessing || teammate ? 'Your word' : 'The word'} className="fb-prompt fh-word">
          {word ? text(word) : guessing || teammate ? '?' : '…'}
        </PromptCard>
      )}
      {t.step === 'play' && word && card(word)[1] && (
        <p className="sw-banned" aria-label="Forbidden words">
          <small>Don’t say:</small> {card(word)[1]}
        </p>
      )}
      <StatusLine>{status}</StatusLine>

      {t.last && t.step !== 'play' && (
        <Recap label="Last turn">
          <p className="nhie-last-q">
            {name(t.last.guesser)} got {t.last.got.length} word{t.last.got.length === 1 ? '' : 's'}
            {teams && ` for ${TEAM[teams[t.last.guesser] ?? 0]}`}
          </p>
          {t.last.got.length > 0 && <p>✓ {t.last.got.map(text).join(', ')}</p>}
          {t.last.passed.length > 0 && <p><small>Passed: {t.last.passed.map(text).join(', ')}</small></p>}
        </Recap>
      )}

      <ActionDock>
        {t.step === 'ready' && (guessing || host) && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {guessing ? 'Start' : `Start for ${guesserName}`}
          </button>
        )}
        {t.step === 'play' && word && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'answer', yes: true, n: t.got.length + t.passed.length })}>
            Got it
          </button>
        )}
        {t.step === 'play' && (guessing || word) && players.includes(viewer) && (
          <button type="button" className="btn" onClick={() => send({ type: 'answer', yes: false, n: t.got.length + t.passed.length })}>
            {teams && !guessing ? 'Buzz' : 'Pass'}
          </button>
        )}
      </ActionDock>
      {/* Below the buttons, so a growing list never shifts them under a fast tap. */}
      {t.step === 'play' && t.got.length > 0 && (
        <p className="hint" aria-label="Got this turn">
          Got: {t.got.map(text).join(', ')}
        </p>
      )}
    </div>
  );
}

/** Game over: words guessed, best first (players still at the table). Charades: the two teams and their totals. */
export function ForeheadStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.guess?.scores ?? {};
  const teams = snap.rules?.guess?.teams;
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator');
  if (teams) {
    const rows = ([0, 1] as const)
      .map((k) => {
        const on = players.filter((s) => teams[s.id] === k);
        const label = `${TEAM[k]}: ${on.map((s) => seatName(snap, viewer, s.id)).join(', ')}`;
        return [TEAM[k], label, on.reduce((n, s) => n + (scores[s.id] ?? 0), 0), { name: TEAM[k], seats: on.map((s) => s.id) }] as const;
      })
      .sort((a, b) => b[2] - a[2]);
    return <Standings rows={rows} ranked />;
  }
  const rows = players
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
