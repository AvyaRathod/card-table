'use client';
import { type CardId, type GameDef, type RulesIntent, type SeatId, type Snapshot, parseTextCard } from '@cardtable/schema';
import { RANDO } from '@cardtable/rules';
import { packFor } from '@cardtable/templates';
import { type ReactNode, useEffect, useState } from 'react';
import { isVisible, seatName } from './model';
import { ActionDock, ChoiceCard, PartyTop, PlayerChip, PlayerStrip, PromptCard, Standings, StatusLine } from './party';

/** A text card's words, from the pack its game registered (none for an unregistered game: '…'); the last `customAnswers.length` answers are the host's own cards. */
export function cardText(def: GameDef, id: CardId): string {
  const t = parseTextCard(id);
  if (!t || def.deck.base !== 'text') return '…';
  const pack = packFor(def);
  const mine = def.deck.customAnswers ?? [];
  const k = t.n - (def.deck.answers - mine.length);
  const text = def.deck.text; // the pack's text when the game was built from the database
  return (t.kind === 'P' ? (text?.prompts[t.n] ?? pack?.prompts[t.n]) : k >= 0 ? mine[k] : (text?.answers[t.n] ?? pack?.answers[t.n])) || '…';
}

const nameOf = (snap: Snapshot, viewer: SeatId, s: string) => (s === RANDO ? 'Rando' : seatName(snap, viewer, s));

/** The prompt with answers dropped into its blanks (a question gets the answer underneath). Empty blanks stay lines. */
export function Filled({ def, prompt, answers }: { def: GameDef; prompt: CardId; answers: CardId[] }) {
  const parts = cardText(def, prompt).split('___');
  const fill = (i: number) => (answers[i] ? <mark key={i}>{cardText(def, answers[i]!).replace(/\.$/, '')}</mark> : <span key={i} className="fb-blank" />);
  return (
    <>
      {parts.flatMap((p, i) => (i ? [fill(i - 1), p] : [p]))}
      {parts.length === 1 && answers[0] && <> {fill(0)}</>}
    </>
  );
}

/**
 * Fill the Blank: the prompt, your hand of answer cards (tap to pick, in blank order), then the anonymous submissions
 * for the judge (or everyone, voting) to pick from. The one action button sits in the thumb dock.
 */
export function FillBlank({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const j = snap.rules?.judge;
  const phase = snap.rules?.phase;
  const round = snap.rules?.round ?? 1;
  const [sel, setSel] = useState<CardId[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  /** What you played this round: marked "Yours" and not votable. Only this phone knows. */
  const [mine, setMine] = useState<CardId[]>([]);
  useEffect(() => {
    setSel([]);
    setPick(null);
  }, [round, phase]);
  useEffect(() => setMine([]), [round]);
  if (!j) return null;
  const def = snap.def;
  const name = (s: string) => nameOf(snap, viewer, s);
  const players = [...snap.seats.filter((s) => s.plays).map((s) => s.id), ...(RANDO in j.scores ? [RANDO] : [])];
  const hand = (snap.zones[`hand@${viewer}`]?.cards ?? []).filter(isVisible).map((c) => c.id);
  const plays = players.includes(viewer);
  const judging = !j.vote && j.judge === viewer;
  const canSubmit = phase === 'play' && plays && !judging && !j.submitted.includes(viewer);
  const canPick = phase === 'window' && (j.vote ? plays && !j.voted.includes(viewer) : judging);
  const waitingOn = players.filter((s) => (j.vote || s !== j.judge) && !j.submitted.includes(s)).length;

  const status =
    phase === 'over' ? 'Game over'
    : phase === 'play' ? (canSubmit ? (j.blanks > 1 ? 'Pick 2 cards, in order' : 'Pick your funniest card') : `Waiting for ${waitingOn}…`)
    : phase === 'window' ? (canPick ? (j.vote ? 'Vote for the funniest (not yours)' : 'Pick the winner') : j.vote ? 'Voting…' : `${name(j.judge!)} ${j.judge === viewer ? 'are' : 'is'} picking…`)
    : '';
  const tap = (id: CardId) =>
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : j.blanks === 1 ? [id] : [...s, id].slice(-j.blanks)));

  return (
    <div className="table fb">
      <PartyTop def={def} hostMenu={hostMenu} extra={<span className="fb-target">to {j.target}</span>}>
        <PlayerStrip label="Scores">
          {players.map((s) => (
            <PlayerChip
              key={s}
              seat={s}
              name={name(s)}
              me={s === viewer}
              lead={!j.vote && s === j.judge}
              score={j.scores[s] ?? 0}
              badge={!j.vote && s === j.judge && 'Judge'}
              done={phase === 'play' && j.submitted.includes(s) && 'played'}
            />
          ))}
        </PlayerStrip>
      </PartyTop>

      {j.last && (
        <p className="fb-last" role="status">
          <strong>{j.last.winners.length ? j.last.winners.map((w) => name(w.seat)).join(' & ') : 'Nobody'}</strong>
          {j.last.winners.length ? ' won: ' : ' scored: no votes'}
          {j.last.winners[0] && <Filled def={def} prompt={j.last.prompt} answers={j.last.winners[0].cards} />}
        </p>
      )}

      {j.prompt && (
        <PromptCard label="Prompt">
          <Filled def={def} prompt={j.prompt} answers={phase === 'window' && pick !== null ? j.groups![pick]! : canSubmit ? sel : []} />
          {j.blanks > 1 && <small className="fb-pick2">Pick 2</small>}
        </PromptCard>
      )}
      <StatusLine>{status}</StatusLine>

      {phase === 'window' && j.groups && (
        <ul className="fb-cards" aria-label="Played cards">
          {j.groups.map((g, i) => (
            <li key={i}>
              <ChoiceCard picked={pick === i} disabled={!canPick || g[0] === mine[0]} onPick={() => setPick(i)}>
                {g[0] === mine[0] && <small className="fb-yours">Yours</small>}
                {g.map((id) => (
                  <span key={id}>{cardText(def, id)}</span>
                ))}
              </ChoiceCard>
            </li>
          ))}
        </ul>
      )}

      {phase === 'play' && plays && (
        <ul className={`fb-cards fb-hand${canSubmit ? '' : ' idle'}`} aria-label="Your cards">
          {hand.map((id) => (
            <li key={id}>
              <ChoiceCard picked={sel.includes(id)} disabled={!canSubmit} onPick={() => tap(id)}>
                {j.blanks > 1 && sel.includes(id) && <b className="fb-order">{sel.indexOf(id) + 1}</b>}
                {cardText(def, id)}
              </ChoiceCard>
            </li>
          ))}
        </ul>
      )}

      {(canSubmit || canPick) && (
        <ActionDock>
          {canSubmit ? (
            <button type="button" className="btn primary-btn" disabled={sel.length !== j.blanks} onClick={() => (setMine(sel), sendRules?.({ type: 'submit', cards: sel }))}>
              Submit
            </button>
          ) : (
            <button type="button" className="btn primary-btn" disabled={pick === null} onClick={() => pick !== null && sendRules?.({ type: 'pick', group: pick })}>
              {j.vote ? 'Vote' : 'Pick'}
            </button>
          )}
        </ActionDock>
      )}
    </div>
  );
}

/** Final scores for the game-over overlay, best first. */
export function FillBlankStandings({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const scores = Object.entries(snap.rules?.judge?.scores ?? {}).sort((a, b) => b[1] - a[1]);
  return <Standings ranked rows={scores.map(([s, n]) => [s, nameOf(snap, viewer, s), n])} />;
}
