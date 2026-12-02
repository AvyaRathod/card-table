'use client';
import { type GameDef, type GameIntent, type Rank, type RedactedEvent, type RulesIntent, type SeatId, type Snapshot, type ViewCard, type ZoneDef, type ZoneRef, counterKey, zoneKey } from '@cardtable/schema';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { CardFace } from './Card';
import { hint, lastChallenge } from './hints';
import {
  type Action,
  type Selection,
  can,
  cardActions,
  cardText,
  claimPattern,
  claimText,
  describe,
  fanRows,
  handRef,
  isVisible,
  pileActions,
  rankName,
  sameZone,
  seatName,
  sortedOrder,
  toPick,
  zoneHelp,
  zoneLabel,
} from './model';
import { RulesSheet } from './Rules';

export interface TableProps {
  def: GameDef;
  snapshot: Snapshot;
  viewer: SeatId;
  send: (intent: GameIntent) => void;
  /** Rules answers (claim, challenge, pass, chooseSuit…), for games with `turn`/`rules`. */
  sendRules?: (intent: RulesIntent) => void;
  log?: RedactedEvent[];
  /** Live connection per seat (online rooms); omitted = unknown, no dot shown. */
  online?: Record<SeatId, boolean>;
  /** Host-only menu, shown in the guide bar next to Rules. */
  hostMenu?: ReactNode;
  /** Show the first-game tour (default true). */
  coach?: boolean;
}

const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const COACH_KEY = 'cardtable.coach.v1';
const COACH = [
  { at: 'mine', title: 'Your cards', text: 'Your cards are at the bottom. Only you can see them. Tap a card and buttons appear telling you what you can do with it.' },
  { at: 'table', title: 'The table', text: 'Piles everyone shares are in the middle. Each one says what it is for. Tap a pile to see what you can do with it.' },
  { at: 'guide', title: 'What to do now', text: 'This line always tells you whose turn it is and what to do next. Forgot the rules? Tap Rules any time.' },
] as const;

type Focus = { sel: Selection; pile?: false } | { pile: ZoneRef; sel?: undefined } | null;

/** The table screen (R5–R8): a "what to do now" line, opponents, shared piles, your cards, and a named-action bar. */
export function Table({ def, snapshot: snap, viewer, send, sendRules, log = [], online, hostMenu, coach = true }: TableProps) {
  const [focus, setFocus] = useState<Focus>(null);
  const [claiming, setClaiming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tour, setTour] = useState(-1);
  const closeRules = useCallback(() => setRulesOpen(false), []);

  const players = snap.seats.filter((s) => s.plays);
  const me = players.findIndex((s) => s.id === viewer);
  const opponents = me < 0 ? players : [...players.slice(me + 1), ...players.slice(0, me)]; // clockwise from the seat after you
  const eachZones = def.zones.filter((z) => z.owner === 'each');
  const hand = handRef(snap, viewer);
  const hasHand = !!hand;
  const cardsOf = (ref: ZoneRef): ViewCard[] => snap.zones[zoneKey(ref)]?.cards ?? [];
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const h = hint(snap, viewer, log);
  const rv = snap.rules;
  const claim = claimPattern(def);
  const challenge = claim ? lastChallenge(log) : null;
  const firstView = !log.some((e) => e.actor === viewer);

  // First game on this device: a 3-step tour. Storage can throw (private mode); then just skip it.
  useEffect(() => {
    if (!coach || !hasHand) return; // the tour points at your cards; Solitaire has none
    try {
      if (!localStorage.getItem(COACH_KEY)) setTour(0);
    } catch {}
  }, [coach, hasHand]);
  useEffect(() => {
    if (tour < 0) return;
    const at = { mine: '.mine', table: '.table-area', guide: '.guide' }[COACH[tour]!.at];
    document.querySelector(at)?.scrollIntoView?.({ block: 'center' });
  }, [tour]);
  const endTour = () => {
    setTour(-1);
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {}
  };

  // A changed table can make the current selection stale.
  useEffect(() => {
    setFocus(null);
    setClaiming(false);
  }, [snap.seq]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const clear = () => (setFocus(null), setClaiming(false));
  const run = (a: Action) => {
    if (a.claim) return setClaiming(true);
    if (a.intent) send(a.intent);
    clear();
  };
  const sel = focus?.sel ?? null;
  const solo = !hand; // no hand (Solitaire): tapping a pile picks up its top card
  const actions: Action[] = focus
    ? focus.sel
      ? [...cardActions(snap, viewer, focus.sel), ...(solo && def.zones.find((z) => z.id === focus.sel.ref.zone)?.layout === 'stack' ? pileActions(snap, viewer, focus.sel.ref) : [])]
      : pileActions(snap, viewer, focus.pile)
    : [];

  const tapZone = (ref: ZoneRef, z: ZoneDef) => {
    setNotice(null);
    if (sel && !sameZone(sel.ref, ref)) {
      // Shortcut: tap a pile to send the selected cards there, if that is one of the offered actions.
      const a = cardActions(snap, viewer, sel).find((a) => a.to && sameZone(a.to, ref));
      if (a) return run(a);
      setNotice(`You can't put those cards on ${zoneLabel(snap, viewer, ref)}.`);
      return clear();
    }
    if (focus && ((focus.sel && sameZone(focus.sel.ref, ref)) || (focus.pile && sameZone(focus.pile, ref)))) return clear();
    if (z.layout !== 'stack') return;
    const top = cardsOf(ref).length - 1;
    if (solo && top >= 0 && can(snap, viewer, ref, 'take', [top])) return setFocus({ sel: { ref, positions: [top] } });
    setFocus({ pile: ref });
  };

  const tapCard = (ref: ZoneRef, z: ZoneDef, pos: number) => {
    setNotice(null);
    if ((sel && !sameZone(sel.ref, ref)) || z.layout === 'stack') return tapZone(ref, z);
    const mineZone = hand && sameZone(hand, ref);
    if (!mineZone && !can(snap, viewer, ref, 'take', [pos]) && !can(snap, viewer, ref, 'look')) {
      setNotice(ref.seat ? `Those are ${name(ref.seat)}'s cards.` : `You can't move cards from ${zoneLabel(snap, viewer, ref)}.`);
      return;
    }
    setClaiming(false);
    // A spread pile (Solitaire column) moves as a run: a card and everything on top of it.
    if (z.layout === 'spread') {
      const n = cardsOf(ref).length;
      const run = Array.from({ length: n - pos }, (_, i) => pos + i);
      return setFocus(sel && sel.positions[0] === pos ? null : { sel: { ref, positions: run } });
    }
    const positions = sel?.positions.includes(pos) ? sel.positions.filter((p) => p !== pos) : [...(sel?.positions ?? []), pos];
    setFocus(positions.length ? { sel: { ref, positions } } : null);
  };

  const zone = (z: ZoneDef, seat: SeatId | undefined, opts: { mini?: boolean } = {}) => {
    const ref: ZoneRef = seat ? { zone: z.id, seat } : { zone: z.id };
    const key = zoneKey(ref);
    const isClaimPile = claim && z.id === (claim.playTo ?? 'centre');
    return (
      <Zone
        key={key}
        z={z}
        label={opts.mini ? (zoneHelp(def, z.id)?.name ?? z.id) : zoneLabel(snap, viewer, ref)}
        purpose={!opts.mini && firstView && !seat ? zoneHelp(def, z.id)?.purpose : undefined}
        badge={isClaimPile && rv?.claim?.rank ? `This round: ${rankName(rv.claim.rank, 2)}` : undefined}
        cards={cardsOf(ref)}
        selected={sel && sameZone(sel.ref, ref) ? sel.positions : []}
        target={!!sel && !sameZone(sel.ref, ref) && cardActions(snap, viewer, sel).some((a) => a.to && sameZone(a.to, ref))}
        focused={!!focus?.pile && sameZone(focus.pile, ref)}
        glow={!focus && h.glow.includes(key)}
        mini={opts.mini}
        onZone={() => tapZone(ref, z)}
        onCard={(p) => tapCard(ref, z, p)}
      />
    );
  };

  // Counters: table ones (Pot) in the middle, per-seat ones (chips, points) on each player.
  const tableCounters = def.counters.filter((c) => c.owner === 'table');
  const seatCounters = def.counters.filter((c) => c.owner === 'each');
  const value = (counter: string, seat?: SeatId) => snap.counters[counterKey({ counter, seat })] ?? 0;
  const betting = seatCounters.some((c) => c.id === 'chips') && tableCounters.some((c) => c.id === 'pot');
  const bet = (n: number) => {
    send({ type: 'counter', counter: { counter: 'chips', seat: viewer }, delta: -n });
    send({ type: 'counter', counter: { counter: 'pot' }, delta: n });
  };
  const takePot = () => {
    const pot = value('pot');
    send({ type: 'counter', counter: { counter: 'pot' }, delta: -pot });
    send({ type: 'counter', counter: { counter: 'chips', seat: viewer }, delta: pot });
  };

  // Your hand's own tools: sort, show, fold.
  const handTools = (): ReactNode[] => {
    if (!hand) return [];
    const cards = cardsOf(hand);
    const out: ReactNode[] = [];
    const btn = (label: string, onClick: () => void) => (
      <button key={label} type="button" className="btn small" onClick={onClick}>
        {label}
      </button>
    );
    if (cards.length > 1 && cards.every(isVisible) && can(snap, viewer, hand, 'reorder')) {
      const ids = cards.map((c) => c.id);
      out.push(btn('Sort by suit', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'suit') })));
      out.push(btn('Sort by rank', () => send({ type: 'sort', zone: hand, order: sortedOrder(ids, 'rank') })));
    }
    if (!claim && cards.some((c) => !isVisible(c) || !c.faceUp) && can(snap, viewer, hand, 'take')) out.push(btn('Show my cards', () => send({ type: 'reveal', zone: hand })));
    for (const z of def.zones) {
      const label = zoneHelp(def, z.id)?.wholeHand;
      if (label && cards.length && z.owner === 'table' && can(snap, viewer, { zone: z.id }, 'put', undefined, false))
        out.push(btn(label, () => confirm(`${label}? You sit out the rest of this round.`) && send({ type: 'move', from: hand, to: { zone: z.id }, cards: toPick(cards, [...cards.keys()]), faceUp: false })));
    }
    return out;
  };

  const lines = log
    .slice(-60)
    .map((e) => ({ seq: e.seq, text: describe(e, snap, viewer), warn: e.kind === 'ruleFlag' && e.verdict === 'warn' }))
    .filter((l) => l.text);
  const pass = rv?.phase === 'play' && snap.turn === viewer && rv.claim && sendRules;
  const nextAfter = (s: SeatId) => {
    const i = players.findIndex((p) => p.id === s);
    return players[(i + 1) % players.length]?.id;
  };

  return (
    <div className={`table game-${def.id}`} data-coach={tour >= 0 ? COACH[tour]!.at : undefined}>
      <div className="guide" role="status" aria-live="polite" aria-label="What to do now">
        <div className="guide-row">
          {h.turn && <span className={`turn-pill${snap.turn === viewer || h.turn.startsWith('Your') ? ' you' : ''}`}>{h.turn}</span>}
          <span className="guide-text">{h.text}</span>
        </div>
        <div className="guide-buttons">
          {h.endTurn && (
            <button type="button" className={`btn${h.done ? ' primary-btn' : ''}`} onClick={() => send({ type: 'endTurn' })}>
              End turn
            </button>
          )}
          {pass && (
            <button type="button" className="btn" onClick={() => sendRules?.({ type: 'pass' })}>
              Pass
            </button>
          )}
          <button type="button" className="btn rules-btn" onClick={() => setRulesOpen(true)} aria-haspopup="dialog">
            Rules
          </button>
          {hostMenu}
        </div>
      </div>

      {claim && rv?.phase === 'window' && rv.claim && (
        <ClaimWindow
          says={`${rv.claim.seat === viewer ? 'You say' : `${name(rv.claim.seat)} says`}: ${claimText(rv.claim.count, rv.claim.rank)}`}
          mine={rv.claim.seat === viewer}
          canAnswer={me >= 0 && rv.claim.seat !== viewer && !rv.passes.includes(viewer) && !!sendRules}
          believed={rv.passes.map(name)}
          next={name(nextAfter(rv.claim.seat) ?? '')}
          onChallenge={() => sendRules?.({ type: 'challenge' })}
          onBelieve={() => sendRules?.({ type: 'pass' })}
        />
      )}
      {challenge && rv?.phase !== 'window' && (
        <div className={`result ${challenge.lied ? 'lied' : 'truth'}`} role="status" aria-label="Bluff call result">
          <p className="result-head">
            {name(challenge.caller)} called bluff on {challenge.claimer === viewer ? "you" : name(challenge.claimer)} (“{challenge.claim}”)
          </p>
          {challenge.cards.length > 0 && (
            <div className="result-cards" aria-label="The cards played">
              {challenge.cards.map((id) => (
                <span key={id} className="card static">
                  <CardFace card={{ id, faceUp: true }} />
                </span>
              ))}
            </div>
          )}
          <p className="result-verdict">
            {challenge.lied ? `${name(challenge.claimer)} ${challenge.claimer === viewer ? 'were' : 'was'} lying` : `${name(challenge.claimer)} told the truth`} —{' '}
            {challenge.taker === viewer ? "you" : name(challenge.taker)} {challenge.taker === viewer ? 'pick' : 'picks'} up {challenge.takerCount} card{challenge.takerCount === 1 ? '' : 's'}.
          </p>
        </div>
      )}

      {opponents.length > 0 && (
        <section className="area opponents-area" aria-label="Other players">
          <h2 className="area-title">Other players</h2>
          <div className="opponents">
            {opponents.map((s) => {
              const held = eachZones.reduce((n, z) => n + cardsOf({ zone: z.id, seat: s.id }).length, 0);
              const handCount = hand ? cardsOf({ zone: hand.zone, seat: s.id }).length : held;
              return (
                <div key={s.id} className={`opponent${snap.turn === s.id ? ' turn' : ''}`}>
                  <div className="opp-name">
                    {online && <span className={`dot${online[s.id] ? ' on' : ''}`} aria-label={online[s.id] ? 'online' : 'offline'} />}
                    <span className="opp-label">{s.name}</span>
                    {s.role === 'gm' && <span className="badge">Host</span>}
                  </div>
                  <div className="opp-meta">
                    {handCount} card{handCount === 1 ? '' : 's'}
                    {seatCounters.map((c) => (
                      <span key={c.id}>
                        {' '}
                        · {value(c.id, s.id)} {c.id}
                      </span>
                    ))}
                  </div>
                  {snap.turn === s.id && <div className="opp-turn">Playing now</div>}
                  {rv?.winners.includes(s.id) && <div className="opp-turn">Winner</div>}
                  {eachZones.map((z) => zone(z, s.id, { mini: true }))}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="area table-area" aria-label="Table">
        <h2 className="area-title">Table</h2>
        <div className="middle">
          {def.zones
            .filter((z) => z.owner === 'table' && !(zoneHelp(def, z.id)?.hideWhenEmpty && !cardsOf({ zone: z.id }).length))
            .map((z) => zone(z, undefined))}
          {tableCounters.map((c) => (
            <div key={c.id} className="counter-tile" aria-label={`${c.id} ${value(c.id)}`}>
              <span className="zone-label">{c.id}</span>
              <span className="counter-value">{value(c.id)}</span>
              {firstView && c.id === 'pot' && <span className="purpose">Chips bet this round. The winner takes it.</span>}
            </div>
          ))}
        </div>
      </section>

      <details className="log">
        <summary>
          <span className="log-title">Moves</span> <span className="log-last">{lines.at(-1)?.text ?? 'No moves yet'}</span>
        </summary>
        <ol>
          {lines.map((l) => (
            <li key={l.seq} className={l.warn ? 'warn' : undefined}>
              {l.text}
            </li>
          ))}
        </ol>
      </details>

      {me >= 0 && (eachZones.length > 0 || seatCounters.length > 0) && (
        <section className={`area mine${snap.turn === viewer ? ' turn' : ''}`} aria-label="Your cards">
          <h2 className="area-title">Your cards</h2>
          {[...eachZones]
            .sort((a, b) => Number(a.id === hand?.zone) - Number(b.id === hand?.zone)) /* hand last, at the very bottom */
            .map((z) => zone(z, viewer))}
          {(() => {
            const tools = handTools();
            return tools.length > 0 && <div className="hand-tools">{tools}</div>;
          })()}
          {seatCounters.length > 0 && (
            <div className="my-counters">
              {seatCounters.map((c) => (
                <span key={c.id} className="my-counter">
                  Your {c.id}: <strong>{value(c.id, viewer)}</strong>
                  {!(betting && c.id === 'chips') && (
                    <>
                      {' '}
                      <button type="button" className="btn small" aria-label={`${c.id} minus 1`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: -1 })}>
                        −1
                      </button>
                      <button type="button" className="btn small" aria-label={`${c.id} plus 1`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: 1 })}>
                        +1
                      </button>
                      <button type="button" className="btn small" aria-label={`${c.id} plus 10`} onClick={() => send({ type: 'counter', counter: { counter: c.id, seat: viewer }, delta: 10 })}>
                        +10
                      </button>
                    </>
                  )}
                </span>
              ))}
              {betting && (
                <div className="bets">
                  {[1, 2, 5, 10].map((n) => (
                    <button key={n} type="button" className="btn small" disabled={value('chips', viewer) < n} onClick={() => bet(n)}>
                      Bet {n}
                    </button>
                  ))}
                  {value('pot') > 0 && (
                    <button type="button" className="btn small" onClick={() => confirm(`Take the pot (${value('pot')} chips)? Only the winner should.`) && takePot()}>
                      Take the pot
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {notice && !focus && (
        <div className="actionbar notice" role="alert">
          {notice}
        </div>
      )}
      {focus && (
        <ActionBar
          title={
            focus.sel
              ? selTitle(focus.sel, cardsOf(focus.sel.ref), zoneLabel(snap, viewer, focus.sel.ref))
              : `${zoneLabel(snap, viewer, focus.pile)} · ${cardsOf(focus.pile).length} card${cardsOf(focus.pile).length === 1 ? '' : 's'}`
          }
          explain={focus.pile ? zoneHelp(def, focus.pile.zone)?.purpose : undefined}
          empty={
            focus.pile
              ? 'Nothing for you to do with this pile right now.'
              : claim && rv?.phase === 'play' && snap.turn !== viewer
                ? `Wait for your turn to play these. ${snap.turn ? `It's ${name(snap.turn)}'s turn.` : ''}`
                : claim && rv?.phase === 'window'
                  ? 'First decide on the claim above.'
                  : `No moves for ${focus.sel.positions.length > 1 ? 'these cards' : 'this card'}.`
          }
          actions={actions}
          onAction={run}
          onCancel={clear}
          notice={notice}
        >
          {claiming && focus.sel && sendRules && (
            <ClaimPicker
              count={focus.sel.positions.length}
              fixed={rv?.claim?.rank ?? null}
              onPick={(rank) => {
                const cards = cardsOf(focus.sel!.ref);
                sendRules({ type: 'claim', cards: focus.sel!.positions.map((p) => cards[p]!).filter(isVisible).map((c) => c.id), rank });
                clear();
              }}
            />
          )}
        </ActionBar>
      )}

      {rulesOpen && <RulesSheet def={def} onClose={closeRules} />}
      {tour >= 0 && (
        <div className="coach" role="dialog" aria-modal="true" aria-label="Quick tour">
          <div className={`coach-box at-${COACH[tour]!.at}`}>
            <p className="coach-step">
              {tour + 1} of {COACH.length}
            </p>
            <h2>{COACH[tour]!.title}</h2>
            <p>{COACH[tour]!.text}</p>
            <div className="coach-buttons">
              <button type="button" className="btn" onClick={endTour}>
                Skip
              </button>
              <button type="button" className="btn primary-btn" onClick={() => (tour + 1 < COACH.length ? setTour(tour + 1) : endTour())}>
                {tour + 1 < COACH.length ? 'Next' : 'Got it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function selTitle(sel: Selection, cards: ViewCard[], from: string) {
  const picked = sel.positions.map((p) => cards[p]!).filter(Boolean);
  const shown = picked.filter(isVisible).map((c) => cardText(c.id));
  const what = shown.length === picked.length && shown.length <= 4 ? shown.join(' ') : `${picked.length} card${picked.length === 1 ? '' : 's'}`;
  return `${what} selected · from ${from}`;
}

function ActionBar(props: {
  title: string;
  explain?: string;
  empty: string;
  actions: Action[];
  onAction: (a: Action) => void;
  onCancel: () => void;
  notice: string | null;
  children?: ReactNode;
}) {
  // The bar sticks to the screen bottom; scroll to its own place under the hand (the page end) so it never covers cards you still want to tap.
  // Not scrollIntoView: a stuck bar already counts as "in view", so that would not move.
  useEffect(() => {
    const page = document.scrollingElement;
    page?.scrollTo?.({ top: page.scrollHeight });
  }, []);
  return (
    <div className="actionbar" role="toolbar" aria-label="Actions">
      <div className="ab-head">
        <span className="ab-title">{props.title}</span>
        <button type="button" className="btn small" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
      {props.explain && <p className="ab-explain">{props.explain}</p>}
      {props.notice && (
        <p className="ab-notice" role="alert">
          {props.notice}
        </p>
      )}
      {props.children ? props.children : (
        <div className={`ab-buttons${props.actions.length > 4 ? " many" : ""}`}>
          {props.actions.length ? (
            props.actions.map((a) => (
              <button key={a.label} type="button" className={`btn action${a.secondary ? ' secondary-action' : ''}`} onClick={() => props.onAction(a)}>
                {a.label}
              </button>
            ))
          ) : (
            <p className="ab-empty">{props.empty}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Bluff: name the rank you claim. When the round already has a rank, it is fixed. */
function ClaimPicker({ count, fixed, onPick }: { count: number; fixed: Rank | null; onPick: (r: Rank) => void }) {
  if (fixed)
    return (
      <div className="claim-picker">
        <p>
          Claim: <strong>{claimText(count, fixed)}</strong>. This round’s rank is fixed. Say it out loud!
        </p>
        <button type="button" className="btn primary-btn action" onClick={() => onPick(fixed)}>
          Play {count} as {rankName(fixed, count)}
        </button>
      </div>
    );
  return (
    <div className="claim-picker">
      <p>
        What do you say these {count} card{count > 1 ? 's are' : ' is'}? You may lie.
      </p>
      <div className="rank-grid">
        {RANKS.map((r) => (
          <button key={r} type="button" className="btn rank" aria-label={`Claim ${claimText(count, r)}`} onClick={() => onPick(r)}>
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Bluff: someone just claimed. Everyone else believes it or calls bluff. */
function ClaimWindow(p: { says: string; mine: boolean; canAnswer: boolean; believed: string[]; next: string; onChallenge: () => void; onBelieve: () => void }) {
  return (
    <div className="claim-window" role="region" aria-label="Claim">
      <p className="claim-says">{p.says}</p>
      {p.canAnswer ? (
        <div className="claim-buttons">
          <button type="button" className="btn danger" onClick={p.onChallenge}>
            Call bluff!
          </button>
          <button type="button" className="btn" onClick={p.onBelieve}>
            Believe it
          </button>
        </div>
      ) : (
        <p className="claim-wait">{p.mine ? 'Others are deciding whether to believe you.' : 'Waiting for the others to decide.'}</p>
      )}
      <p className="claim-meta">
        {p.believed.length ? `Believed so far: ${p.believed.join(', ')}.` : 'Nobody has answered yet.'} If everyone believes it, {p.next === 'You' ? 'you play' : `${p.next} plays`} next.
      </p>
    </div>
  );
}

interface ZoneProps {
  z: ZoneDef;
  label: string;
  purpose?: string;
  badge?: string;
  cards: ViewCard[];
  selected: number[];
  target: boolean;
  focused: boolean;
  glow: boolean;
  mini?: boolean;
  onZone: () => void;
  onCard: (pos: number) => void;
}

function Zone({ z, label, purpose, badge, cards, selected, target, focused, glow, mini, onZone, onCard }: ZoneProps) {
  const stack = z.layout === 'stack';
  // Stacks show only the top card; everything else shows every card, bottom → top.
  const shown = stack ? cards.slice(-1).map((c) => ({ c, p: cards.length - 1 })) : cards.map((c, p) => ({ c, p }));
  // A big fan wraps into rows so every card's corner shows without scrolling; needs the zone's width and card width.
  const fan = z.layout === 'fan' && !mini;
  const ref = useRef<HTMLElement>(null);
  const [fit, setFit] = useState({ width: 0, cw: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!fan || !el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setFit({ width: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), cw: parseFloat(cs.getPropertyValue('--cw')) || 0 });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fan]);
  const rows = fan && fit.cw ? fanRows(shown.length, fit.width, fit.cw) : [shown.length];
  const start = (r: number) => rows.slice(0, r).reduce((a, b) => a + b, 0);
  if (mini && (!cards.some(isVisible) || z.layout === 'fan')) return null; // opponent tiles show hidden hands as a count only
  return (
    <section
      ref={ref}
      className={`zone layout-${z.layout}${mini ? ' mini' : ''}${target ? ' target' : ''}${focused ? ' focused' : ''}${glow ? ' glow' : ''}`}
      aria-label={label}
      onClick={onZone}
      style={{ ['--n' as string]: Math.max(shown.length, 1) }}
    >
      <header>
        <span className="zone-label">{label}</span>
        <span className="count" aria-label={`${cards.length} cards`}>
          {cards.length}
        </span>
        {badge && <span className="claim-badge">{badge}</span>}
      </header>
      {purpose && <p className="purpose">{purpose}</p>}
      {shown.length === 0 ? (
        <div className="cards">
          <span className="card empty" aria-label="empty" />
        </div>
      ) : (
        rows.map((k, r) => {
          const row = shown.slice(start(r), start(r) + k);
          return (
            <div key={r} className="cards" style={fan ? { ['--n' as string]: Math.max(k, 1) } : undefined}>
              {row.map(({ c, p }) => (
                <button
                  key={isVisible(c) ? c.id : `h${p}`}
                  type="button"
                  className={`card${selected.includes(p) ? ' selected' : ''}`}
                  aria-pressed={selected.includes(p)}
                  onClick={(e) => (e.stopPropagation(), onCard(p))}
                >
                  <CardFace card={c} />
                </button>
              ))}
            </div>
          );
        })
      )}
    </section>
  );
}
