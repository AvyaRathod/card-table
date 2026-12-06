'use client';
import type { MafiaRole, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';
import { seatName } from './model';
import { PartyTop, PlayerChip, PlayerVote, Recap, Standings, StatusLine } from './party';

const ROLE: Record<MafiaRole, { name: string; plural: string; job: string }> = {
  mafia: { name: 'Mafia', plural: 'Mafia', job: 'Each night, agree with the other mafia on one player to kill. By day, blend in.' },
  police: { name: 'Police', plural: 'Police', job: 'Each night, suspect one player. Only you learn if they are mafia.' },
  doctor: { name: 'Doctor', plural: 'Doctors', job: 'Each night, pick one player to save from the mafia (yourself too).' },
  civilian: { name: 'Civilian', plural: 'Civilians', job: 'No night job. By day, work out who the mafia are and vote them out.' },
};

/** Who won, and everyone's role (game over overlay). */
export function MafiaWinner({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const m = snap.rules?.mafia;
  if (!m?.winner) return null;
  return (
    <>
      <p className="mafia-win">{m.winner === 'town' ? 'The town wins: every mafia member is out.' : 'The mafia win.'}</p>
      {m.roles && <Standings rows={Object.entries(m.roles).map(([s, r]) => [s, seatName(snap, viewer, s), ROLE[r].name])} />}
    </>
  );
}

/**
 * Mafia: your secret role (tap to show), the morning news and the vote result, then the one thing to do now: at night
 * your role's pick, by day your vote. Picks are taps on a player and can change until everyone is in.
 */
export function Mafia({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const m = snap.rules?.mafia;
  const me = snap.rules?.secret?.[viewer];
  const [showRole, setShowRole] = useState(false);
  if (!m) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const roleOf = (s: SeatId) => m.dead.find((d) => d.seat === s)?.role ?? m.roles?.[s];
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const alive = m.alive.includes(viewer);
  const role = me?.role;
  const send = (i: RulesIntent) => sendRules?.(i);
  const mine = me?.picks[viewer];
  // Teammates' picks (night): who picked each player.
  const pickedBy = (s: SeatId) => Object.keys(me?.picks ?? {}).filter((x) => x !== viewer && me!.picks[x] === s);

  const acting = m.step === 'night' ? alive && !!role && role !== 'civilian' : m.step === 'day' && alive;
  const choices = !acting
    ? []
    : m.step === 'day' ? m.alive.filter((s) => s !== viewer)
    : role === 'mafia' ? m.alive.filter((s) => !me!.team.includes(s) && s !== viewer)
    : role === 'police' ? m.alive.filter((s) => s !== viewer)
    : m.alive;
  const verb = m.step === 'day' ? 'Vote out' : role === 'mafia' ? 'Kill' : role === 'police' ? 'Suspect' : 'Save';

  const instruction =
    m.step === 'over' ? 'Game over.'
    : !alive ? 'You are out. Watch quietly, and no hints!'
    : !role ? 'Dealing roles…'
    : m.step === 'night'
      ? role === 'civilian' ? 'Night. The mafia, police and doctors are making their picks. Wait for morning.'
        : me!.revote ? 'Your team tied. Agree on one player and pick again.'
        : mine ? `You picked ${name(mine)}. Waiting for the others (you can still change).`
        : role === 'mafia' ? (me!.team.length ? 'Pick who to kill. The mafia must agree on one.' : 'Pick who to kill.')
        : role === 'police' ? (me!.team.length ? 'Pick who you suspect. The police must agree on one.' : 'Pick who you suspect.')
        : me!.team.length ? 'Pick who to save tonight. The doctors must agree on one.' : 'Pick who to save tonight.'
    : mine ? `You voted for ${name(mine)}. Waiting for ${m.alive.length - m.voted.length} more vote${m.alive.length - m.voted.length === 1 ? '' : 's'} (you can still change).`
    : m.lastVote && !m.lastVote.out ? 'Tie! Vote again until one player has the most votes.'
    : 'Day. Talk it over, then vote who to eliminate.';

  return (
    <div className="table fb mafia">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <ul className="fb-scores" aria-label="Players">
          {players.map((s) => {
            const out = !m.alive.includes(s);
            const r = roleOf(s);
            return <PlayerChip key={s} name={name(s)} me={s === viewer} out={out} badge={out && r && ROLE[r].name} done={m.step === 'day' && m.voted.includes(s) && 'voted'} />;
          })}
        </ul>
      </PartyTop>

      <p className="mafia-phase">
        {m.step === 'night' ? `🌙 Night ${m.night}` : m.step === 'day' ? `☀️ Day ${m.night}` : 'Game over'}
        <small>
          {m.counts.mafia} mafia · {m.counts.police} police · {m.counts.doctor} doctor{m.counts.doctor === 1 ? '' : 's'} · {m.counts.civilian} civilian{m.counts.civilian === 1 ? '' : 's'}
        </small>
      </p>

      {role && (
        <button type="button" className={`mafia-role${showRole ? ' shown' : ''} ${role}`} aria-expanded={showRole} onClick={() => setShowRole((v) => !v)}>
          {showRole ? (
            <>
              <strong>You are {role === 'civilian' ? 'a civilian' : role === 'mafia' ? 'mafia' : role === 'police' ? 'police' : 'a doctor'}</strong>
              <span>{ROLE[role].job}</span>
              {me!.team.length > 0 && (
                <span>
                  Other {ROLE[role].plural.toLowerCase()}: {me!.team.map(name).join(', ')}
                </span>
              )}
              {me!.checks.length > 0 && (
                <span>
                  Your suspects: {me!.checks.map((c) => `${name(c.seat)} ${c.mafia ? 'IS mafia' : 'is not mafia'}`).join(' · ')}
                </span>
              )}
              <small>Tap to hide</small>
            </>
          ) : (
            <>
              <strong>Your secret role</strong>
              <small>Tap to show. Keep your screen hidden.</small>
            </>
          )}
        </button>
      )}

      {m.lastNight && (
        <Recap label="Last night">
          <strong>This morning</strong>
          <p>
            {!m.lastNight.attacked ? 'The mafia attacked nobody.'
            : m.lastNight.saved ? `The mafia attacked ${name(m.lastNight.attacked)}, but a doctor saved them!`
            : `The mafia killed ${name(m.lastNight.attacked)}${roleOf(m.lastNight.attacked) ? ` (${ROLE[roleOf(m.lastNight.attacked)!].name.toLowerCase()})` : ''}.${m.counts.doctor ? ' The doctor could not save them.' : ''}`}
          </p>
          {m.lastNight.policeRight !== null && <p>The police suspected {m.lastNight.policeRight ? 'the right person' : 'the wrong person'}.</p>}
        </Recap>
      )}
      {m.lastVote && (
        <Recap label="Last vote">
          <strong>The vote</strong>
          <p>{m.lastVote.out ? `${name(m.lastVote.out)} was voted out${roleOf(m.lastVote.out) ? `: ${ROLE[roleOf(m.lastVote.out)!].name.toLowerCase()}` : ''}.` : 'A tie: nobody has the most votes. Vote again.'}</p>
          <small>
            {Object.entries(m.lastVote.votes)
              .map(([a, b]) => `${name(a)} → ${name(b)}`)
              .join(' · ')}
          </small>
        </Recap>
      )}

      <StatusLine>{instruction}</StatusLine>
      {choices.length > 0 && (
        <PlayerVote
          players={choices}
          verb={verb}
          mine={mine ?? null}
          name={name}
          onPick={(s) => send({ type: 'target', seat: s })}
          note={(s) => (pickedBy(s).length ? `${pickedBy(s).map(name).join(', ')} picked` : null)}
        />
      )}
    </div>
  );
}
