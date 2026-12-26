import { type CardId, LAND_COLOURS, LAND_COLOUR_IDS, type LandColour, type LandSet, type RulesIntent, type RulesView, type SeatId, isAnyWild, landFace } from '@cardtable/schema';
import { IOUS, LAND_HAND, landRent } from '@cardtable/rules';

/**
 * What playing a Land Grab card still needs, one choice at a time: a colour, a player, one of their streets… The screen
 * asks each in turn; test mode's CPU seats pick at random. The rules check the finished intent again.
 */

type Land = NonNullable<RulesView['land']>;
export type LandIntent = Extract<RulesIntent, { type: 'land' }>;
export type Draft = Omit<LandIntent, 'type' | 'act' | 'card'>;
export type Option = { key: string; label: string; note?: string; colour?: LandColour; draft: Draft };
/** `ask` + `options` = pick one; `ready` = nothing more to pick; `why` = it can't be played now. */
export type Step = { ask: string; options: Option[] } | { ready: true } | { why: string };

export const cardName = (id: CardId) => landFace(id).name;
/** A card as an option's words: a street says which set it is in. */
export const cardLabel = (id: CardId, colour?: LandColour) => {
  const f = landFace(id);
  if (f.kind === 'money') return `${f.value} in money`;
  if (f.kind === 'street') return `${f.name} (${LAND_COLOURS[f.colours[0]].set})`;
  if (f.kind === 'wild') return colour ? `${f.name} (as ${LAND_COLOURS[colour].set})` : f.name;
  return f.name;
};
export const bankTotal = (bank: readonly CardId[]) => bank.reduce((n, id) => n + landFace(id).value, 0);

export function nextStep(g: Land, me: SeatId, hand: readonly CardId[], card: CardId, d: Draft, name: (s: SeatId) => string): Step {
  const f = landFace(card);
  const mine = g.tables[me]!;
  const foes = g.order.filter((s) => s !== me);
  const gift = g.step === 'gift';
  const pick = (ask: string, options: Option[], why: string): Step => (options.length ? { ask, options } : { why });
  const colours = (ask: string, cs: readonly LandColour[], why: string, note?: (c: LandColour) => string): Step =>
    pick(ask, cs.map((c) => ({ key: c, label: LAND_COLOURS[c].set, colour: c, ...(note ? { note: note(c) } : {}), draft: { ...d, colour: c } })), why);
  const seats = (ask: string, ok: (s: SeatId) => boolean, why: string, note: (s: SeatId) => string): Step =>
    pick(ask, foes.filter(ok).map((s) => ({ key: s, label: name(s), note: note(s), draft: { ...d, seat: s } })), why);
  const sets = (s: SeatId) => g.tables[s]!.sets;
  const bankNote = (s: SeatId) => `${bankTotal(g.tables[s]!.bank)} in the bank`;
  const has = (s: LandSet) => `${s.cards.length} of ${LAND_COLOURS[s.colour].rents.length}`;
  const ready: Step = { ready: true };

  if (f.kind === 'money' || f.kind === 'street') return ready;
  if (f.kind === 'wild') {
    if (d.colour) return ready;
    const held = (c: LandColour) => mine.sets.filter((s) => s.colour === c).reduce((n, s) => n + s.cards.length, 0);
    return colours('Which set does it join?', [...f.colours].sort((a, b) => held(b) - held(a)), '', (c) => `you have ${held(c)} of ${LAND_COLOURS[c].rents.length}`);
  }
  if (f.kind === 'rent') {
    const rent = (c: LandColour) => landRent(mine.sets, c) * f.mult;
    if (!d.colour) return colours('Rent for which set?', f.colours.filter((c) => rent(c) > 0).sort((a, b) => rent(b) - rent(a)), 'You have no streets of its colours yet.', (c) => `${rent(c)} from ${f.one ? 'one player' : 'everyone'}`);
    if (f.one && !d.seat) return seats('Who pays?', () => true, '', bankNote);
    const doubles = gift ? [] : hand.filter((c) => c.startsWith('Ldouble#')).slice(0, g.plays - 1);
    if (doubles.length && !d.cards)
      return pick('Use a Double Up too?', [0, ...doubles.map((_, i) => i + 1)].map((n) => ({ key: `x${n}`, label: n ? `Rent of ${rent(d.colour!) * 2 ** n}` : `Just ${rent(d.colour!)}`, ...(n ? { note: `uses ${n + 1} plays` } : {}), draft: { ...d, cards: doubles.slice(0, n) } })), '');
    return ready;
  }

  const anyTheirs = (full: boolean) => foes.flatMap((s) => sets(s).filter((x) => x.full === full).map((x) => ({ s, x })));
  switch (f.act) {
    case 'no':
      return { why: 'Keep it. You get to use it when someone aims a card at you.' };
    case 'double':
      return { why: 'Play a rent card, and you can add this to it.' };
    case 'fresh':
    case 'treat':
      return ready;
    case 'encore':
      return gift ? { why: 'This one can only go in your bank.' } : ready;
    case 'fullhand':
      return hand.length - (gift ? 0 : 1) < LAND_HAND ? ready : { why: 'Your hand is full already.' };
    case 'takeover':
      return d.take ? ready : pick('Which full set do you take?', anyTheirs(true).map(({ s, x }) => ({ key: x.cards[0]!, label: `${name(s)}: ${LAND_COLOURS[x.colour].set}`, colour: x.colour, draft: { ...d, take: x.cards[0]!, seat: s } })), 'Nobody else has a full set yet.');
    case 'snatch':
    case 'swap': {
      const give = mine.sets.filter((x) => !x.full).flatMap((x) => x.cards.map((c) => ({ c, x })));
      if (f.act === 'swap' && !give.length) return { why: 'You have no street to trade that is outside a full set.' };
      if (!d.take) return pick(f.act === 'swap' ? 'Which street do you want?' : 'Which street do you take?', anyTheirs(false).flatMap(({ s, x }) => x.cards.map((c) => ({ key: c, label: cardLabel(c, x.colour), note: name(s), colour: x.colour, draft: { ...d, take: c, seat: s } }))), 'Nobody has a street outside a full set.');
      if (f.act === 'swap' && !d.give) return pick('Which of yours do you give?', give.map(({ c, x }) => ({ key: c, label: cardLabel(c, x.colour), colour: x.colour, draft: { ...d, give: c } })), '');
      return ready;
    }
    case 'payup':
    case 'bigbill':
      return d.seat ? ready : seats('Who pays you?', () => true, '', bankNote);
    case 'callin':
      return d.seat ? ready : seats('Whose IOU do you take?', (s) => g.owes.filter((o) => o.from === s).length < IOUS, 'Everyone’s IOUs are out.', (s) => `${g.tables[s]!.hand} cards in hand`);
    case 'bankswap':
      if (!mine.bank.length) return { why: 'Your own bank is empty: nothing to trade.' };
      return d.seat ? ready : seats('Trade banks with whom?', () => true, '', (s) => `${bankNote(s)}; yours has ${bankTotal(mine.bank)}`);
    case 'audit':
      return d.seat ? ready : seats('Whose bank is given away?', (s) => g.tables[s]!.bank.length > 1, 'Nobody has two cards in the bank.', bankNote);
    case 'eviction': {
      const n = (s: SeatId) => sets(s).reduce((m, x) => m + x.cards.length, 0);
      return d.seat ? ready : seats('Who gives their streets away?', (s) => n(s) > 1, 'Nobody has two streets.', (s) => `${n(s)} streets`);
    }
    case 'shakedown':
      if (!d.seat) return seats('Whose hand? You can’t see it. Next you name a kind and take all of it.', (s) => g.tables[s]!.hand > 0, 'Everyone’s hand is empty.', (s) => `${g.tables[s]!.hand} cards`);
      return d.want ? ready : pick('Take all their…', ([['streets', 'Streets'], ['money', 'Money'], ['actions', 'Actions']] as const).map(([want, label]) => ({ key: want, label, draft: { ...d, want } })), '');
    case 'floor':
    case 'tower':
    case 'kiosk': {
      if (gift) return { why: 'This one can only go in your bank.' };
      const on = (x: LandSet) => x.builds.map((b) => cardName(b));
      const fits = mine.sets.filter((x) => (f.act === 'kiosk' ? !on(x).includes('Kiosk') : x.full && x.colour !== 'tram' && x.colour !== 'works' && (f.act === 'floor' ? !on(x).includes('Floor') : on(x).includes('Floor') && !on(x).includes('Tower'))));
      return d.colour ? ready : colours('Build on which set?', [...new Set(fits.map((x) => x.colour))], f.act === 'kiosk' ? 'You have no street without a Kiosk.' : f.act === 'floor' ? 'You need a full set first (not trams or works).' : 'You need a full set with a Floor first.');
    }
    case 'sweep':
      return d.colour ? ready : colours('Take which colour?', LAND_COLOUR_IDS.filter((c) => reach(c) > 0), 'Nobody else has a street.', (c) => `${reach(c)} street${reach(c) === 1 ? '' : 's'}`);
    case 'bankraid':
    case 'streetraid': {
      const bank = f.act === 'bankraid';
      const pool = (s: SeatId) => (bank ? g.tables[s]!.bank.map((c) => ({ c, colour: undefined })) : sets(s).flatMap((x) => x.cards.map((c) => ({ c, colour: x.colour }))));
      const from = foes.filter((s) => pool(s).length);
      const next = from.find((s) => !d.picks?.[s]);
      if (from.length && !next) return ready;
      return pick(`Take which ${bank ? 'card from' : 'street from'} ${next ? name(next) : ''}?`, next ? pool(next).map(({ c, colour }) => ({ key: c, label: cardLabel(c, colour), ...(bank ? { note: `worth ${landFace(c).value}` } : {}), ...(colour ? { colour } : {}), draft: { ...d, picks: { ...d.picks, [next]: c } } })) : [], bank ? 'Every bank is empty.' : 'Nobody has a street.');
    }
  }
  /** Streets a Clean Sweep of `c` would take: laid as it, or wilds that could be. */
  function reach(c: LandColour): number {
    return foes.flatMap(sets).flatMap((x) => x.cards.filter((id) => { const w = landFace(id); return x.colour === c || isAnyWild(id) || (w.kind === 'wild' && w.colours.includes(c)); })).length;
  }
}
