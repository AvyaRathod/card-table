'use client';
import { useDismiss } from '../dismiss';
import { type CardId, LAND_COLOURS, type LandAsk, type LandColour, type LandSet, type RulesView, type SeatId, isAnyWild, landFace } from '@cardtable/schema';
import { LAND_HAND, LAND_PLAYS, LAND_SETS, landPayment, landRent, landValue } from '@cardtable/rules';
import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { backdrop } from './backdrop';
import { LAND_INK, LandBack, LandCard } from './LandCard';
import { type Draft, type LandIntent, type Option, bankTotal, cardLabel, cardName, nextStep } from './landPlays';
import { seatName } from './model';
import { PartyTop, Standings, StatusLine } from './party';
import { TurnClock } from './Rounds';
import { type Flight, type Spot, flightMs, useFlights } from './useFlights';

type Land = NonNullable<RulesView['land']>;
type Table = Land['tables'][string];
type Send = (i: Omit<LandIntent, 'type'>) => void;

const fullColours = (t: Table) => new Set(t.sets.filter((s) => s.full).map((s) => s.colour)).size;
const paint = (s: Pick<LandSet, 'colour'>) => ({ background: LAND_INK[s.colour][0], color: LAND_INK[s.colour][1] });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Holds a No Way! they may use now (Cut Throat: on your own turn it costs a play). */
const canBlock = (g: Land, me: SeatId, hand: readonly CardId[]) => hand.some((c) => c.startsWith('Lno#')) && !(g.edition === 'cutthroat' && g.turn === me && !g.plays);

/** Cards on top of each other, each one's top strip showing; the last lies in front. `big` = the popup's copy: cards fly to and from the table's own. */
const Stack = ({ cards, as, big }: { cards: readonly CardId[]; as?: LandColour; big?: boolean }) => (
  <ul className="lg-stack" style={{ '--n': cards.length } as CSSProperties}>
    {cards.map((c) => (
      <li key={c} {...(big ? {} : { 'data-card': c })}>
        <LandCard id={c} {...(as ? { as } : {})} />
      </li>
    ))}
  </ul>
);

/** One set on the table: its streets stacked (buildings and wilds behind, so the rents show), how full it is and the rent it earns. */
function SetStack({ s, big }: { s: LandSet; big?: boolean }) {
  const { set, rents } = LAND_COLOURS[s.colour];
  const wild = (c: CardId) => Number(landFace(c).kind === 'wild');
  return (
    <li className={`lg-set${s.full ? ' full' : ''}`}>
      <Stack cards={[...s.builds, ...[...s.cards].sort((a, b) => wild(b) - wild(a))]} as={s.colour} {...(big ? { big } : {})} />
      <p className="lg-count">
        <span className="lg-name">{set} </span>
        <b>{s.full ? '★ Full' : `${s.cards.length}/${rents.length}`}</b>
        <span className="lg-rent"> Rent {landRent([s], s.colour)}</span>
      </p>
    </li>
  );
}

/** What lies in front of a player, open to everyone: the money pile on the left, their streets beside it. A tap shows the cards big. */
function Mat({ g, s, name, mine, big, onOpen }: { g: Land; s: SeatId; name: string; mine?: boolean; big?: boolean; onOpen?: () => void }) {
  const t = g.tables[s]!;
  const owed = g.owes.filter((o) => o.from === s).length;
  const Tag = mine || big ? 'section' : 'li';
  const bare = !t.bank.length && !t.sets.length;
  const line = (
    <>
      <strong>{name}</strong>
      {mine && !big && g.turn === s && <span>Your turn</span>}
      {!mine && <span>{plural(t.hand, 'card')}</span>}
      <span>
        {fullColours(t)}/{LAND_SETS} sets
      </span>
      {owed > 0 && <span className="badge">{plural(owed, 'IOU')}</span>}
      {bare && !big && !mine && <span className="lg-none">Nothing down yet</span>}
    </>
  );
  return (
    <Tag className={`lg-mat${mine ? ' mine-mat' : ''}${g.turn === s && !big ? ' turn' : ''}${big ? ' big' : ''}`} aria-label={mine ? 'Your table' : `${name}’s table`} {...(big ? {} : { 'data-seat': s, onClick: onOpen })}>
      {/* The tap is the whole mat's; the button is its keyboard and screen-reader way in. */}
      {big ? (
        <p className="lg-line">{line}</p>
      ) : (
        <button type="button" className="lg-line" aria-haspopup="dialog">
          {line}
        </button>
      )}
      {/* Nothing in front of them: one slim line, so the others get the room. */}
      {(!bare || mine || big) && (
        <div className="lg-front">
          <div className="lg-bank">
            {t.bank.length ? <Stack cards={[...t.bank].sort((a, b) => landValue(a) - landValue(b))} {...(big ? { big } : {})} /> : <span className="lg-slot" aria-hidden="true" />}
            <p className="lg-count">
              Bank <b>{bankTotal(t.bank)}</b>
            </p>
          </div>
          {t.sets.length ? (
            <ul className="lg-sets">
              {t.sets.map((x) => (
                <SetStack key={x.cards[0]} s={x} {...(big ? { big } : {})} />
              ))}
            </ul>
          ) : (
            <p className="lg-empty">{mine ? 'Put streets down to start your sets' : 'No streets yet'}</p>
          )}
        </div>
      )}
    </Tag>
  );
}

/** One player's table with every card readable. */
function Closer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useDismiss(onClose);
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className="sheet land" role="dialog" aria-modal="true" aria-label="Cards on the table">
        {children}
        <button type="button" className="btn" autoFocus onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** A card in the air, from where it was to where it lies now. */
function Fly({ f, onLand }: { f: Flight; onLand: (key: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = (s: Spot) => `translate(${s.x}px, ${s.y}px) scale(${s.w / 112})`;
    const stops = f.mid ? [{ transform: at(f.from), offset: 0 }, { transform: at(f.mid), offset: 0.2 }, { transform: at(f.mid), offset: 0.74 }, { transform: at(f.to), offset: 1 }] : [{ transform: at(f.from) }, { transform: at(f.to) }];
    const a = ref.current!.animate(stops.map((s) => ({ ...s, easing: 'cubic-bezier(.3,.1,.2,1)' })), { duration: flightMs(f), delay: f.delay, fill: 'both' });
    a.onfinish = () => onLand(f.key);
    return () => a.cancel();
  }, [f, onLand]);
  return (
    <div ref={ref} className="lg-fly">
      {f.id ? <LandCard id={f.id} plain /> : <LandBack />}
    </div>
  );
}

/** A question or choice. A long table can push it off the screen, so each new one scrolls into view. */
function Panel({ label, hot, children }: { label: string; hot?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  // `void`: newer browsers return a promise here, and React would call it as the effect's clean-up.
  useEffect(() => void ref.current?.scrollIntoView?.({ block: 'nearest' }), [label]);
  return (
    <section ref={ref} className={`lg-panel${hot ? ' hot' : ''}`} aria-label={label} role={hot ? 'alertdialog' : undefined}>
      {children}
    </section>
  );
}

/** Pick one of a few things: the panel every choice goes through. */
function Choices({ ask, options, onPick, onBack, backLabel = 'Back' }: { ask: string; options: readonly Option[]; onPick: (o: Option) => void; onBack?: () => void; backLabel?: string }) {
  return (
    <Panel label={ask}>
      <p className="lg-ask">{ask}</p>
      <div className="lg-options">
        {options.map((o) => (
          <button key={o.key} type="button" className={`lg-option${o.key.includes('#') ? ' with-card' : ''}`} style={o.colour && !o.key.includes('#') ? paint({ colour: o.colour }) : undefined} onClick={() => onPick(o)}>
            {o.key.includes('#') && <LandCard id={o.key} {...(o.colour ? { as: o.colour } : {})} plain />}
            <strong>{o.label}</strong>
            {o.note && <small>{o.note}</small>}
          </button>
        ))}
      </div>
      {onBack && (
        <button type="button" className="btn small" onClick={onBack}>
          {backLabel}
        </button>
      )}
    </Panel>
  );
}

/** One card chosen from the hand (or handed over for an IOU): bank it or play it, one choice at a time. */
function PlayCard({ g, me, hand, card, name, send, onClose }: { g: Land; me: SeatId; hand: readonly CardId[]; card: CardId; name: (s: SeatId) => string; send: Send; onClose?: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const f = landFace(card);
  const step = nextStep(g, me, hand, card, draft ?? {}, name);
  const play = (d: Draft) => send({ act: 'play', card, ...d });
  /** Take the choice; when it was the last one, play the card. */
  const choose = (d: Draft) => ('ready' in nextStep(g, me, hand, card, d, name) ? play(d) : setDraft(d));
  if (draft && 'options' in step) return <Choices ask={step.ask} options={step.options} onPick={(o) => choose(o.draft)} onBack={() => setDraft(null)} />;
  const street = f.kind === 'street' || f.kind === 'wild';
  const why = 'why' in step ? step.why : null;
  return (
    <Panel label={f.name}>
      <p className="lg-ask">{f.name}</p>
      <p className="lg-text">{why ?? f.text}</p>
      <div className="lg-act">
        {f.kind !== 'money' && !why && (
          <button type="button" className="btn primary-btn" onClick={() => choose({})}>
            {street ? 'Put it down' : 'Play it'}
          </button>
        )}
        {!street && (
          <button type="button" className={`btn${f.kind === 'money' ? ' primary-btn' : ''}`} onClick={() => send({ act: 'bank', card })}>
            Bank it: +{f.value}
          </button>
        )}
        {onClose && (
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
        )}
      </div>
    </Panel>
  );
}

/** What the action aimed at you does, in words. */
function story(a: LandAsk, by: string, g: Land): string {
  const card = cardName(a.card);
  const got = (ids: readonly CardId[]) => ids.map((c) => cardLabel(c, g.tables[a.seat]!.sets.find((s) => s.cards.includes(c))?.colour)).join(', ');
  switch (a.kind) {
    case 'pay':
      return `${by} played ${card}: you owe ${a.due}.`;
    case 'take':
      return `${by} played ${card}, to take your ${got(a.cards!)}.`;
    case 'swap':
      return `${by} played ${card}: your ${got(a.cards!)} for their ${cardName(a.give!)}.`;
    case 'hand':
      return `${by} played ${card}, to take all the ${a.want} in your hand.`;
    case 'banks':
      return `${by} played ${card}, to trade their bank (${bankTotal(g.tables[a.by]!.bank)}) for yours (${bankTotal(g.tables[a.seat]!.bank)}).`;
    case 'iou':
      return `${by} played ${card}, to take one of your IOUs.`;
    case 'shareBank':
      return `${by} played ${card}: keep one card from your bank and give away the rest.`;
    case 'shareStreets':
      return `${by} played ${card}: keep one street and give away the rest.`;
  }
}

/** Paying: bank money is picked for you; streets never are, so none leaves the table without a tap. */
function Pay({ g, a, send, block }: { g: Land; a: LandAsk; send: Send; block: ReactNode }) {
  const t = g.tables[a.seat]!;
  const [picked, setPicked] = useState<CardId[]>(() => landPayment(t, a.due!).filter((c) => t.bank.includes(c)));
  const cards = [...t.bank.map((c) => ({ c, colour: undefined })), ...t.sets.flatMap((s) => [...s.builds.map((c) => ({ c, colour: undefined })), ...s.cards.map((c) => ({ c, colour: s.colour }))])].filter((x) => landValue(x.c) > 0);
  const total = bankTotal(picked);
  const all = picked.length === cards.length;
  const short = total < a.due!;
  return (
    <>
      <div className="lg-options" role="group" aria-label="Pay with">
        {cards.map(({ c, colour }) => (
          <button key={c} type="button" className={`lg-option with-card${picked.includes(c) ? ' picked' : ''}`} aria-pressed={picked.includes(c)} onClick={() => setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c])}>
            <LandCard id={c} {...(colour ? { as: colour } : {})} plain />
            <strong>{cardLabel(c, colour)}</strong>
            <small>worth {landValue(c)}</small>
          </button>
        ))}
      </div>
      <div className="lg-act">
        <button type="button" className="btn primary-btn" disabled={short && !all} onClick={() => send({ act: 'pay', cards: picked })}>
          {short && all ? (g.edition === 'cutthroat' ? `Pay ${total} and an IOU` : `Pay all you have: ${total}`) : short ? `${total} of ${a.due}` : total > a.due! ? `Pay ${total} for ${a.due} (no change)` : `Pay ${total}`}
        </button>
        {block}
      </div>
    </>
  );
}

/** Audit or Eviction: who gets each card; exactly one stays. */
function Share({ g, a, name, send, block }: { g: Land; a: LandAsk; name: (s: SeatId) => string; send: Send; block: ReactNode }) {
  const t = g.tables[a.seat]!;
  const cards = a.kind === 'shareBank' ? t.bank.map((c) => ({ c, colour: undefined })) : t.sets.flatMap((s) => s.cards.map((c) => ({ c, colour: s.colour })));
  const foes = g.order.filter((s) => s !== a.seat);
  const best = [...cards].sort((x, y) => landValue(y.c) - landValue(x.c))[0]!.c;
  const [keep, setKeep] = useState<CardId>(best);
  // Nobody is picked for you: two taps once gave a whole table away. "Split evenly" is the quick way, asked for.
  const [to, setTo] = useState<Record<string, SeatId>>(() => (foes.length === 1 ? Object.fromEntries(cards.map(({ c }) => [c, foes[0]!])) : {}));
  const away = cards.filter(({ c }) => c !== keep);
  const left = away.filter(({ c }) => !to[c]).length;
  return (
    <>
      <ul className="lg-share">
        {cards.map(({ c, colour }) => (
          <li key={c}>
            <span className="lg-tag" style={colour ? paint({ colour }) : undefined}>
              {cardLabel(c, colour)}
            </span>
            <span role="group" aria-label={`${cardLabel(c, colour)} goes to`}>
              <button type="button" className={`btn small${keep === c ? ' primary-btn' : ''}`} aria-pressed={keep === c} onClick={() => setKeep(c)}>
                Keep
              </button>
              {foes.map((s) => (
                <button key={s} type="button" className={`btn small${keep !== c && to[c] === s ? ' primary-btn' : ''}`} aria-pressed={keep !== c && to[c] === s} disabled={keep === c} onClick={() => setTo({ ...to, [c]: s })}>
                  {name(s)}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <div className="lg-act">
        {left > 0 && (
          <button type="button" className="btn" onClick={() => setTo(Object.fromEntries(cards.map(({ c }, i) => [c, to[c] ?? foes[i % foes.length]!])))}>
            Split evenly
          </button>
        )}
        <button type="button" className="btn primary-btn" disabled={left > 0} onClick={() => send({ act: 'share', card: keep, picks: Object.fromEntries(away.map(({ c }) => [c, to[c]!])) })}>
          {left > 0 ? `${left} still to give` : `Give away ${away.length}`}
        </button>
        {block}
      </div>
    </>
  );
}

/** Something waits for your answer: an action aimed at you, or the No Way! against yours. */
function Answer({ g, a, me, hand, name, send }: { g: Land; a: LandAsk; me: SeatId; hand: readonly CardId[]; name: (s: SeatId) => string; send: Send }) {
  const block = canBlock(g, me, hand) && (
    <button type="button" className="btn lg-no" onClick={() => send({ act: 'no', seat: a.seat })}>
      No Way!
    </button>
  );
  const say = a.blocked ? `${name(a.seat)} said No Way! to your ${cardName(a.card)}` : story(a, name(a.by), g).replace(/\.$/, '');
  return (
    <Panel label={say} hot>
      <p className="lg-ask">{say}</p>
      {!a.blocked && a.kind === 'pay' ? <Pay g={g} a={a} send={send} block={block} />
      : !a.blocked && (a.kind === 'shareBank' || a.kind === 'shareStreets') ? <Share g={g} a={a} name={name} send={send} block={block} />
      : (
        <div className="lg-act">
          <button type="button" className="btn primary-btn" onClick={() => send({ act: 'ok', seat: a.seat })}>
            {a.blocked ? 'Let it go' : 'OK'}
          </button>
          {block}
        </div>
      )}
    </Panel>
  );
}

/** One line of what happened. */
function newsText(n: Land['news'][number], name: (s: SeatId) => string, me: SeatId): string {
  const who = name(n.seat);
  const to = n.to ? (n.to === me ? 'you' : name(n.to)) : '';
  const card = n.card ? cardLabel(n.card) : '';
  switch (n.what) {
    case 'street': return `${who} put down ${card}`;
    case 'bank': return `${who} banked ${card}`;
    case 'play': return `${who} played ${card}${to ? ` on ${to}` : ''}`;
    case 'paid': return `${who} paid ${to} ${n.amount}`;
    case 'took': return n.card ? `${who} took ${card}${n.amount! > 1 ? ` and ${n.amount! - 1} more` : ''} from ${to}` : `${who} took ${plural(n.amount!, 'card')} from ${to}`;
    case 'swapped': return `${who} traded ${n.card ? 'streets' : 'banks'} with ${to}`;
    case 'shared': return `${who} gave away ${plural(n.amount!, 'card')}`;
    case 'no': return `${who} said No Way! to ${to}`;
    case 'stands': return `${n.to ? name(n.to) : ''}: ${card} was blocked`;
    case 'iou': return `${who} gave ${to} an IOU`;
    case 'gave': return `${who} settled an IOU: ${card} to ${to}`;
    case 'nothing': return `${who} had nothing to pay ${to}`;
    case 'late': return `Time ran out for ${who}`;
  }
}

const wildsOf = (t: Table) => t.sets.flatMap((s) => s.cards.filter((c) => landFace(c).kind === 'wild').map((c) => ({ c, colour: s.colour })));

/** Move one of your wild streets to another colour: free, on your own turn. */
function Wilds({ t, send, onClose }: { t: Table; send: Send; onClose: () => void }) {
  const wilds = wildsOf(t);
  const [card, setCard] = useState<CardId | null>(wilds.length === 1 ? wilds[0]!.c : null);
  const now = wilds.find((w) => w.c === card);
  const f = now && landFace(now.c);
  if (now && f?.kind === 'wild')
    return (
      <Choices
        ask={`Move the wild from ${LAND_COLOURS[now.colour].set} to…`}
        options={f.colours.filter((c) => c !== now.colour).map((c) => ({ key: c, label: LAND_COLOURS[c].set, colour: c, draft: { colour: c } }))}
        onPick={(o) => send({ act: 'move', card: now.c, colour: o.colour! })}
        onBack={onClose}
      />
    );
  return <Choices ask="Move which wild? It’s free." options={wilds.map((w) => ({ key: w.c, label: LAND_COLOURS[w.colour].set, colour: w.colour, draft: {} }))} onPick={(o) => setCard(o.key)} onBack={onClose} />;
}

/** Land Grab (land pattern): everyone's table, your hand, and one panel that asks for each choice in turn. */
const NONE: readonly CardId[] = [];

export function LandGrab({ snap, viewer, sendRules, hostMenu, turnAt = null }: ScreenProps) {
  const [open, setOpen] = useState<SeatId | null>(null);
  const [sel, setSel] = useState<CardId | null>(null);
  const [out, setOut] = useState<CardId[]>([]);
  const [moving, setMoving] = useState(false);
  const close = useCallback(() => setOpen(null), []);
  const g = snap.rules?.land;
  const table = useRef<HTMLDivElement>(null);
  const hand = snap.rules?.hands?.[viewer] ?? NONE;
  const { flights, say, land } = useFlights(table, g, hand, viewer);
  const yours = g?.turn === viewer;
  // With a few players the page is taller than a phone: your own table comes into view when your turn starts.
  useEffect(() => void (yours && table.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' })), [yours]);
  if (!g) return null;
  const send: Send = (i) => {
    setSel(null);
    setOut([]);
    setMoving(false);
    sendRules?.({ type: 'land', ...i });
  };
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const live = snap.phase === 'playing';
  const mine = g.tables[viewer];
  const myTurn = live && g.turn === viewer;
  const asks = live ? g.asks.filter((a) => a.wait === viewer) : [];
  const gift = live && g.step === 'gift' && g.gift?.seat === viewer ? g.gift : null;
  const settling = myTurn && g.step === 'settle';
  const playing = myTurn && g.step === 'play';
  const discarding = myTurn && g.step === 'discard';
  const extra = hand.length - LAND_HAND;
  const debt = g.owes.find((o) => o.from === viewer);
  const chosen = sel && hand.includes(sel) ? sel : null;
  const waiting = [...new Set(g.asks.map((a) => a.wait))].filter((s) => s !== viewer).map(name).join(', ');

  const status =
    g.step === 'over' ? 'Game over'
    : g.step === 'deal' ? 'Dealing…'
    : gift ? `${name(gift.from)} gave you ${cardName(gift.card)} for an IOU. Use it now.`
    : g.step === 'respond' || (g.asks.length > 0 && waiting) ? `Waiting for ${waiting}…`
    : g.step === 'gift' ? `${name(g.gift!.seat)} is using the card they were given…`
    : settling ? `You owe ${name(debt!.to)} a card. Tap one from your hand to give`
    : discarding ? `Too many cards: tap ${extra - out.length || 'no'} more to discard`
    : playing && g.plays ? `Tap a card, ${plural(g.plays, 'play')} left`
    : playing ? 'That was your last play. Move a wild, or end your turn.'
    : `${name(g.turn!)}’s turn, ${plural(g.plays, 'play')} left`;

  const tap = (c: CardId) => {
    if (discarding) return setOut(out.includes(c) ? out.filter((x) => x !== c) : [...out, c].slice(-extra));
    setMoving(false);
    setSel(sel === c ? null : c);
  };
  const canTap = settling || discarding || (playing && g.plays > 0);

  return (
    <div className="table fb land" ref={table}>
      <PartyTop def={snap.def} hostMenu={hostMenu}>
        <p className="gf-key">First to {LAND_SETS} full sets wins</p>
      </PartyTop>
      {live && turnAt !== null && <TurnClock key={turnAt} deadline={turnAt} />}
      <ul className="lg-rivals" aria-label="Other players">
        {g.order.filter((s) => s !== viewer).map((s) => (
          <Mat key={s} g={g} s={s} name={name(s)} onOpen={() => setOpen(s)} />
        ))}
      </ul>
      <div className="lg-centre">
        <figure className="lg-pile">
          {g.stock ? <LandBack /> : <span className="lg-slot" />}
          <figcaption>Draw {g.stock}</figcaption>
        </figure>
        <figure className="lg-pile">
          {g.discard ? <LandCard id={g.discard} /> : <span className="lg-slot" />}
          <figcaption>Played</figcaption>
        </figure>
        <ul className="lg-news" aria-label="Latest moves" aria-live="polite">
          {g.news.slice(-3).map((n) => (
            <li key={n.n}>{newsText(n, name, viewer)}</li>
          ))}
        </ul>
      </div>
      {mine && <Mat g={g} s={viewer} name="Your table" mine onOpen={() => setOpen(viewer)} />}
      <div className="lg-bottom">
        {mine && (chosen || moving || asks.length > 0 || gift) && (
          <p className="lg-mine">
            Your bank {bankTotal(mine.bank)} · {mine.sets.length ? mine.sets.map((x) => `${LAND_COLOURS[x.colour].set} ${x.cards.length}/${LAND_COLOURS[x.colour].rents.length}`).join(', ') : 'no streets'}
          </p>
        )}
        {!chosen && !moving && !asks.length && (
          <div className="lg-status">
            <StatusLine>{status}</StatusLine>
            {playing && (
              <button type="button" className={`btn${g.plays ? '' : ' primary-btn'}`} onClick={() => send({ act: 'end' })}>
                End turn
              </button>
            )}
            {(playing || settling) && mine && wildsOf(mine).length > 0 && (
              <button type="button" className="btn" onClick={() => setMoving(true)}>
                Move a wild
              </button>
            )}
            {discarding && (
              <button type="button" className="btn primary-btn" disabled={out.length !== extra} onClick={() => send({ act: 'discard', cards: out })}>
                Discard {extra}
              </button>
            )}
          </div>
        )}
        {asks[0] && <Answer key={`${asks[0].card}:${asks[0].seat}:${asks[0].blocked}`} g={g} a={asks[0]} me={viewer} hand={hand} name={name} send={send} />}
        {gift && <PlayCard key={gift.card} g={g} me={viewer} hand={hand} card={gift.card} name={name} send={send} />}
        {playing && chosen && g.plays > 0 && <PlayCard key={chosen} g={g} me={viewer} hand={hand} card={chosen} name={name} send={send} onClose={() => setSel(null)} />}
        {settling && chosen && (
          <Panel label="Settle an IOU">
            <div className="lg-act">
              <button type="button" className="btn primary-btn" onClick={() => send({ act: 'give', card: chosen })}>
                Give {cardLabel(chosen)} to {name(debt!.to)}
              </button>
            </div>
          </Panel>
        )}
        {(playing || settling) && !chosen && moving && mine && <Wilds t={mine} send={send} onClose={() => setMoving(false)} />}
        {mine && (
          <ul className="lg-hand" aria-label="Your hand" style={{ '--n': hand.length } as CSSProperties}>
            {hand.map((c) => (
              <li key={c} data-card={c}>
                <button type="button" className={`lg-card${chosen === c || out.includes(c) ? ' picked' : ''}`} disabled={!canTap} aria-pressed={chosen === c || out.includes(c)} onClick={() => tap(c)}>
                  <LandCard id={c} />
                </button>
              </li>
            ))}
            {!hand.length && <li className="lg-empty">Your hand is empty. You draw 5 at your next turn.</li>}
          </ul>
        )}
      </div>
      <div className="lg-air" aria-hidden="true">
        {flights.map((f) => (
          <Fly key={f.key} f={f} onLand={land} />
        ))}
        {say && (
          <p key={say.key} className="lg-say" style={{ top: say.at.y }}>
            {newsText(say.news, name, viewer)}
          </p>
        )}
      </div>
      {open && g.tables[open] && (
        <Closer onClose={close}>
          <Mat g={g} s={open} name={open === viewer ? 'Your table' : name(open)} mine={open === viewer} big />
        </Closer>
      )}
    </div>
  );
}

/** Game over: full sets first, then streets. */
export function LandStandings({ snap, viewer }: ResultProps) {
  const g = snap.rules?.land;
  if (g?.step !== 'over') return null;
  const winner = snap.rules!.winners[0];
  const rows = g.order
    .map((s) => [s, fullColours(g.tables[s]!), g.tables[s]!.sets.filter((x) => x.full).map((x) => LAND_COLOURS[x.colour].set).join(', ')] as const)
    .sort((a, b) => Number(b[0] === winner) - Number(a[0] === winner) || b[1] - a[1])
    .map(([s, n, sets]) => [s, `${seatName(snap, viewer, s)}${sets ? `: ${sets}` : ''}`, n] as const);
  return (
    <>
      <p>Full sets:</p>
      <Standings rows={rows} ranked />
    </>
  );
}
