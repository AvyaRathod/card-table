import { engine, seededRng } from '@cardtable/engine';
import type { Intent, Seat } from '@cardtable/schema';
import { TOD_PACKS, truthOrDareDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { TruthOrDare } from './TruthOrDare';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);

/** A Truth or Dare room driven in process; `ui(seat)` renders that seat's screen (freshly, so no spin animation wait). */
function game() {
  const seats: Seat[] = ['Ravi', 'Asha', 'Meera', 'Dev'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, truthOrDareDef('singles'), seats, seededRng(4), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const ui = (seat: string) => {
    cleanup();
    t.actAs(seat);
    const send = (intent: Intent) => t.send({ type: 'intent', reqId: `r${n++}`, intent });
    render(<TruthOrDare snap={view.snapshot!} viewer={seat} sendRules={send} />);
    return view.snapshot!;
  };
  return { ui };
}

const dares = TOD_PACKS['tod-singles']!.answers;

describe('Truth or Dare screen', () => {
  it('spin, truth or dare, the asker picks from 5 secret options, everyone sees it, Done', () => {
    const { ui } = game();
    ui('s2');
    expect(screen.queryByRole('button', { name: 'Spin' })).toBeNull(); // not your spin
    expect(screen.getByLabelText('Players').querySelectorAll('.tod-seat')).toHaveLength(4);
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Spin' }));
    const { asker, answerer } = ui('s1').rules!.spin!;

    ui(answerer!);
    fireEvent.click(screen.getByRole('button', { name: 'Dare' }));

    // The answerer (and everyone else) sees no options.
    ui(answerer!);
    expect(screen.queryByLabelText('Dare options')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();

    ui(asker!);
    const opts = within(screen.getByLabelText('Dare options')).getAllByRole('button');
    expect(opts).toHaveLength(5);
    const text = opts[1]!.textContent!;
    expect(dares).toContain(text);
    fireEvent.click(opts[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    ui(answerer!);
    expect(screen.getByLabelText('Dare').textContent).toContain(text);
    expect(screen.getByRole('button', { name: 'Pass' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();

    ui(asker!);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(ui(asker!).rules!.spin!.step).toBe('spin');
    expect(screen.getByRole('button', { name: 'Spin' })).toBeTruthy(); // the asker spins next
  });
});
