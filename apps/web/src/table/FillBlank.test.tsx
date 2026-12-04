import { engine, seededRng } from '@cardtable/engine';
import type { Intent, Seat } from '@cardtable/schema';
import { PACKS, fillBlankDef, withCustomAnswers } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { FillBlank, cardText } from './FillBlank';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);

/** A Fill the Blank room driven in process; `ui(seat)` renders that seat's screen. */
function game() {
  const seats: Seat[] = ['Ravi', 'Asha', 'Meera'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, fillBlankDef(), seats, seededRng(3), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const ui = (seat: string) => {
    cleanup();
    t.actAs(seat);
    const send = (intent: Intent) => t.send({ type: 'intent', reqId: `r${n++}`, intent });
    render(<FillBlank snap={view.snapshot!} viewer={seat} sendRules={send} />);
    return () => view.snapshot!;
  };
  return { ui };
}

describe('Fill the Blank screen', () => {
  it('tap a card and Submit; the judge picks from anonymous cards; the winner scores', () => {
    const { ui } = game();
    ui('s1');
    expect(screen.getByText('Waiting for 2…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();

    for (const seat of ['s2', 's3']) {
      ui(seat);
      const submit = screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement;
      expect(submit.disabled).toBe(true);
      const cards = within(screen.getByRole('list', { name: 'Your cards' })).getAllByRole('button');
      expect(cards).toHaveLength(7);
      fireEvent.click(cards[0]!);
      expect(submit.disabled).toBe(false);
      fireEvent.click(submit);
    }

    const snap = ui('s1');
    expect(screen.getByText('Pick the winner')).toBeTruthy();
    const played = within(screen.getByRole('list', { name: 'Played cards' })).getAllByRole('button');
    expect(played).toHaveLength(2);
    fireEvent.click(played[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }));
    const j = snap().rules!.judge!;
    expect(Object.values(j.scores).reduce((a, b) => a + b)).toBe(1);
    expect(j.judge).toBe('s2');

    ui('s1');
    expect(screen.getByRole('status').textContent).toMatch(/won:/);
  });
});

describe('cardText with shared cards', () => {
  it('resolves the last answer ids to the custom cards, the rest to the pack', () => {
    const n = PACKS.family!.answers.length;
    const mine = Array.from({ length: 28 }, (_, i) => `<b>Mine ${i}</b>`);
    const both = withCustomAnswers(fillBlankDef(), 'both', mine);
    expect(cardText(both, 'A0#0')).toBe(PACKS.family!.answers[0]);
    expect(cardText(both, `A${n}#0`)).toBe('<b>Mine 0</b>'); // plain text; React escapes it
    expect(cardText(withCustomAnswers(fillBlankDef(), 'shared', mine), 'A27#0')).toBe('<b>Mine 27</b>');
    expect(cardText(both, 'P0#0')).toBe(PACKS.family!.prompts[0]);
  });
});
