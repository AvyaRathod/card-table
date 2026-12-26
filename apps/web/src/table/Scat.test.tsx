import { engine, seededRng } from '@cardtable/engine';
import { scatBest } from '@cardtable/rules';
import type { Intent, Seat } from '@cardtable/schema';
import { scatDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { Scat, ScatStandings } from './Scat';
import { cardText } from './model';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);

/** A room driven in process; `ui(seat)` renders that seat's screen from what that seat's phone received. */
function game(names: string[], lives = 3) {
  const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, scatDef(lives), seats, seededRng(4), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  return (seat: string) => {
    cleanup();
    t.actAs(seat);
    render(<Scat snap={view.snapshot!} viewer={seat} sendRules={(intent: Intent) => t.send({ type: 'intent', reqId: `r${n++}`, intent })} />);
    return view.snapshot!;
  };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const taps = () => screen.queryAllByRole('button', { name: /^(Stock|Discard pile|Your card)/ }).length;
const status = () => document.querySelector('.fb-status')!.textContent;

describe('Scat screen', () => {
  it('says what to do, lights only what can be tapped, and keeps the drawn card private', () => {
    const ui = game(['Ravi', 'Asha', 'Meera']);
    const mine = ui('s1').rules!.hands!.s1!;
    expect(status()).toBe('Take a card, or knock to end the round');
    expect(taps()).toBe(2);
    expect(document.querySelector('.sc-score')!.textContent).toContain(`Your score: ${scatBest(mine).score} in `);
    expect(document.querySelectorAll('.sc-hand .counts')).toHaveLength(scatBest(mine).counts.length);
    press(/^Stock/);
    ui('s2');
    expect(status()).toBe('Ravi drew from the stock and is choosing a discard…');
    expect(taps()).toBe(0);
    const hand = ui('s1').rules!.hands!.s1!;
    expect(status()).toBe('Tap a card to discard');
    expect(taps()).toBe(4);
    expect(screen.queryByRole('button', { name: 'Knock' })).toBeNull();
    press(`Your card: ${cardText(hand[3]!)}`);
    ui('s2');
    press(`Discard pile: ${cardText(hand[3]!)}`);
    ui('s3');
    expect(status()).toBe(`Asha took ${cardText(hand[3]!)} and is choosing a discard…`);
  });

  it('Knock asks first; then last turns, every hand on show, and the host moves on', () => {
    const ui = game(['Ravi', 'Asha']);
    ui('s1');
    press('Knock');
    expect(status()).toMatch(/^Knock with .+\? Everyone else gets one last turn$/);
    press('Not yet');
    expect(status()).toBe('Take a card, or knock to end the round');
    press('Knock');
    press('Yes, knock');
    ui('s2');
    expect(status()).toBe('Ravi knocked. Your last turn: take a card');
    expect(screen.queryByRole('button', { name: 'Knock' })).toBeNull();
    press(/^Discard pile/);
    const hand = ui('s2').rules!.hands!.s2!;
    press(`Your card: ${cardText(hand[3]!)}`);
    const snap = ui('s2');
    const { lost } = snap.rules!.scat!.shown!;
    expect(status()).toBe(`Ravi knocked. Here are all the cards${lost.length ? (lost[0] === 's2' ? 'You lose a life' : 'Ravi loses a life') : 'All tied: nobody loses a life'}`);
    expect(screen.getByLabelText('Everyone’s cards').querySelectorAll('.sc-card')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: 'Next round' })).toBeNull();
    ui('s1');
    press('Next round');
    expect(ui('s1').rules!.round).toBe(2);
  });

  it('a player out of lives watches; standings: the last one left, then by how long they lasted', () => {
    const ui = game(['Ravi', 'Asha', 'Meera']);
    const snap = ui('s2');
    const scat = { ...snap.rules!.scat!, lives: { s1: 0, s2: 0, s3: 2 }, out: { s1: 6, s2: 4 } };
    const over = { ...snap, rules: { ...snap.rules!, hands: {}, scat } };
    cleanup();
    render(<Scat snap={over} viewer="s2" />);
    expect(screen.getByText('You are out of lives. Stay and watch who wins')).toBeTruthy();
    cleanup();
    render(<ScatStandings snap={over} viewer="s1" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Meera 2 lives left', 'You Out in round 6', 'Asha Out in round 4']);
  });
});
