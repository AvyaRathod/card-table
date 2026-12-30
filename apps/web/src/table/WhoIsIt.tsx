'use client';
import type { RulesView, SeatId } from '@cardtable/schema';
import { WHO_FACES, WHO_TRAITS } from '@cardtable/rules';
import { type ReactNode, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, Recap, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';
import { WhoFace } from './WhoFace';

type Who = NonNullable<RulesView['who']>;
const question = (q: { trait: number | null; text: string | null }) => (q.trait !== null ? WHO_TRAITS[q.trait]!.ask : (q.text ?? 'A question asked out loud'));

const Portrait = ({ n, note }: { n: number; note: string }) => (
  <figure className="who-portrait">
    <WhoFace face={WHO_FACES[n]!} n={n} />
    <figcaption>
      <small>{note}</small>
      <strong>{WHO_FACES[n]!.name}</strong>
    </figcaption>
  </figure>
);

/** Your turn: a listed question, your own, or naming them. */
function Ask({ asked, naming, bot = false, onNaming, send }: { asked: readonly number[]; naming: boolean; bot?: boolean; onNaming: (on: boolean) => void; send: NonNullable<ScreenProps['sendRules']> }) {
  const [text, setText] = useState('');
  return (
    <section className="who-ask" aria-label="Ask a question">
      {!naming && (
        <>
          <ul className="who-traits" aria-label="Questions to ask">
            {WHO_TRAITS.map((t, n) =>
              asked.includes(n) ? null : (
                <li key={t.ask}>
                  <button type="button" className="btn small" title={t.ask} aria-label={t.ask} onClick={() => send({ type: 'who', act: 'trait', n })}>
                    {t.short}?
                  </button>
                </li>
              ),
            )}
          </ul>
          {!bot && ( // the computer can only answer the listed questions
          <form
            className="who-own"
            onSubmit={(e) => {
              e.preventDefault();
              send({ type: 'who', act: 'ask', ...(text.trim() ? { text: text.trim() } : {}) });
              setText('');
            }}
          >
            <input type="text" maxLength={120} value={text} placeholder="Your own yes/no question" aria-label="Your own yes/no question" onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn">
              {text.trim() ? 'Ask' : 'Ask out loud'}
            </button>
          </form>
          )}
        </>
      )}
      <button type="button" className={`btn${naming ? '' : ' primary-btn'}`} onClick={() => onNaming(!naming)}>
        {naming ? 'Back to questions' : 'I know! Name them'}
      </button>
    </section>
  );
}

/** Who Is It? (who pattern): your secret face, the board of 24, and one question or a guess a turn. */
export function WhoIsIt(props: ScreenProps) {
  const w = props.snap.rules?.who;
  // A new round starts afresh: no half-made guess carries over.
  return w ? <Round key={props.snap.rules!.round} {...props} w={w} /> : null;
}

function Round({ snap, viewer, sendRules, hostMenu, turnAt = null, local, w }: ScreenProps & { w: Who }) {
  const [naming, setNaming] = useState(false);
  const [guess, setGuess] = useState<number | null>(null);
  const send = sendRules ?? (() => {});
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const board = snap.rules?.boards?.[viewer];
  const foe = w.order.find((s) => s !== viewer);
  const myTurn = live && w.step === 'ask' && w.turn === viewer;
  const answering = live && w.step === 'answer' && w.ask!.seat !== viewer && !!board;
  const pick = myTurn && naming;
  const ended = w.step === 'reveal' || w.step === 'over';
  const mine = w.log.filter((q) => q.seat === viewer);
  const recent = w.log.slice(-3).reverse();

  let status: ReactNode;
  if (ended && w.last) status = `${name(w.last.by)} said ${WHO_FACES[w.last.guess]!.name}: ${w.last.winner === w.last.by ? 'right' : 'wrong'}! ${name(w.last.winner)} ${w.last.winner === viewer ? 'win' : 'wins'} the ${w.step === 'over' ? 'game' : 'round'}.`;
  else if (ended) status = 'Game over';
  else if (pick) status = guess === null ? 'Tap the face you think they have. A wrong name loses the round!' : `Is it ${WHO_FACES[guess]!.name}?`;
  else if (myTurn) status = 'Your turn: ask one question, or name them.';
  else if (answering) status = `${name(w.ask!.seat)} asks about your face:`;
  else if (w.step === 'answer') status = `Waiting for ${name(w.order.find((s) => s !== w.ask!.seat)!)} to answer…`;
  else status = w.turn ? `${name(w.turn)} is thinking of a question. Tap faces to turn them down or up.` : 'Picking the faces…';

  return (
    <div className="table fb who">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <PlayerStrip label={`Rounds won, first to ${w.target}; faces left`}>
          {w.order.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={w.turn === s} score={w.target > 1 ? (w.wins[s] ?? 0) : undefined} scoreTitle="Rounds won" badge={`${w.left[s] ?? 24} left`} />
          ))}
        </PlayerStrip>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <div className="who-head">
        {board && <Portrait n={board.face} note="Your secret face" />}
        <StatusLine>{status}</StatusLine>
        {ended && w.last && foe && w.last.faces[foe] !== undefined && <Portrait n={w.last.faces[foe]!} note={`${name(foe)} had`} />}
      </div>
      {answering && (
        <>
          <p className="who-q">{w.ask!.trait !== undefined ? WHO_TRAITS[w.ask!.trait]!.ask : (w.ask!.text ?? 'They are asking out loud. Listen, then answer.')}</p>
          <div className="who-yesno">
            <button type="button" className="btn primary-btn" onClick={() => send({ type: 'who', act: 'yes' })}>
              Yes
            </button>
            <button type="button" className="btn" onClick={() => send({ type: 'who', act: 'no' })}>
              No
            </button>
          </div>
        </>
      )}
      {recent.length > 0 && (
        <Recap label="Latest answers">
          {recent.map((q, i) => (
            <p key={w.log.length - i}>
              {name(q.seat)}: {question(q)} <strong>{q.yes ? 'Yes' : 'No'}</strong>
            </p>
          ))}
        </Recap>
      )}
      {board && (
        <ul className="who-grid" aria-label="The 24 faces">
          {WHO_FACES.map((f, n) => {
            const down = board.down.includes(n);
            return (
              <li key={f.name}>
                <button
                  type="button"
                  className={`who-card${down ? ' down' : ''}${guess === n && pick ? ' picked' : ''}`}
                  disabled={!live || ended}
                  aria-label={`${f.name}${down ? ', turned down' : ''}`}
                  aria-pressed={pick ? guess === n : down}
                  onClick={() => (pick ? setGuess(n) : send({ type: 'who', act: 'flip', n }))}
                >
                  <WhoFace face={f} n={n} />
                  <span>{f.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {myTurn && <Ask asked={mine.flatMap((q) => (q.trait === null ? [] : [q.trait]))} naming={naming} bot={local?.bot} onNaming={(on) => (setNaming(on), setGuess(null))} send={send} />}
      {pick && guess !== null && (
        <ActionDock>
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'who', act: 'guess', n: guess })}>
            Yes, it’s {WHO_FACES[guess]!.name}
          </button>
        </ActionDock>
      )}
      {live && w.step === 'reveal' && board && (
        <ActionDock>
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            Next round
          </button>
        </ActionDock>
      )}
    </div>
  );
}

/** Game over: rounds won, and the last faces. */
export function WhoStandings({ snap, viewer }: ResultProps) {
  const w = snap.rules?.who;
  if (w?.step !== 'over') return null;
  const rows = [...w.order].sort((a, b) => (w.wins[b] ?? 0) - (w.wins[a] ?? 0)).map((s) => [s, `${seatName(snap, viewer, s)}${w.last ? ` (${WHO_FACES[w.last.faces[s]!]!.name})` : ''}`, w.wins[s] ?? 0] as const);
  return <Standings rows={rows} ranked />;
}
