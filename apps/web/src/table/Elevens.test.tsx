import { engine, seededRng } from '@cardtable/engine';
import type { CardId, Seat, Snapshot } from '@cardtable/schema';
import { elevens } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import type { LocalControls } from '../games/registry';
import { Elevens, ElevensStandings } from './Elevens';
import { emptyRoom, roomReducer } from './useRoom';

vi.mock('../testMode', () => ({ TEST_MODE: false }));
afterEach(cleanup);

const ids = (codes: string) => codes.split(' ').filter(Boolean).map((c) => (c === '_' ? null : (`${c}#0` as CardId)));

/** A two-player game's snapshot for s1, with this centre and hand. */
function snapOf(centre = '', hand = ''): Snapshot {
  const seats: Seat[] = ['Ravi', 'Asha'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, elevens, seats, seededRng(4), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  const snap = view.snapshot!;
  return centre ? { ...snap, rules: { ...snap.rules!, hands: { s1: ids(hand) as CardId[] }, elevens: { ...snap.rules!.elevens!, centre: ids(centre) } } } : snap;
}
const show = (snap: Snapshot, viewer = 's1', local?: LocalControls) => {
  const sent = vi.fn();
  render(<Elevens snap={snap} viewer={viewer} sendRules={sent} {...(local && { local })} />);
  return sent;
};
const tap = (card: string) => fireEvent.click(screen.getByRole('button', { name: card }));
const buttons = () => [...document.querySelectorAll('.el-ways .btn')].map((b) => b.textContent);
const lit = () => [...document.querySelectorAll('.el-centre .hit svg')].map((e) => e.getAttribute('aria-label'));
const status = () => document.querySelector('.fb-status')!.textContent;

describe('Elevens screen', () => {
  it('one way: the centre cards light up and the button names them', () => {
    const sent = show(snapOf('9S 4C 5H KD', '7S 2H 10D'));
    expect(status()).toBe('Your turn: tap a card in your hand.');
    expect(buttons()).toEqual([]);
    tap('7♠');
    expect([lit(), buttons(), status()]).toEqual([['4♣'], ['Take 4♣'], '7♠ and 4♣ make 11.']);
    tap('10♦');
    expect([lit(), buttons(), status()]).toEqual([[], ['Lay it down'], 'Nothing makes 11 with 10♦. It stays in the centre.']);
    fireEvent.click(screen.getByRole('button', { name: 'Lay it down' }));
    expect(sent).toHaveBeenCalledWith({ type: 'elevens', card: '10D#0', take: [] });
  });

  it('several ways: one button each', () => {
    const sent = show(snapOf('9S 4C _ 5H KD', '2H'));
    tap('2♥');
    expect(buttons()).toEqual(['Take 9♠', 'Take 4♣ and 5♥']);
    expect(status()).toBe('2♥ can take more than one way. Pick one.');
    fireEvent.click(screen.getByRole('button', { name: 'Take 4♣ and 5♥' }));
    expect(sent).toHaveBeenCalledWith({ type: 'elevens', card: '2H#0', take: ['4C#0', '5H#0'] });
  });

  it('many ways: tapping centre cards narrows them down until there are buttons', () => {
    const sent = show(snapOf('9S 9H 4C 4D 5H 5C', '2H'));
    tap('2♥');
    expect([buttons(), status()]).toEqual([[], '2♥ can take many ways. Tap the centre cards you want.']);
    tap('4♦');
    expect([lit(), buttons()]).toEqual([['4♦', '5♥', '5♣'], ['Take 4♦ and 5♥', 'Take 4♦ and 5♣']]);
    tap('5♣');
    expect(buttons()).toEqual(['Take 4♦ and 5♣']);
    fireEvent.click(screen.getByRole('button', { name: 'Take 4♦ and 5♣' }));
    expect(sent).toHaveBeenCalledWith({ type: 'elevens', card: '2H#0', take: ['4D#0', '5C#0'] });
  });

  it('a jack sweeps; a stuck queen says why and has no button; all stuck, one may go down', () => {
    show(snapOf('9S 4C KD', 'JH QS'));
    tap('J♥');
    expect(buttons()).toEqual(['Sweep all 3']);
    tap('Q♠');
    expect([buttons(), status()]).toEqual([[], 'No queen in the centre for this queen to take. Tap another card.']);
    cleanup();
    show(snapOf('9S 4C', 'KH QS'));
    tap('Q♠');
    expect(buttons()).toEqual(['Lay it down']);
  });

  it('waiting: nothing can be tapped, and no other hand is on the screen; on a shared phone it says who gets it', () => {
    const snap = snapOf();
    show(snap, 's2');
    expect(status()).toBe('Waiting for Ravi to play a card…');
    expect(document.querySelectorAll('.el-hand button:not(:disabled), .el-ways button')).toHaveLength(0);
    expect(snap.rules!.hands!.s2).toBeUndefined();
    cleanup();
    show(snap, 's2', {} as LocalControls);
    expect(status()).toBe('Pass the phone to Ravi, who taps their name at the top.');
  });

  it('game over: most cards first', () => {
    const snap = snapOf();
    render(<ElevensStandings snap={{ ...snap, rules: { ...snap.rules!, elevens: { ...snap.rules!.elevens!, step: 'over', won: { s1: 1, s2: 27 } } } }} viewer="s1" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Asha: 27 cards', 'You: 1 card']);
  });
});
