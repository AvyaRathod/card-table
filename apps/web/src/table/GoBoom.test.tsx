import { engine, seededRng } from '@cardtable/engine';
import { boomFits } from '@cardtable/rules';
import type { Intent, Seat, Snapshot } from '@cardtable/schema';
import { goBoom } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { GoBoom, GoBoomStandings } from './GoBoom';
import { emptyRoom, roomReducer } from './useRoom';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A game on one phone; `ui(seat)` passes it to that seat and renders what it may see. */
function game(names: string[], seed: number) {
  const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, goBoom, seats, seededRng(seed), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const ui = (seat: string): Snapshot => {
    cleanup();
    t.actAs(seat);
    render(<GoBoom snap={view.snapshot!} viewer={seat} sendRules={(intent: Intent) => t.send({ type: 'intent', reqId: `r${n++}`, intent })} />);
    return view.snapshot!;
  };
  return { ui };
}
const status = () => document.querySelector('.fb-status')!.textContent!;
const lit = () => screen.queryAllByRole('button', { name: /^(Play|Draw pile)/ });
const boomOf = (s: Snapshot) => s.rules!.boom!;

describe('Go Boom screen', () => {
  it('says what to do at every step, lights only what can be tapped, and plays to the end', () => {
    const seen = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { ui } = game(['Ravi', 'Asha', 'Meera'], seed);
      for (let i = 0; i < 300; i++) {
        let snap = ui('s1');
        const b = boomOf(snap);
        if (b.step === 'over') break;
        if (b.step === 'won') {
          expect(status()).toMatch(/^(You|Asha|Meera) won the hand$/);
          expect(document.querySelectorAll('.gb-mid .gb-play')).toHaveLength(b.played.length);
          expect(document.querySelector('.gb-best')!.textContent).toBe('Won');
          expect(lit()).toEqual([]);
          vi.advanceTimersByTime(3000);
          continue;
        }
        if (b.skipped.length) seen.add(document.querySelector('.gb-skip')!.textContent!.replace(/ (Asha|Meera) /, ' X '));
        const other = b.order.find((s) => s !== b.turn)!;
        ui(other);
        expect(lit()).toEqual([]);
        snap = ui(b.turn!);
        const hand = snap.rules!.hands![b.turn!]!;
        expect(Object.keys(snap.rules!.hands!)).toEqual([b.turn]);
        const fits = hand.filter((c) => boomFits(c, b.start));
        expect(lit()).toHaveLength(fits.length || 1);
        if (!b.start) expect(status()).toBe('Start the hand with any card');
        else if (fits.length) expect(status()).toMatch(/^Play a (spade|heart|diamond|club) or an? (ace|king|queen|jack|\d+)$/);
        else expect(status()).toBe('Nothing fits. Tap the pile to draw');
        seen.add(status().slice(0, 5));
        fireEvent.click(lit()[0]!);
      }
      const end = ui('s1');
      expect(boomOf(end).step).toBe('over');
      expect(status()).toMatch(/^(You have|Asha has|Meera has) no cards left$/);
      cleanup();
      render(<GoBoomStandings snap={end} viewer="s1" />);
      expect(screen.getAllByRole('listitem')[0]!.textContent).toMatch(/ 0$/);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['Start', 'Play ', 'Nothi']));
  }, 20_000); // six whole games: over the default 5 s when every test file runs at once

  it('names what to match and who skipped', () => {
    const { ui } = game(['Ravi', 'Asha', 'Meera'], 1);
    const snap = ui('s1');
    const at = (skipped: string[]) => {
      cleanup();
      const boom = { ...boomOf(snap), turn: 's1', start: '7H#0', played: [{ seat: 's2', card: '7H#0' }], best: 's2', skipped, stock: 0 };
      render(<GoBoom snap={{ ...snap, rules: { ...snap.rules!, boom, hands: { s1: ['8H#0', 'AC#0'] } } }} viewer="s1" />);
      return document.querySelector('.gb-skip')?.textContent;
    };
    expect(at([])).toBeUndefined();
    expect(screen.getByRole('figure', { name: 'Card to match' }).textContent).toContain('Match thishearts or 7AshaHighest');
    expect(status()).toBe('Play a heart or a 7');
    expect(lit().map((x) => x.getAttribute('aria-label'))).toEqual(['Play 8♥']);
    expect(at(['s3'])).toBe('The pile is empty, Meera skips');
    expect(at(['s3', 's2'])).toBe('The pile is empty, Meera and Asha skip');
  });
});
