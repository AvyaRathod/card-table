'use client';
import { WRITE_MAX, type SeatId } from '@cardtable/schema';
import { TT_VOTE_SECONDS } from '@cardtable/rules';
import { useEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, ChoiceCard, PartyTop, waitingOn, PlayerChip, PlayerStrip, Recap, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

/** How long typing pauses before the statements are saved to the server (so the clock running out keeps them). */
const SAVE_MS = 500;
const SLOTS = [0, 1, 2] as const;

/**
 * Two Truths and a Lie (twotruths pattern): three boxes and a Lie toggle each, saved as you type, secret; then one
 * player's statements at a time: the others pick the lie and tap Vote; the reveal shows the lie and every vote.
 */
export function TwoTruths({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.twotruths;
  const saved = snap.rules?.drafts?.[viewer];
  const savedLie = snap.rules?.lies?.[viewer];
  const [mine, setMine] = useState<string[]>([]);
  const [lie, setLie] = useState<number | undefined>(undefined);
  const [sel, setSel] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Start from what the server kept for this phone (a reload mid-write); never re-read while typing.
  useEffect(() => {
    setMine(saved ?? []);
    setLie(savedLie);
  }, [t?.step === 'write']);
  useEffect(() => setSel(null), [t?.turn]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const send = sendRules ?? (() => {});
  const subject = t.subject === viewer;
  const subjectName = t.subject ? name(t.subject) : '';
  const done = t.done.includes(viewer);
  const voters = players.filter((s) => s !== t.subject);
  const voted = t.voted.includes(viewer);
  const ready = SLOTS.every((i) => (mine[i] ?? '').trim()) && lie !== undefined;

  const save = (answers: string[], l = lie) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    send({ type: 'write', answers, ...(l !== undefined && { lie: l }) });
  };
  const type = (i: number, v: string) => {
    const next = SLOTS.map((k) => (k === i ? v : (mine[k] ?? '')));
    setMine(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), SAVE_MS);
  };
  const pickLie = (i: number) => {
    setLie(i);
    save(SLOTS.map((k) => mine[k] ?? ''), i);
  };

  const waitingWrite = players.filter((s) => !t.done.includes(s)).length;
  const waitingVote = voters.filter((s) => !t.voted.includes(s)).length;
  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'write' ? (
      !playing ? `Everyone is writing… ${waitingWrite} still going.`
      : done ? `Done! Waiting for ${waitingOn(players.filter((s) => !t.done.includes(s)), name)}… You can still edit until everyone is done.`
      : 'Write two true things about yourself and one lie. Tap Lie next to the made-up one. Nobody sees them yet.')
    : t.step === 'vote' ? (
      subject ? `Everyone is hunting for your lie… ${waitingVote} still voting. Keep a straight face!`
      : !playing ? `Everyone is voting on ${subjectName}’s statements.`
      : voted ? `Voted. Waiting for ${waitingOn(voters.filter((s) => !t.voted.includes(s)), name)}…`
      : `Which one is ${subjectName}’s lie? Tap it, then Vote.`)
    : subject ? 'Tell everyone the story behind your statements, then tap Next.'
    : `${subjectName} explains… then moves on.`;

  const last = t.last;

  return (
    <div className="table fb npat twotruths">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players (points)">
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={s === t.subject}
              score={t.scores[s] ?? 0}
              scoreTitle="Points"
              badge={s === t.subject && t.step !== 'over' && 'Up now'}
              done={(t.step === 'write' && t.done.includes(s) && 'done') || (t.step === 'vote' && t.voted.includes(s) && 'voted')}
            />
          ))}
        </PlayerStrip>
      </PartyTop>

      <p className="tt-key">Spot the lie: 1 point. Fool someone with yours: 1 point for each.</p>
      {(t.step === 'write' || t.step === 'vote') && turnAt !== null && (
        <Countdown deadline={turnAt} seconds={t.step === 'write' ? t.seconds : TT_VOTE_SECONDS} label={(n) => `${n}s left`} />
      )}
      <StatusLine>{status}</StatusLine>

      {t.step === 'write' && playing && (
        <ol className="np-fields tt-fields">
          {SLOTS.map((i) => (
            <li key={i}>
              <label>
                <span>Statement {i + 1}</span>
                <input
                  value={mine[i] ?? ''}
                  maxLength={WRITE_MAX}
                  placeholder={i === 0 ? 'I have been to Japan' : i === 1 ? 'I can juggle' : 'I hate chocolate'}
                  autoComplete="off"
                  enterKeyHint={i < 2 ? 'next' : 'done'}
                  onChange={(e) => type(i, e.target.value)}
                  onBlur={() => timer.current && save(SLOTS.map((k) => mine[k] ?? ''))}
                />
              </label>
              <button type="button" className={`btn small${lie === i ? ' picked' : ''}`} aria-pressed={lie === i} onClick={() => pickLie(i)}>
                {lie === i ? 'Lie ✓' : 'Lie'}
              </button>
            </li>
          ))}
        </ol>
      )}

      {t.step === 'vote' && (
        <ul className="tod-options" aria-label={`${subjectName}’s statements`}>
          {t.statements.map((st, i) => (
            <li key={i}>
              <ChoiceCard picked={sel === i} disabled={subject || voted || !playing} onPick={() => setSel(i)}>
                {st}
              </ChoiceCard>
            </li>
          ))}
        </ul>
      )}

      {last && t.step !== 'write' && t.step !== 'vote' && (
        <Recap label="The reveal">
          <p className="nhie-last-q">
            <small>{last.seat === viewer ? 'Your' : `${name(last.seat)}’s`} lie was:</small> {last.statements[last.lie]}
          </p>
          <ul className="tt-reveal">
            {last.statements.map((st, i) => {
              const who = Object.keys(last.votes).filter((s) => last.votes[s] === i);
              return (
                <li key={i} className={i === last.lie ? 'tt-lie' : ''}>
                  <strong>
                    {i === last.lie ? 'Lie: ' : 'True: '}
                    {st}
                  </strong>
                  <span>{who.length ? `${who.map(name).join(', ')} picked this` : 'Nobody picked this'}</span>
                </li>
              );
            })}
          </ul>
        </Recap>
      )}

      <ActionDock>
        {t.step === 'write' && playing && !done && (
          <button
            type="button"
            className="btn primary-btn"
            disabled={!ready}
            onClick={() => {
              save(SLOTS.map((k) => mine[k] ?? ''));
              send({ type: 'done' });
            }}
          >
            {ready ? 'Done' : lie === undefined ? 'Mark your lie' : 'Write all three'}
          </button>
        )}
        {t.step === 'vote' && playing && !subject && !voted && (
          <button type="button" className="btn primary-btn" disabled={sel === null} onClick={() => sel !== null && send({ type: 'pick', group: sel })}>
            Vote
          </button>
        )}
        {t.step === 'reveal' && (subject || host) && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {subject ? 'Next' : `Next (for ${subjectName})`}
          </button>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: points, best first (players still at the table). */
export function TwoTruthsStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.twotruths?.scores ?? {};
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
