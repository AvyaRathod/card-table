import { type Intent, parseCardId, type Seat } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { engine, seededRng } from '@cardtable/engine';
import { kaaliTeeri } from '@cardtable/templates';
import { emptyRoom, roomReducer } from '../table/useRoom';
import { InProcessTransport } from './inProcess';

const seats: Seat[] = ['Ravi', 'Asha', 'Meera', 'Dev', 'Kabir'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));

describe('offline Kaali Teeri: the partner stays secret until the called card is played', () => {
  it('redaction: other seats never see who holds the called card; everyone sees the reveal', () => {
    const t = new InProcessTransport(engine, kaaliTeeri, seats, seededRng(4), () => 0);
    let view = emptyRoom;
    t.onMessage((m) => (view = roomReducer(engine, view, m)));
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    let n = 0;
    const send = (seat: string, intent: Intent) => {
      t.actAs(seat);
      t.send({ type: 'intent', reqId: `r${n++}`, intent });
      expect(view.error).toBeNull();
    };
    const hand = (seat: string) => {
      t.actAs(seat);
      return view.snapshot!.zones[`hand@${seat}`]!.cards.map((c) => ('id' in c ? c.id : '?'));
    };
    expect(hand('s1')).toHaveLength(10);

    send('s1', { type: 'bid', amount: 125 });
    for (const s of ['s2', 's3', 's4', 's5']) send(s, { type: 'pass' });
    send('s1', { type: 'chooseTrump', suit: 'S' });
    const mine = hand('s1');
    const codes = ['AH', 'AD', 'AC', 'KH', 'KD', 'KC', 'QH', 'QD'].filter((c) => !mine.includes(`${c}#0`)).slice(0, 2);
    send('s1', { type: 'callPartners', cards: codes });
    const holders = new Map(codes.map((c) => [c, ['s2', 's3', 's4', 's5'].find((s) => hand(s).includes(`${c}#0`))!]));
    const first = codes[0]!;
    const holder = holders.get(first)!;
    const other = ['s2', 's3', 's4', 's5'].find((s) => s !== holder && ![...holders.values()].includes(s)) ?? 's1';

    // Play until the first called card hits the table, checking an outsider's view every step.
    for (let guard = 0; guard < 60; guard++) {
      t.actAs(other);
      const leak = JSON.stringify({ snap: view.snapshot!.zones, log: view.log.filter((e) => e.kind !== 'moved' || e.to.zone !== 'trick') });
      expect(leak.includes(`${first}#0`)).toBe(false);
      expect(view.snapshot!.rules!.auction!.partners).not.toContain(holder);
      const seat = view.snapshot!.turn!;
      const cards = hand(seat);
      const led = view.snapshot!.zones.trick!.cards[0];
      const suit = led && 'id' in led ? parseCardId(led.id).suit : null;
      const card = seat === holder && cards.includes(`${first}#0`) && (!suit || suit === parseCardId(`${first}#0`).suit || !cards.some((c) => parseCardId(c).suit === suit))
        ? `${first}#0`
        : (cards.find((c) => suit && parseCardId(c).suit === suit && c !== `${first}#0`) ?? cards.find((c) => c !== `${first}#0` || cards.length === 1)!);
      send(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [card] } });
      if (card === `${first}#0`) break;
    }
    for (const s of ['s1', 's2', 's3', 's4', 's5']) {
      t.actAs(s);
      expect(view.snapshot!.rules!.auction!.partners).toContain(holder);
    }
  });
});
