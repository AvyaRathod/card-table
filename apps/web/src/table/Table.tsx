'use client';
import { type GameDef, type GameIntent, type RedactedEvent, type SeatId, type Snapshot, type ViewCard, type ZoneDef, type ZoneRef, zoneKey } from '@cardtable/schema';
import { type ReactNode, useState } from 'react';
import { CardFace } from './Card';
import { can, describe, isVisible, sortedOrder, toPick, zoneLabel } from './model';

export interface TableProps {
  def: GameDef;
  snapshot: Snapshot;
  viewer: SeatId;
  send: (intent: GameIntent) => void;
  log?: RedactedEvent[];
}

type Selection = { ref: ZoneRef; positions: number[] } | null;
const same = (a: ZoneRef, b: ZoneRef) => a.zone === b.zone && a.seat === b.seat;

/** The table screen (R5–R8): opponents on top, table zones in the middle, your zones and hand at the bottom. */
export function Table({ def, snapshot: snap, viewer, send, log = [] }: TableProps) {
  const [sel, setSel] = useState<Selection>(null);
  const cardsOf = (ref: ZoneRef): ViewCard[] => snap.zones[zoneKey(ref)]?.cards ?? [];
  const players = snap.seats.filter((s) => s.plays);
  const me = players.findIndex((s) => s.id === viewer);
  // Clockwise starting with the seat after you.
  const opponents = me < 0 ? players : [...players.slice(me + 1), ...players.slice(0, me)];
  const eachZones = def.zones.filter((z) => z.owner === 'each');
  const handDef = eachZones.find((z) => z.layout === 'fan') ?? eachZones[0];
  const hand: ZoneRef | null = me >= 0 && handDef ? { zone: handDef.id, seat: viewer } : null;

  const move = (from: ZoneRef, positions: number[], to: ZoneRef) =>
    send({ type: 'move', from, to, cards: toPick(cardsOf(from), positions) });

  const tapZone = (ref: ZoneRef, z: ZoneDef) => {
    if (sel) {
      if (!same(sel.ref, ref) && can(snap, viewer, ref, 'put')) move(sel.ref, sel.positions, ref);
      setSel(null);
      return;
    }
    const top = cardsOf(ref).length - 1;
    if (z.layout !== 'stack' || top < 0 || !can(snap, viewer, ref, 'take', [top])) return;
    // Tap a pile's top: draw it into your hand, or pick it up if you have no hand (e.g. Solitaire).
    if (hand && !same(hand, ref)) move(ref, [top], hand);
    else setSel({ ref, positions: [top] });
  };

  const tapCard = (ref: ZoneRef, z: ZoneDef, pos: number) => {
    if ((sel && !same(sel.ref, ref)) || z.layout === 'stack') return tapZone(ref, z);
    if (!can(snap, viewer, ref, 'take', [pos]) && !can(snap, viewer, ref, 'look')) return;
    const positions = sel?.positions.includes(pos) ? sel.positions.filter((p) => p !== pos) : [...(sel?.positions ?? []), pos];
    setSel(positions.length ? { ref, positions } : null);
  };

  const act = (intent: GameIntent) => {
    send(intent);
    setSel(null);
  };

  const zoneActions = (ref: ZoneRef): ReactNode[] => {
    const cards = cardsOf(ref);
    const out: ReactNode[] = [];
    const btn = (label: string, intent: GameIntent) => (
      <button key={label} type="button" className="chip" onClick={(e) => (e.stopPropagation(), act(intent))}>
        {label}
      </button>
    );
    if (cards.length > 1 && can(snap, viewer, ref, 'shuffle')) out.push(btn('Shuffle', { type: 'shuffle', zone: ref }));
    if (cards.length > 1 && cards.every(isVisible) && can(snap, viewer, ref, 'reorder')) {
      const ids = cards.map((c) => c.id);
      out.push(btn('Sort ♠♥', { type: 'sort', zone: ref, order: sortedOrder(ids, 'suit') }));
      out.push(btn('Sort A-K', { type: 'sort', zone: ref, order: sortedOrder(ids, 'rank') }));
    }
    if (ref.seat === viewer && cards.some((c) => !isVisible(c) || !c.faceUp) && can(snap, viewer, ref, 'take'))
      out.push(btn('Reveal', { type: 'reveal', zone: ref }));
    return out;
  };

  const zone = (z: ZoneDef, seat: SeatId | undefined, opts: { mini?: boolean; label?: string } = {}) => {
    const ref: ZoneRef = seat ? { zone: z.id, seat } : { zone: z.id };
    return (
      <Zone
        key={zoneKey(ref)}
        z={z}
        label={opts.label ?? zoneLabel(snap, viewer, ref)}
        cards={cardsOf(ref)}
        selected={sel && same(sel.ref, ref) ? sel.positions : []}
        target={!!sel && !same(sel.ref, ref) && can(snap, viewer, ref, 'put')}
        mini={opts.mini}
        actions={opts.mini ? [] : zoneActions(ref)}
        onZone={() => tapZone(ref, z)}
        onCard={(p) => tapCard(ref, z, p)}
      />
    );
  };

  const selCards = sel ? sel.positions.map((p) => cardsOf(sel.ref)[p]!) : [];
  const lastLines = log.slice(-50).map((e) => ({ seq: e.seq, text: describe(e, snap, viewer) }));

  return (
    <div className="table">
      {opponents.length > 0 && (
        <div className="opponents">
          {opponents.map((s) => (
            <div key={s.id} className={`opponent${snap.turn === s.id ? ' turn' : ''}`}>
              <div className="opp-name">
                {s.name}
                {s.role === 'gm' && <span className="badge">GM</span>}
              </div>
              {eachZones.map((z) => zone(z, s.id, { mini: true, label: z.id }))}
            </div>
          ))}
        </div>
      )}

      <div className="middle">{def.zones.filter((z) => z.owner === 'table').map((z) => zone(z, undefined))}</div>

      <details className="log">
        <summary>{lastLines.at(-1)?.text ?? 'No moves yet'}</summary>
        <ol>
          {lastLines.map((l) => (
            <li key={l.seq}>{l.text}</li>
          ))}
        </ol>
      </details>

      {sel && (
        <div className="selbar" role="toolbar" aria-label="Selected cards">
          <span>{sel.positions.length} selected · tap a pile to move</span>
          {can(snap, viewer, sel.ref, 'take', sel.positions) && (
            <button type="button" className="chip" onClick={() => act({ type: 'flip', zone: sel.ref, cards: toPick(cardsOf(sel.ref), sel.positions) })}>
              Flip
            </button>
          )}
          {selCards.some((c) => !isVisible(c)) && can(snap, viewer, sel.ref, 'look') && (
            <button type="button" className="chip" onClick={() => act({ type: 'peek', zone: sel.ref, cards: toPick(cardsOf(sel.ref), sel.positions) })}>
              Peek
            </button>
          )}
          <button type="button" className="chip" onClick={() => setSel(null)}>
            Clear
          </button>
        </div>
      )}

      {me >= 0 && (
        <div className={`mine${snap.turn === viewer ? ' turn' : ''}`}>
          {snap.turn === viewer && <div className="your-turn">Your turn</div>}
          {/* Hand (fan) last so it sits at the very bottom. */}
          {[...eachZones].sort((a, b) => Number(a === handDef) - Number(b === handDef)).map((z) => zone(z, viewer))}
        </div>
      )}
    </div>
  );
}

interface ZoneProps {
  z: ZoneDef;
  label: string;
  cards: ViewCard[];
  selected: number[];
  target: boolean;
  mini?: boolean;
  actions: ReactNode[];
  onZone: () => void;
  onCard: (pos: number) => void;
}

function Zone({ z, label, cards, selected, target, mini, actions, onZone, onCard }: ZoneProps) {
  const stack = z.layout === 'stack';
  // Stacks show only the top card; everything else shows every card, bottom → top.
  const shown = stack ? cards.slice(-1).map((c) => ({ c, p: cards.length - 1 })) : cards.map((c, p) => ({ c, p }));
  const collapsed = mini && cards.length > 0 && !cards.some(isVisible);
  return (
    <section
      className={`zone layout-${z.layout}${mini ? ' mini' : ''}${target ? ' target' : ''}`}
      aria-label={label}
      onClick={onZone}
      style={{ ['--n' as string]: Math.max(shown.length, 1) }}
    >
      <header>
        <span className="zone-label">{label}</span>
        <span className="count" aria-label={`${cards.length} cards`}>{cards.length}</span>
        {actions}
      </header>
      <div className="cards">
        {collapsed ? (
          <span className="card back-only"><CardFace card={{ hidden: true }} /></span>
        ) : shown.length === 0 ? (
          <span className="card empty" />
        ) : (
          shown.map(({ c, p }) => (
            <button
              key={isVisible(c) ? c.id : `h${p}`}
              type="button"
              className={`card${selected.includes(p) ? ' selected' : ''}`}
              aria-pressed={selected.includes(p)}
              onClick={(e) => (e.stopPropagation(), onCard(p))}
            >
              <CardFace card={c} />
            </button>
          ))
        )}
      </div>
    </section>
  );
}
