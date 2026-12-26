import { engine, seededRng } from '@cardtable/engine';
import { SAME_LOCK_MS, sameMatch, sameSymbols } from '@cardtable/rules';
import type { Seat } from '@cardtable/schema';
import { sameSameDef } from '@cardtable/templates';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { SAME_ART, sameSpots } from './SameArt';
import { SameSame, SameStandings } from './SameSame';
import { emptyRoom, roomReducer } from './useRoom';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => (cleanup(), vi.useRealTimers()));

/** Both players' taps in one room; the screen shown is Ravi's (s1). */
function start() {
  const seats: Seat[] = ['Ravi', 'Asha'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, sameSameDef(), seats, seededRng(4));
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const send = (seat: string, intent: Parameters<NonNullable<Parameters<typeof SameSame>[0]['sendRules']>>[0]) => {
    t.actAs(seat);
    t.send({ type: 'intent', reqId: `r${n++}`, intent });
    t.actAs('s1');
    ui.rerender(screenOf());
  };
  const screenOf = () => <SameSame snap={view.snapshot!} viewer="s1" sendRules={(i) => send('s1', i)} />;
  const ui = render(screenOf());
  const g = () => view.snapshot!.rules!.same!;
  const pic = (label: string, symbol: number) => within(screen.getByRole('region', { name: label })).getByRole('button', { name: SAME_ART[symbol]![0] });
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  wait(600);
  return { send, g, pic, wait, view: () => view.snapshot! };
}

describe('Same Same', () => {
  it('57 pictures with 57 names; the 8 on a card never touch or leave it', () => {
    expect(new Set(SAME_ART.map(([name]) => name)).size).toBe(57);
    for (let card = 0; card < 57; card++) {
      const s = sameSpots(card);
      expect(s).toHaveLength(8);
      for (const [i, a] of s.entries()) {
        expect(Math.hypot(a.x - 50, a.y - 50) + a.w / 2).toBeLessThan(49);
        for (const b of s.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.w + b.w) / 2);
      }
    }
  });

  it('either card takes the tap; nothing is marked before it, and the match is named after it', () => {
    const r = start();
    expect(screen.getByText(/Find the one picture that is on both cards/)).toBeTruthy();
    expect(screen.getByText('20 cards left')).toBeTruthy();
    for (const label of ['Your card', 'Centre card']) {
      expect(document.querySelector('.match, .wrong')).toBeNull();
      const match = sameMatch(r.g().centre!, r.g().tops.s1!);
      fireEvent.click(r.pic(label, match));
      expect(screen.getByText(`You got it: ${SAME_ART[match]![0]}!`)).toBeTruthy();
      r.wait(3000);
    }
    expect(r.g().won).toEqual({ s1: 3, s2: 1 });
    expect(screen.getByText('18 cards left')).toBeTruthy();
  });

  it('a wrong tap says so, blocks both cards for 2 seconds, then they work again', () => {
    const r = start();
    const match = sameMatch(r.g().centre!, r.g().tops.s1!);
    const bad = sameSymbols(r.g().centre!).find((s) => s !== match)!;
    fireEvent.click(r.pic('Centre card', bad));
    expect(screen.getByText(/Not on both cards. Wait 2 seconds/)).toBeTruthy();
    fireEvent.click(r.pic('Centre card', match));
    expect(r.g().n).toBe(1);
    r.wait(SAME_LOCK_MS);
    fireEvent.click(r.pic('Centre card', match));
    expect(r.g().n).toBe(2);
  });

  it('someone else is faster: says who and what, and a tap already on its way is ignored without a wait', () => {
    const r = start();
    const match = sameMatch(r.g().centre!, r.g().tops.s2!);
    r.send('s2', { type: 'same', card: r.g().centre!, symbol: match });
    expect(screen.getByText(`Asha got it: ${SAME_ART[match]![0]}`)).toBeTruthy();
    const bad = sameSymbols(r.g().centre!).find((s) => s !== sameMatch(r.g().centre!, r.g().tops.s1!))!;
    fireEvent.click(r.pic('Centre card', bad));
    expect(r.g().misses.s1).toBe(0);
  });

  it('time runs out: a new card comes up, and the screen says what it was', () => {
    const r = start();
    const match = sameMatch(r.g().centre!, r.g().tops.s1!);
    r.wait(30_000);
    r.send('s2', { type: 'same', card: 0, symbol: 0 }); // any message: draw the screen again
    expect(r.g().n).toBe(2);
    expect(screen.getByText(new RegExp(`Nobody found it in time. It was the ${SAME_ART[match]![0]}`))).toBeTruthy();
  });

  it('game over lists the cards, most first', () => {
    const r = start();
    while (r.g().centre !== null) r.send('s2', { type: 'same', card: r.g().centre!, symbol: sameMatch(r.g().centre!, r.g().tops.s2!) });
    cleanup();
    render(<SameStandings snap={r.view()} viewer="s1" />);
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Asha 21 cards', 'You 1 card']);
  });
});
