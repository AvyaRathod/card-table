'use client';
import { NPAT_ANSWER_MAX, type CardId, type SeatId } from '@cardtable/schema';
import { useEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, waitingOn, PlayerChip, PlayerStrip, PromptCard, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

/** How long typing pauses before the answers are saved to the server (so the clock running out keeps them). */
const SAVE_MS = 500;

/**
 * Name Place Animal Thing (npat pattern): the letter, the clock and a box per category; answers save as you type and
 * stay secret until the round ends. Then every answer per category with its points; tap Flag on one that shouldn't count.
 */
export function Nameplace({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const t = snap.rules?.npat;
  const saved = snap.rules?.drafts?.[viewer];
  const [mine, setMine] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A new letter: start from what the server kept for this phone (a reload mid-round), else empty boxes. Only when the
  // letter changes: re-reading `saved` while typing would overwrite keystrokes with the slightly older saved copy.
  useEffect(() => setMine(saved ?? []), [t?.letter]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const text = (id: CardId) => cardText(def, id);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const send = sendRules ?? (() => {});
  const done = t.done.includes(viewer);
  const waiting = players.filter((s) => !t.done.includes(s)).length;
  const deadline = t.step === 'write' ? turnAt : null;
  const lastRound = snap.rules!.round >= t.rounds;

  const save = (answers: string[]) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    send({ type: 'write', answers });
  };
  const type = (i: number, v: string) => {
    const next = t.cats.map((_, k) => (k === i ? v : (mine[k] ?? '')));
    setMine(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), SAVE_MS);
  };

  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'review' ? (host ? `Tap Flag on any answer that shouldn’t count, then ${lastRound ? 'Finish' : 'Next round'}.` : 'Tap Flag on any answer that shouldn’t count. The host moves on.')
    : !playing ? `Everyone is writing… ${waiting} still going.`
    : done ? `Done! Waiting for ${waitingOn(players.filter((s) => !t.done.includes(s)), name)}… You can still change answers until the round ends.`
    : 'Type an answer for each, starting with the letter. Nobody sees them until the round ends.';

  const L = t.letter ? text(t.letter) : '…';

  return (
    <div className="table fb npat">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players (points)">
          {players.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} score={t.scores[s] ?? 0} scoreTitle="Points" done={t.step === 'write' && t.done.includes(s) && 'done'} />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.step === 'write' && (
        <>
          {deadline !== null ? <Countdown deadline={deadline} seconds={t.seconds} label={(n) => `${n}s left`} /> : <p className="hint">The clock is running.</p>}
          <PromptCard label="Letter" className="fb-prompt np-letter">
            <small>Round {snap.rules!.round} of {t.rounds}. Starts with</small> {L}
          </PromptCard>
          <StatusLine>{status}</StatusLine>
          {playing && (
            <ol className="np-fields">
              {t.cats.map((c, i) => (
                <li key={c}>
                  <label>
                    <span>{text(c)}</span>
                    <input
                      value={mine[i] ?? ''}
                      maxLength={NPAT_ANSWER_MAX}
                      placeholder={`${L}…`}
                      autoComplete="off"
                      autoCapitalize="words"
                      enterKeyHint={i < t.cats.length - 1 ? 'next' : 'done'}
                      onChange={(e) => type(i, e.target.value)}
                      onBlur={() => timer.current && save(t.cats.map((_, k) => mine[k] ?? ''))}
                    />
                  </label>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      {t.step !== 'write' && t.last && (
        <>
          <StatusLine>{status}</StatusLine>
          <section className="np-review" aria-label="Answers">
            <p className="nhie-last-q">Letter {text(t.last.letter)}</p>
            {t.last.cats.map((c, i) => (
              <div key={c} className="np-cat">
                <strong>{text(c)}</strong>
                <ul>
                  {Object.keys(t.last!.answers).map((s) => {
                    const a = t.last!.answers[s]![i] ?? '';
                    const pts = t.last!.points[s]?.[i] ?? 0;
                    const by = t.last!.flags[s]?.[i] ?? [];
                    const flagged = by.includes(viewer);
                    return (
                      <li key={s} className={pts ? '' : 'np-zero'}>
                        <span className="np-who">{name(s)}</span>
                        <span className="np-answer">{a || '—'}</span>
                        <span className="np-pts">{pts}</span>
                        {s === viewer && by.length > 0 && <small className="np-flagged">Flagged ({by.length})</small>}
                        {t.step === 'review' && playing && s !== viewer && a.trim() && (
                          <button type="button" className={`btn small${flagged ? ' picked' : ''}`} aria-pressed={flagged} onClick={() => send({ type: 'flag', seat: s, item: i })}>
                            {flagged ? 'Flagged' : 'Flag'}
                            {by.length > 0 && ` (${by.length})`}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}

      <ActionDock>
        {t.step === 'write' && playing && !done && (
          <button
            type="button"
            className="btn primary-btn"
            onClick={() => {
              save(t.cats.map((_, k) => mine[k] ?? ''));
              send({ type: 'done' });
            }}
          >
            Done
          </button>
        )}
        {t.step === 'review' && host && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {lastRound ? 'Finish' : 'Next round'}
          </button>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: points, best first (players still at the table). */
export function NameplaceStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.npat?.scores ?? {};
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
