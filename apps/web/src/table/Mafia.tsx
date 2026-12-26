'use client';
import type { MafiaRole, RulesIntent, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';
import { hueOf, initials, seatName } from './model';
import { PartyTop, waitingOn, PlayerChip, Recap, Standings, StatusLine } from './party';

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
    : mine ? `You voted for ${name(mine)}. Waiting for ${waitingOn(m.alive.filter((s) => !m.voted.includes(s)), name)} (you can still change).`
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

      <header className="mf-phase">
        {m.step === 'day' ? (
          <svg viewBox="0 0 48 48" aria-hidden="true" className="mf-sky">
            <circle cx="24" cy="24" r="10" fill="#FFD66B" />
            <g stroke="#FFD66B" strokeWidth="3" strokeLinecap="round">
              <path d="M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M10 38l4-4M34 14l4-4" />
            </g>
          </svg>
        ) : (
          <svg viewBox="0 0 48 48" aria-hidden="true" className="mf-sky">
            <circle cx="24" cy="24" r="16" fill="#F4EFD0" />
            <circle cx="31" cy="18" r="14" fill="#221B36" />
            <circle cx="40" cy="38" r="1.5" fill="#F4EFD0" />
            <circle cx="8" cy="10" r="1.2" fill="#F4EFD0" />
          </svg>
        )}
        <div>
          <h2 className="mafia-phase">{m.step === 'night' ? `Night ${m.night}` : m.step === 'day' ? `Day ${m.night}` : 'Game over'}</h2>
          <small>
            {m.counts.mafia} mafia · {m.counts.police} police · {m.counts.doctor} doctor{m.counts.doctor === 1 ? '' : 's'} · {m.counts.civilian} civilian{m.counts.civilian === 1 ? '' : 's'}
          </small>
        </div>
      </header>

      {role && (
        <button type="button" className={`mf-role${showRole ? ` shown ${role}` : ''}`} aria-expanded={showRole} onClick={() => setShowRole((v) => !v)}>
          {showRole ? (
            <>
              <span className="mf-you">You are</span>
              <strong className="mf-role-name">{ROLE[role].name}</strong>
              <span>{ROLE[role].job}</span>
              {me!.team.length > 0 && (
                <span className="mf-pill">
                  Other {ROLE[role].plural.toLowerCase()}: {me!.team.map(name).join(', ')}
                </span>
              )}
              {me!.checks.length > 0 && (
                <span className="mf-pill">
                  Your suspects: {me!.checks.map((c) => `${name(c.seat)} ${c.mafia ? 'IS mafia' : 'is not mafia'}`).join(' · ')}
                </span>
              )}
              <small>Tap to hide</small>
            </>
          ) : (
            <>
              <svg width="64" height="64" viewBox="0 0 96 96" aria-hidden="true">
                <circle cx="48" cy="48" r="46" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" strokeDasharray="4 6" />
                <path d="M30 52c0-10 8-18 18-18s18 8 18 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <path d="M40 56v10M48 54v14M56 56v10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <strong>Your secret role</strong>
              <small>Tap to look. Tilt your phone away first.</small>
            </>
          )}
        </button>
      )}

      <StatusLine>{instruction}</StatusLine>
      {choices.length > 0 && (
        <ul className="mf-players" aria-label={verb}>
          {choices.map((p) => {
            const n = pickedBy(p);
            return (
              <li key={p}>
                <button type="button" className={`mf-player${mine === p ? ' picked' : ''}`} aria-pressed={mine === p} aria-label={`${verb} ${name(p)}`} onClick={() => send({ type: 'target', seat: p })}>
                  <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(name(p)) }}>
                    {initials(name(p))}
                  </span>
                  <span className="mf-name">{name(p)}</span>
                  {n.length > 0 && <small>{n.map(name).join(', ')} picked</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {m.lastNight && (
        <Recap label="Last night">
          <strong>This morning</strong>
          <p>
            {!m.lastNight.attacked ? 'The mafia attacked nobody.'
            : m.lastNight.saved ? `The mafia attacked ${m.lastNight.attacked === viewer ? 'you' : name(m.lastNight.attacked)}, but a doctor saved ${m.lastNight.attacked === viewer ? 'you' : 'them'}!`
            : `The mafia killed ${m.lastNight.attacked === viewer ? 'you' : name(m.lastNight.attacked)}${roleOf(m.lastNight.attacked) ? ` (${ROLE[roleOf(m.lastNight.attacked)!].name.toLowerCase()})` : ''}.${m.counts.doctor ? ` The doctor could not save ${m.lastNight.attacked === viewer ? 'you' : 'them'}.` : ''}`}
          </p>
          {m.lastNight.policeRight !== null && <p>The police’s suspect {m.lastNight.policeRight ? 'was' : 'was not'} mafia.</p>}
        </Recap>
      )}
      {m.lastVote && (
        <Recap label="Last vote">
          <strong>The vote</strong>
          <p>{m.lastVote.out ? `${name(m.lastVote.out)} ${m.lastVote.out === viewer ? 'were' : 'was'} voted out${roleOf(m.lastVote.out) ? `: ${ROLE[roleOf(m.lastVote.out)!].name.toLowerCase()}` : ''}.` : 'A tie: nobody has the most votes. Vote again.'}</p>
          <small>
            {Object.entries(m.lastVote.votes)
              .map(([a, b]) => `${name(a)} → ${name(b)}`)
              .join(' · ')}
          </small>
        </Recap>
      )}

    </div>
  );
}
