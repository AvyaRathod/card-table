import type { GameIntent } from '@cardtable/schema';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Fixture, fixtures } from './fixtures';
import { Table } from './Table';

afterEach(cleanup);
const [rummy, teenPatti, bluff, solitaire] = fixtures as [Fixture, Fixture, Fixture, Fixture];

function setup(f: Fixture, viewer = f.viewer) {
  const send = vi.fn<(i: GameIntent) => void>();
  render(<Table def={f.def} snapshot={f.snapshot} viewer={viewer} send={send} log={f.log} />);
  const zone = (name: string) => screen.getByRole('region', { name });
  return { send, zone };
}

describe('layout (R5)', () => {
  it('shows opponents clockwise with counts, table zones, and your 13-card hand', () => {
    const { zone } = setup(rummy);
    const names = [...document.querySelectorAll('.opp-name')].map((n) => n.textContent);
    expect(names).toEqual(['AshaGM', 'Meera', 'Dev']);
    expect(within(zone('Draw pile')).getByLabelText('52 cards')).toBeTruthy();
    expect(within(zone('Discard pile')).getByRole('img', { name: '7♠' })).toBeTruthy();
    expect(within(zone('your hand')).getAllByRole('button', { pressed: false })).toHaveLength(13);
    expect(within(zone('your hand')).getByRole('img', { name: 'Joker' })).toBeTruthy();
    // Opponent face-up melds are visible; their hands are only a count.
    expect(screen.getByRole('img', { name: '5♥' })).toBeTruthy();
    expect(screen.getAllByLabelText('14 cards')).toHaveLength(1);
  });

  it('puts the hand last, below your other zones', () => {
    setup(rummy);
    const mine = [...document.querySelectorAll('.mine .zone')].map((z) => z.getAttribute('aria-label'));
    expect(mine).toEqual(['your melds', 'your hand']);
  });

  it('renders a table-only game (Solitaire) with no hand or opponents', () => {
    const { zone } = setup(solitaire);
    expect(document.querySelector('.opponents')).toBeNull();
    expect(within(zone('T4')).getAllByRole('img')).toHaveLength(5);
  });
});

describe('interaction (R6/R7)', () => {
  it('tap cards then tap a zone sends one move with card ids', () => {
    const { send, zone } = setup(rummy);
    fireEvent.click(within(zone('your hand')).getByRole('img', { name: 'A♠' }));
    fireEvent.click(within(zone('your hand')).getByRole('img', { name: '5♠' }));
    expect(screen.getByText(/2 selected/)).toBeTruthy();
    fireEvent.click(zone('Discard pile'));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: ['AS#0', '5S#0'] } });
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('tapping a selected card again deselects it', () => {
    const { zone } = setup(rummy);
    const ace = within(zone('your hand')).getByRole('img', { name: 'A♠' });
    fireEvent.click(ace);
    fireEvent.click(ace);
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('tap the draw pile to draw its top card into your hand', () => {
    const { send, zone } = setup(rummy);
    fireEvent.click(zone('Draw pile'));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } });
  });

  it('no hand (Solitaire): tap a pile picks its top card, tap another zone moves it', () => {
    const { send, zone } = setup(solitaire);
    fireEvent.click(zone('Waste pile'));
    fireEvent.click(zone('T1'));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'waste' }, to: { zone: 't1' }, cards: { ids: ['8D#0'] } });
  });

  it('sort hand sends the full order', () => {
    const { send, zone } = setup(rummy);
    fireEvent.click(within(zone('your hand')).getByRole('button', { name: 'Sort A-K' }));
    const intent = send.mock.calls[0]![0] as Extract<GameIntent, { type: 'sort' }>;
    expect(intent.zone).toEqual({ zone: 'hand', seat: 's1' });
    expect(intent.order.slice(0, 3)).toEqual(['AS#0', '2H#0', '3C#0']);
    expect(intent.order).toHaveLength(13);
  });
});

describe('permission-gated actions', () => {
  it('a player sees no Shuffle on the GM-only draw pile; the GM does', () => {
    setup(rummy);
    expect(screen.queryByRole('button', { name: 'Shuffle' })).toBeNull();
    cleanup();
    setup(rummy, 's2');
    expect(within(screen.getByRole('region', { name: 'Draw pile' })).getByRole('button', { name: 'Shuffle' })).toBeTruthy();
  });

  it('Teen Patti: your face-down cards can be peeked (look: owner) but not sorted', () => {
    const { send, zone } = setup(teenPatti);
    const hand = zone('your hand');
    expect(within(hand).queryByRole('button', { name: /Sort/ })).toBeNull();
    fireEvent.click(within(hand).getAllByRole('button', { pressed: false })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Peek' }));
    expect(send).toHaveBeenCalledWith({ type: 'peek', zone: { zone: 'hand', seat: 's1' }, cards: { at: [0] } });
  });

  it("can't select cards in an opponent's hand", () => {
    setup(bluff);
    fireEvent.click(document.querySelector('.opponent .card')!);
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('Reveal is offered on your own hand only', () => {
    setup(rummy);
    expect(screen.getAllByRole('button', { name: 'Reveal' })).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'your hand' })).getByRole('button', { name: 'Reveal' })).toBeTruthy();
  });
});

describe('action log (R8)', () => {
  it('renders events as sentences with hidden cards hidden', () => {
    setup(rummy);
    const log = document.querySelector('.log')!;
    expect(within(log as HTMLElement).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'Game started',
      "Asha moved 4♥, 5♥ and 6♥ from Asha's hand to Asha's melds",
      'Meera drew 1 card from Draw pile',
      "Dev's turn",
    ]);
  });
});
