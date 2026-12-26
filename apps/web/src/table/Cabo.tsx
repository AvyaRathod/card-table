'use client';
import { caboAction, caboValue } from '@cardtable/rules';
import type { CardId, RulesIntent, RulesView, SeatId, Snapshot } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import { CardFace } from './Card';
import { cardText, hueOf, initials, seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, Standings, StatusLine } from './party';

type View = NonNullable<RulesView['cabo']>;
type Mine = NonNullable<RulesView['caboMine']>[string];
type Spot = { seat: SeatId; slot: number };
type Act = Extract<RulesIntent, { type: 'cabo' }>['act'];

const ACTION: Record<'peek' | 'spy' | 'swap', { name: string; about: string }> = {
  peek: { name: 'Peek', about: 'look at one of your own cards' },
  spy: { name: 'Spy', about: "look at another player's card" },
  swap: { name: 'Swap', about: 'swap one of your cards with another player’s, without looking' },
};
/** How long a peek or spy stays up during play (the cards are yours to remember). */
const GLIMPSE_MS = 4000;
const same = (a: Spot, b: Spot) => a.seat === b.seat && a.slot === b.slot;

/** One card: its face (with its points) when you may see it, else the back. Tappable when `onTap` is given. */
function CaboCard({ id, label, picked, ring, onTap, disabled }: { id: CardId | null; label: string; picked?: boolean; ring?: boolean; onTap?: () => void; disabled?: boolean }) {
  const face = id ? (
    <>
      <CardFace card={{ id, faceUp: true }} />
      <span className="cb-points" aria-hidden="true">
        {caboValue(id)}
      </span>
    </>
  ) : (
    <CardFace card={{ hidden: true }} />
  );
  const cls = `cb-card${id ? ' up' : ''}${picked ? ' picked' : ''}${ring ? ' ring' : ''}`;
  const name = id ? `${label}: ${cardText(id)}, ${caboValue(id)} points` : label;
  return onTap ? (
    <button type="button" className={cls} aria-label={name} aria-pressed={picked} disabled={disabled} onClick={onTap}>
      {face}
    </button>
  ) : (
    <span className={cls} role="img" aria-label={name}>
      {face}
    </span>
  );
}

/** Who won the game, and everyone's total (game over overlay). */
export function CaboStandings({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const c = snap.rules?.cabo;
  if (!c) return null;
  const rows = [...c.order].sort((a, b) => (c.scores[a] ?? 0) - (c.scores[b] ?? 0));
  return <Standings ranked rows={rows.map((s) => [s, seatName(snap, viewer, s), `${c.scores[s] ?? 0} pts`])} />;
}

/** What just happened, in a sentence. */
function lastLine(c: View, name: (s: SeatId) => string): string | null {
  const l = c.last;
  if (!l) return null;
  const who = name(l.seat);
  const n = (s: Spot) => `${s.seat === l.seat ? (who === 'You' ? 'your' : 'their') : `${name(s.seat) === 'You' ? 'your' : `${name(s.seat)}'s`}`} card ${s.slot + 1}`;
  const card = l.card ? cardText(l.card) : '';
  switch (l.kind) {
    case 'draw':
      return `${who} drew from the pile.`;
    case 'take':
      return `${who} took the ${card} from the discard.`;
    case 'replace':
      return `${who} swapped in a card for ${n(l.at[0]!)} and discarded the ${card}.`;
    case 'match':
      return `${who} matched ${l.at.length} cards (${l.shown.map(cardText).join(', ')}) for one!`;
    case 'miss':
      return `${who} tried to match ${l.shown.map(cardText).join(' and ')}. Not a match: they stay, and the turn is lost.`;
    case 'discard':
      return `${who} discarded the ${card}.`;
    case 'peek':
      return `${who} peeked at ${n(l.at[0]!)}.`;
    case 'spy':
      return `${who} spied on ${n(l.at[0]!)}.`;
    case 'swap':
      return `${who} swapped ${n(l.at[0]!)} with ${n(l.at[1]!)}.`;
    case 'skip':
      return `${who} skipped the action.`;
    case 'cabo':
      return `${who} called CABO! Everyone else gets one more turn.`;
    case 'timeout':
      return `Time ran out for ${who}.`;
  }
}

/**
 * Cabo: everyone's face-down cards round the table, the draw and discard piles in the middle and your own cards at the
 * bottom. You see a card only when the rules let you (your first look, a peek or spy, for a moment; in easy mode, every
 * card you have seen stays up), then the one thing to do now in the dock.
 */
export function Cabo({ snap, viewer, sendRules, hostMenu }: { snap: Snapshot; viewer: SeatId; sendRules?: (i: RulesIntent) => void; hostMenu?: ReactNode }) {
  const c = snap.rules?.cabo;
  const me: Mine = snap.rules?.caboMine?.[viewer] ?? { drawn: null, glimpse: [], known: [] };
  const [picked, setPicked] = useState<number[]>([]);
  const [theirs, setTheirs] = useState<Spot | null>(null);
  const [hideGlimpse, setHideGlimpse] = useState<string | null>(null);
  const glimpseKey = JSON.stringify(me.glimpse);
  const turnKey = `${c?.round}:${c?.turns}:${c?.stage}`;
  // A new turn or stage clears your selection.
  useEffect(() => {
    setPicked([]);
    setTheirs(null);
  }, [turnKey]);
  // During play a peek or spy shows for a moment, then turns back down.
  useEffect(() => {
    if (c?.step !== 'play' || !me.glimpse.length) return;
    const t = setTimeout(() => setHideGlimpse(glimpseKey), GLIMPSE_MS);
    return () => clearTimeout(t);
  }, [glimpseKey, c?.step, me.glimpse.length]);
  if (!c) return null;

  const name = (s: SeatId) => seatName(snap, viewer, s);
  const send = (act: Act, more: Omit<Extract<RulesIntent, { type: 'cabo' }>, 'type' | 'act'> = {}) => sendRules?.({ type: 'cabo', act, ...more });
  const playing = c.order.includes(viewer);
  const myTurn = c.step === 'play' && c.turn === viewer;
  const glimpse = hideGlimpse === glimpseKey && c.step === 'play' ? [] : me.glimpse;
  const shown = (s: Spot): CardId | null =>
    c.result && c.step !== 'peek' ? (c.result.hands[s.seat]?.[s.slot] ?? null)
    : (glimpse.find((g) => same(g, s))?.card ?? me.known.find((k) => same(k, s))?.card ?? (c.last?.kind === 'miss' ? (c.last.shown[c.last.at.findIndex((a) => same(a, s))] ?? null) : null));
  const ringed = (s: Spot) => !!c.last && c.last.seat !== viewer && ['replace', 'match', 'miss', 'peek', 'spy', 'swap'].includes(c.last.kind) && c.last.at.some((a) => same(a, s));
  const others = c.order.filter((s) => s !== viewer);
  // Opponents in turn order after you, so the table reads clockwise.
  const at = c.order.indexOf(viewer);
  const around = at < 0 ? others : [...c.order.slice(at + 1), ...c.order.slice(0, at)];
  const mySlots = c.slots[viewer] ?? [];
  const peeking = c.step === 'peek' && playing && !c.ready.includes(viewer);
  const need = c.cards / 2;
  const drawnAction = me.drawn && c.from === 'draw' ? caboAction(me.drawn) : null;

  // What a tap on a card does now.
  const tapMine = (slot: number) => {
    if (peeking) return send('look', { slot });
    if (!myTurn) return;
    if (c.stage === 'drawn') return setPicked((p) => (p.includes(slot) ? p.filter((x) => x !== slot) : [...p, slot]));
    if (c.stage === 'action' && c.action === 'peek') return send('look', { slot });
    if (c.stage === 'action' && c.action === 'swap') return setPicked((p) => (p[0] === slot ? [] : [slot]));
  };
  const tapTheirs = (s: Spot) => {
    if (!myTurn || c.stage !== 'action') return;
    if (c.action === 'spy') return send('look', { seat: s.seat, slot: s.slot });
    if (c.action === 'swap') setTheirs((t) => (t && same(t, s) ? null : s));
  };
  const canTapMine = peeking || (myTurn && (c.stage === 'drawn' || (c.stage === 'action' && c.action !== 'spy')));
  const canTapTheirs = myTurn && c.stage === 'action' && (c.action === 'spy' || c.action === 'swap');

  const instruction =
    c.step === 'over' ? 'Game over.'
    : c.step === 'reveal' ? (c.result?.kamikaze ? `Kamikaze! ${name(c.result.kamikaze)} scores 0 and everyone else 50.` : `Round ${c.round} over: ${c.result?.winner ? `${name(c.result.winner)} ${name(c.result.winner) === 'You' ? 'win' : 'wins'} it` : 'scores are in'}.`)
    : c.step === 'peek'
      ? !playing ? 'Everyone is looking at their cards.'
        : c.ready.includes(viewer) ? `Waiting for ${c.order.length - c.ready.length} more to memorise their cards…`
        : me.glimpse.length < need ? `Tap ${need - me.glimpse.length === need ? need : need - me.glimpse.length} of your cards to look at ${me.glimpse.length ? 'one more' : 'them'}. Remember them: you can’t look again!`
        : 'Remember these! Tap Ready when you have them.'
    : !myTurn ? `${c.turn ? name(c.turn) : '…'}’s turn.${c.caller ? ` ${name(c.caller)} called Cabo: last turns!` : ''}`
    : c.stage === 'start' ? (c.caller ? 'Your last turn! Draw a card or take the discard.' : 'Your turn: draw a card, take the discard, or call Cabo.')
    : c.stage === 'drawn'
      ? c.from === 'discard' ? 'Tap the card (or matching cards) it replaces.'
        : `Keep it: tap the card${picked.length ? '' : ' (or matching cards)'} it replaces. Or discard it${drawnAction ? ` and ${ACTION[drawnAction].about}` : ''}.`
    : c.action === 'peek' ? 'Peek: tap one of your cards.'
    : c.action === 'spy' ? "Spy: tap another player's card."
    : !picked.length ? 'Swap: tap one of your cards, then one of theirs.'
    : !theirs ? "Now tap another player's card."
    : 'Tap Swap to trade them, unseen.';

  const last = lastLine(c, name);
  const keepLabel = picked.length > 1 ? `Match ${picked.length} cards` : 'Swap in';

  return (
    <div className="table cabo">
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <ul className="fb-scores" aria-label="Scores">
          {c.order.map((s) => (
            <PlayerChip key={s} name={name(s)} me={s === viewer} lead={c.turn === s} score={c.scores[s] ?? 0} scoreTitle="points (lowest wins)" badge={c.caller === s && 'Cabo!'} done={c.step === 'peek' && c.ready.includes(s) && 'ready'} />
          ))}
        </ul>
      </PartyTop>

      <section className="cb-felt" aria-label="Table">
        <div className="cb-opps">
          {around.map((s) => (
            <div key={s} className={`cb-seat${c.turn === s ? ' turn' : ''}`}>
              <div className="cb-who">
                <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(name(s)) }}>
                  {initials(name(s))}
                </span>
                <span>{name(s)}</span>
                {c.caller === s && <span className="cb-called">Cabo!</span>}
              </div>
              <div className="cb-row">
                {(c.slots[s] ?? []).map((has, slot) =>
                  has ? (
                    <CaboCard
                      key={slot}
                      id={shown({ seat: s, slot })}
                      label={`${name(s)}'s card ${slot + 1}`}
                      ring={ringed({ seat: s, slot })}
                      picked={!!theirs && same(theirs, { seat: s, slot })}
                      {...(canTapTheirs ? { onTap: () => tapTheirs({ seat: s, slot }) } : {})}
                    />
                  ) : (
                    <span key={slot} className="cb-gap" aria-hidden="true" />
                  ),
                )}
              </div>
              {c.result && c.step !== 'peek' && (
                <small className="cb-sum">
                  {c.result.sums[s]} in hand · {c.result.points[s]! > 0 ? `+${c.result.points[s]}` : '0'}
                </small>
              )}
            </div>
          ))}
        </div>

        <div className="cb-middle">
          <div className="cb-pile">
            <CaboCard id={null} label={`Draw pile, ${c.piles.draw} cards`} {...(myTurn && c.stage === 'start' ? { onTap: () => send('draw') } : {})} />
            <small>Draw · {c.piles.draw}</small>
          </div>
          <div className="cb-pile">
            {c.discard ? <CaboCard id={c.discard} label="Discard pile" {...(myTurn && c.stage === 'start' ? { onTap: () => send('take') } : {})} /> : <span className="cb-gap" />}
            <small>Discard</small>
          </div>
          {me.drawn && (
            <div className="cb-pile cb-drawn">
              <CaboCard id={me.drawn} label="You drew" />
              <small>{drawnAction ? `${caboValue(me.drawn)} pts · ${ACTION[drawnAction].name}` : `${caboValue(me.drawn)} pts`}</small>
            </div>
          )}
        </div>

        {last && c.step === 'play' && <p className="cb-last">{last}</p>}

        {playing && (
          <div className={`cb-seat mine${c.turn === viewer ? ' turn' : ''}`}>
            <div className="cb-row big">
              {mySlots.map((has, slot) =>
                has ? (
                  <CaboCard
                    key={slot}
                    id={shown({ seat: viewer, slot })}
                    label={`Your card ${slot + 1}`}
                    ring={ringed({ seat: viewer, slot })}
                    picked={picked.includes(slot)}
                    {...(canTapMine ? { onTap: () => tapMine(slot) } : {})}
                  />
                ) : (
                  <span key={slot} className="cb-gap" aria-hidden="true" />
                ),
              )}
            </div>
            <div className="cb-who">
              <span>Your cards</span>
              {c.result && c.step !== 'peek' && (
                <small className="cb-sum">
                  {c.result.sums[viewer]} in hand · {c.result.points[viewer]! > 0 ? `+${c.result.points[viewer]}` : '0'}
                </small>
              )}
            </div>
          </div>
        )}
      </section>

      <StatusLine>{instruction}</StatusLine>
      {c.step === 'reveal' && c.result && (
        <section className="nhie-last cb-result" aria-label="Round result">
          <strong>Round {c.result.round}</strong>
          <Standings
            rows={[...c.order]
              .sort((a, b) => (c.scores[a] ?? 0) - (c.scores[b] ?? 0))
              .map((s) => [s, `${name(s)}${c.result!.caller === s ? ' (called Cabo)' : ''}`, `${c.result!.points[s]! > 0 ? `+${c.result!.points[s]}` : '0'} → ${c.scores[s]}${c.result!.halved.includes(s) ? ' (hit 100: back to 50!)' : ''}`])}
          />
          <small>First past {c.target} ends the game. Lowest total wins.</small>
        </section>
      )}

      <ActionDock>
        {peeking && me.glimpse.length >= need && (
          <button type="button" className="btn primary-btn" onClick={() => send('ready')}>
            Ready
          </button>
        )}
        {myTurn && c.stage === 'start' && (
          <>
            <button type="button" className="btn primary-btn" onClick={() => send('draw')}>
              Draw a card
            </button>
            {c.discard && (
              <button type="button" className="btn" onClick={() => send('take')}>
                Take {cardText(c.discard)}
              </button>
            )}
            {!c.caller && (
              <button type="button" className="btn cb-cabo" onClick={() => send('call')}>
                Call Cabo!
              </button>
            )}
          </>
        )}
        {myTurn && c.stage === 'drawn' && (
          <>
            <button type="button" className="btn primary-btn" disabled={!picked.length} onClick={() => send('keep', { slots: picked })}>
              {keepLabel}
            </button>
            {c.from === 'draw' && (
              <button type="button" className="btn" onClick={() => send('discard')}>
                Discard
              </button>
            )}
            {drawnAction && (
              <button type="button" className="btn" onClick={() => send('use')}>
                Discard &amp; {ACTION[drawnAction].name}
              </button>
            )}
          </>
        )}
        {myTurn && c.stage === 'action' && (
          <>
            {c.action === 'swap' && (
              <button type="button" className="btn primary-btn" disabled={!picked.length || !theirs} onClick={() => theirs && send('swap', { slot: picked[0]!, seat: theirs.seat, other: theirs.slot })}>
                Swap
              </button>
            )}
            <button type="button" className="btn" onClick={() => send('skip')}>
              Skip {c.action && ACTION[c.action].name.toLowerCase()}
            </button>
          </>
        )}
        {c.step === 'reveal' && snap.seats.find((s) => s.id === viewer)?.role === 'gm' && (
          <button type="button" className="btn primary-btn" onClick={() => send('next')}>
            Next round
          </button>
        )}
        {c.step === 'reveal' && snap.seats.find((s) => s.id === viewer)?.role !== 'gm' && <p className="muted">Waiting for the host to deal the next round.</p>}
      </ActionDock>
    </div>
  );
}
