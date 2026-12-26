'use client';
// Kaali Teeri (auction trick game) table parts: the bid strip, bidding panel, trump / partner pickers, hand result and end result.
import { type RedactedEvent, type RulesIntent, type RulesView, type SeatId, type Snapshot, type Suit, type ViewCard, counterKey, parseCardId, zoneKey } from '@cardtable/schema';
import { PICK_SECONDS } from '@cardtable/rules';
import { useEffect, useState } from 'react';
import { CardFace } from './Card';
import { pickDeadline } from './hints';
import { Countdown } from './Rounds';
import { COLOURS, codeText, handRef, isColourDeck, isVisible, seatName, suitSymbol, trickPattern } from './model';

export type Auction = NonNullable<RulesView['auction']>;
const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
const HIGH = ['A', 'K', 'Q', 'J', '10'];
const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
const HAND_RESULT_MS = 2600;

const pts = (snap: Snapshot, s: SeatId) => snap.counters[counterKey({ counter: 'points', seat: s })] ?? 0;
const team = (a: Auction) => (a.bidder ? [a.bidder, ...a.partners] : []);
const teamPoints = (snap: Snapshot, a: Auction) => team(a).reduce((n, s) => n + pts(snap, s), 0);
const myCards = (snap: Snapshot, viewer: SeatId): ViewCard[] => {
  const h = handRef(snap, viewer);
  return h ? (snap.zones[zoneKey(h)]?.cards ?? []) : [];
};
const holds = (snap: Snapshot, viewer: SeatId, code: string) => myCards(snap, viewer).some((c) => isVisible(c) && c.id.startsWith(`${code}#`));

/** The header strip: "Bid: Asha 165 · Trump ♥ · Partners: A♠, K♥ (Ravi)", then the running points. */
export function AuctionStrip({ snap, viewer, a, log }: { snap: Snapshot; viewer: SeatId; a: Auction; log: RedactedEvent[] }) {
  const rv = snap.rules!;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  if (rv.phase === 'bid')
    return (
      <div className="kt-strip" role="status" aria-label="Bid">
        <span className="kt-item">
          {a.high ? (
            <>
              High: <strong>{name(a.bidder!)} {a.high}</strong>
            </>
          ) : (
            <>
              Opening: <strong>{a.opening}</strong>
            </>
          )}
        </span>
      </div>
    );
  const tp = teamPoints(snap, a);
  const all = snap.seats.filter((s) => s.plays).reduce((n, s) => n + pts(snap, s.id), 0);
  return (
    <div className="kt-strip" role="status" aria-label="Bid">
      <span className="kt-item">
        <strong>{name(a.bidder!)} {a.high}</strong>
      </span>
      <span className="kt-item">
        <strong className={`kt-suit${rv.trump === 'H' || rv.trump === 'D' ? ' red' : ''}`}>{rv.trump ? suitSymbol(rv.trump) : '…'}</strong>
      </span>
      <span className="kt-item">
        Partner{a.partnerCount > 1 ? 's' : ''} <strong>{a.partnerCards.length ? a.partnerCards.map(codeText).join(', ') : '…'}</strong>
      </span>
      {rv.prompt && (
        <span className="kt-item kt-clock">
          <Countdown deadline={pickDeadline(log)} seconds={PICK_SECONDS} label={(n) => `${n}s`} />
        </span>
      )}
      {rv.phase !== 'chooseTrump' && (
        <>
        <span className="kt-item kt-score" aria-label="Points">
          Bid team <strong>{tp}</strong>/{a.high! + 1} · Others <strong>{all - tp}</strong>
        </span>
          <span className="kt-item kt-stakes">If made: bidder +{2 * a.high!}, partners +{a.high}. If missed: bidder −{a.high}, others +{a.high}.</span>
        </>
      )}
    </div>
  );
}

/** Your bid: Pass, or Bid N with − / +5 to change N. */
export function BidPanel({ a, onBid, onPass }: { a: Auction; onBid: (n: number) => void; onPass: () => void }) {
  const least = a.high === null ? a.opening : a.high + a.step;
  const [amount, setAmount] = useState(least);
  useEffect(() => setAmount(least), [least]);
  return (
    <div className="kt-bid" role="group" aria-label="Your bid">
      <button type="button" className="btn kt-pass" onClick={onPass}>
        Pass
      </button>
      <div className="kt-stepper">
        <button type="button" className="btn small" aria-label="Bid less" disabled={amount <= least} onClick={() => setAmount(amount - a.step)}>
          −
        </button>
        <button type="button" className="btn primary-btn kt-bid-btn" onClick={() => onBid(amount)}>
          Bid {amount}
        </button>
        <button type="button" className="btn small" aria-label={`Bid ${a.step} more`} disabled={amount + a.step > a.max} onClick={() => setAmount(amount + a.step)}>
          +{a.step}
        </button>
      </div>
    </div>
  );
}

/** Bid winner, step 1: trump. Each suit shows how many of its cards you hold. */
/** The bid winner's clock: PICK_SECONDS for trump and partners together, then the app picks for them. */
const PickClock = ({ log }: { log: RedactedEvent[] }) => (
  <p className="kt-pop-clock">
    <Countdown deadline={pickDeadline(log)} seconds={PICK_SECONDS} label={(n) => `${n}s`} />
  </p>
);

/** Also the Last Card suit picker after an 8 (no auction: no clock). */
export function TrumpPicker({ snap, viewer, a, log, onPick, title = 'Pick trump' }: { snap: Snapshot; viewer: SeatId; a?: Auction; log: RedactedEvent[]; onPick: (s: Suit) => void; title?: string }) {
  const cards = myCards(snap, viewer).filter(isVisible).map((c) => parseCardId(c.id));
  return (
    <div className="kt-pop" role="dialog" aria-label={title}>
      <p className="kt-pop-head">{title}</p>
      {a && <PickClock log={log} />}
      <div className="kt-suits">
        {SUITS.map((s) => {
          const n = cards.filter((c) => c.suit === s).length;
          // The colour deck's colours ride on the suits: same answer, shown as colour + glyph.
          const col = isColourDeck(snap.def) ? COLOURS[s] : null;
          return (
            <button
              key={s}
              type="button"
              className={`btn kt-suit-btn${col ? ` cc-pick ${col.cls}` : s === 'H' || s === 'D' ? ' red' : ''}`}
              aria-label={`${col ? col.name : SUIT_NAME[s]} (you hold ${n})`}
              onClick={() => onPick(s)}
            >
              <span className="kt-big">{col ? col.glyph : suitSymbol(s)}</span>
              {col && <span className="kt-n">{col.name}</span>}
              <span className="kt-n">{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Bid winner, step 2: call partner cards you don't hold (high cards only: that is what anyone calls). */
export function PartnerPicker({ snap, viewer, a, log, onCall }: { snap: Snapshot; viewer: SeatId; a: Auction; log: RedactedEvent[]; onCall: (codes: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (code: string) => setPicked(picked.includes(code) ? picked.filter((c) => c !== code) : picked.length < a.partnerCount ? [...picked, code] : [...picked.slice(1), code]);
  const n = a.partnerCount;
  return (
    <div className="kt-pop" role="dialog" aria-label="Call partner cards">
      <p className="kt-pop-head">
        Call {n} partner{n > 1 ? 's' : ''}
      </p>
      <PickClock log={log} />
      <div className="kt-grid">
        {SUITS.map((s) => (
          <div key={s} className="kt-row">
            {HIGH.map((r) => {
              const code = `${r}${s}`;
              const mine = holds(snap, viewer, code);
              return (
                <button
                  key={code}
                  type="button"
                  className={`chip kt-card${s === 'H' || s === 'D' ? ' red' : ''}`}
                  aria-pressed={picked.includes(code)}
                  disabled={mine}
                  title={mine ? 'You hold this card' : undefined}
                  onClick={() => toggle(code)}
                >
                  {codeText(code)}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <button type="button" className="btn primary-btn kt-confirm" disabled={picked.length !== n} onClick={() => onCall(picked)}>
        {picked.length === n ? `Call ${picked.map(codeText).join(', ')}` : `Pick ${n - picked.length} more`}
      </button>
    </div>
  );
}

/** The last finished hand, read from the log: who won it, its cards and points. */
export interface HandResult {
  seq: number;
  winner: SeatId;
  cards: string[];
  points: number;
  /** Seats revealed as partners by this hand. */
  revealed: SeatId[];
}

export function lastHand(snap: Snapshot, log: RedactedEvent[]): HandResult | null {
  const t = trickPattern(snap.def);
  const trick = t?.trickZone ?? 'trick';
  const i = log.findLastIndex((e) => e.kind === 'moved' && e.from.zone === trick && !!e.to.seat);
  if (i < 0) return null;
  const ev = log[i] as Extract<RedactedEvent, { kind: 'moved' }>;
  const n = ev.cards.length;
  const plays = log.slice(0, i).filter((e): e is Extract<RedactedEvent, { kind: 'moved' }> => e.kind === 'moved' && e.to.zone === trick).slice(-n);
  const counter = log.slice(0, i).findLast((e): e is Extract<RedactedEvent, { kind: 'counter' }> => e.kind === 'counter' && e.counter.counter === 'points');
  const pointsHere = counter && counter.counter.seat === ev.to.seat && log.indexOf(counter) > log.indexOf(plays[0]!) ? counter.delta : 0;
  const rules = log.slice(0, i).filter((e): e is Extract<RedactedEvent, { kind: 'rules' }> => e.kind === 'rules');
  const before = rules.filter((e) => e.seq < (plays[0]?.seq ?? 0)).at(-1)?.view.auction?.partners ?? [];
  const after = rules.at(-1)?.view.auction?.partners ?? [];
  return {
    seq: ev.seq,
    winner: ev.to.seat!,
    cards: plays.flatMap((p) => p.cards.filter(isVisible).map((c) => c.id)),
    points: pointsHere,
    revealed: after.filter((s) => !before.includes(s)),
  };
}

/** "Ravi wins the hand · +25", with the cards, for a moment after each hand. */
export function HandToast({ snap, viewer, log }: { snap: Snapshot; viewer: SeatId; log: RedactedEvent[] }) {
  const h = lastHand(snap, log);
  const [done, setDone] = useState(() => h?.seq ?? 0); // not on first render: only hands finished while you watch
  useEffect(() => {
    if (!h || h.seq <= done) return;
    const t = setTimeout(() => setDone(h.seq), HAND_RESULT_MS);
    return () => clearTimeout(t);
  }, [h?.seq, done]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!h || h.seq <= done || snap.phase !== 'playing') return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const bidder = snap.rules?.auction?.bidder;
  // Judgement calls them tricks, and the winner's count against their bid is what matters.
  const b = snap.rules?.bids;
  const bid = b?.bids[h.winner];
  const tricks = !!b || !!snap.rules?.hearts || !!snap.rules?.whist;
  return (
    <div className="kt-hand" role="status" aria-label="Hand result" onClick={() => setDone(h.seq)}>
      <p className="kt-hand-head">
        {name(h.winner)} {h.winner === viewer ? 'win' : 'wins'} the {tricks ? 'trick' : 'hand'}
        {h.points ? ` · +${h.points}` : ''}
      </p>
      <div className="kt-hand-cards">
        {h.cards.map((id) => (
          <span key={id} className="card static">
            <CardFace card={{ id, faceUp: true }} />
          </span>
        ))}
      </div>
      {bid !== undefined && (
        <p className="kt-hand-sub">
          {b!.won[h.winner] ?? 0} won so far · bid {bid}
        </p>
      )}
      {h.revealed.map((s) => (
        <p key={s} className="kt-reveal">
          {name(s)} {s === viewer ? 'are' : 'is'} {bidder ? `${bidder === viewer ? 'your' : `${name(bidder)}’s`}` : 'a'} partner!
        </p>
      ))}
    </div>
  );
}

/** "You hold K♥: you are secretly on Asha's team." Only you see this. */
export function SecretNote({ snap, viewer, a }: { snap: Snapshot; viewer: SeatId; a: Auction }) {
  // A card whose first copy is already out (two decks) no longer makes anyone a partner.
  const mine = a.partnerCards.filter((c) => holds(snap, viewer, c) && !a.spent?.includes(c));
  if (!mine.length || !a.bidder || a.bidder === viewer || a.partners.includes(viewer)) return null;
  const who = seatName(snap, viewer, a.bidder);
  if (snap.def.deck.base === 'standard52' && snap.def.deck.copies > 1)
    return (
      <p className="kt-secret">
        Secret: {mine.map(codeText).join(', ')} · play it first to join {who}
      </p>
    );
  return (
    <p className="kt-secret">
      Secret: you’re on {who}’s team ({mine.map(codeText).join(', ')})
    </p>
  );
}

/** End of the round: did the bid team make it, and everyone's score. */
export function AuctionResult({ snap, viewer, a, brief = false }: { snap: Snapshot; viewer: SeatId; a: Auction; brief?: boolean }) {
  if (!a.bidder || a.high === null) return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const tp = teamPoints(snap, a);
  const made = tp > a.high;
  const members = team(a);
  const onTeam = members.includes(viewer);
  const players = snap.seats.filter((s) => s.plays);
  return (
    <div className={`kt-result ${made ? 'made' : 'missed'}`} aria-label="Result">
      <p className="kt-result-head">{made ? 'The bid team made it!' : 'The bid team fell short!'}</p>
      <p className="kt-result-line">
        {members.map(name).join(' + ')} took <strong>{tp}</strong> points. They needed more than {a.high}.
      </p>
      {players.some((s) => s.id === viewer) && <p className="kt-result-you">{onTeam === made ? 'Your side won!' : 'Your side lost.'}</p>}
      {!brief && <table className="kt-scores">
        <tbody>
          {players.map((s) => {
            const score = snap.counters[counterKey({ counter: 'score', seat: s.id })] ?? 0;
            return (
              <tr key={s.id} className={members.includes(s.id) ? 'bid-team' : undefined}>
                <td>
                  {name(s.id)}
                  {s.id === a.bidder ? ' (bid)' : members.includes(s.id) ? ' (partner)' : ''}
                </td>
                <td>{pts(snap, s.id)} pts</td>
                <td className="kt-delta">{score > 0 ? `+${score}` : score}</td>
              </tr>
            );
          })}
        </tbody>
      </table>}
    </div>
  );
}

/** Everything the bid winner and the bidders send. */
export const auctionSend = (sendRules: ((i: RulesIntent) => void) | undefined) => ({
  bid: (amount: number) => sendRules?.({ type: 'bid', amount }),
  pass: () => sendRules?.({ type: 'pass' }),
  trump: (suit: Suit) => sendRules?.({ type: 'chooseTrump', suit }),
  partners: (cards: string[]) => sendRules?.({ type: 'callPartners', cards }),
});

/** Game over before the first score sheet: the winning bid and how it went. */
export function AuctionOutcome({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const a = snap.rules?.auction;
  return a && !snap.rules?.history?.length ? <AuctionResult snap={snap} viewer={viewer} a={a} /> : null;
}
