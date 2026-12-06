import { engine, seededRng } from '@cardtable/engine';
import type { RulesIntent } from '@cardtable/schema';
import { klondikeDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { emptyRoom, roomReducer } from '../table/useRoom';
import { Solitaire } from './Solitaire';

afterEach(cleanup);
const you = [{ id: 's1', name: 'You', role: 'gm' as const, plays: true }];

function setup() {
  const t = new InProcessTransport(engine, klondikeDef('medium'), you, seededRng(42), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  const sendRules = vi.fn((i: RulesIntent) => t.send({ type: 'intent', reqId: 'x', intent: i }));
  const local = { undoCount: 0, undo: vi.fn(), restart: vi.fn(), newGame: vi.fn(), home: vi.fn() };
  const ui = () => <Solitaire snap={view.snapshot!} viewer="s1" sendRules={sendRules} local={{ ...local, undoCount: t.undoCount }} />;
  const r = render(ui());
  return { sendRules, local, rerender: () => r.rerender(ui()), view: () => view };
}

describe('Solitaire screen', () => {
  it('tapping the stock turns a card; the bar and counter follow', () => {
    const s = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Stock, 24 cards/ }).firstElementChild!);
    expect(s.sendRules).toHaveBeenCalledWith({ type: 'stock' });
    s.rerender();
    expect(screen.getByText('1 move')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /^Level: Medium/ }));
    expect(s.local.newGame).toHaveBeenCalledWith({ level: 'hard' });
  });
});
