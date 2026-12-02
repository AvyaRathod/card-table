import type { GameIntent, RulesIntent } from '@cardtable/schema';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Fixture, fixtures } from './fixtures';
import { Table } from './Table';

afterEach(cleanup);
const [rummy, teenPatti, bluff, solitaire, bluffClaim] = fixtures as [Fixture, Fixture, Fixture, Fixture, Fixture];

function setup(f: Fixture, viewer = f.viewer, snapshot = f.snapshot) {
  const send = vi.fn<(i: GameIntent) => void>();
  const sendRules = vi.fn<(i: RulesIntent) => void>();
  render(<Table def={f.def} snapshot={snapshot} viewer={viewer} send={send} sendRules={sendRules} log={f.log} coach={false} />);
  const zone = (name: string) => screen.getByRole('region', { name });
  const bar = () => screen.getByRole('toolbar', { name: 'Actions' });
  const tapCard = (where: string, card: string) => fireEvent.click(within(zone(where)).getByRole('img', { name: card }));
  return { send, sendRules, zone, bar, tapCard };
}

describe('layout (R5)', () => {
  it('separates other players, the table and your cards; opponents show name, host badge and card count', () => {
    const { zone } = setup(rummy);
    for (const area of ['Other players', 'Table', 'Your cards']) expect(zone(area)).toBeTruthy();
    expect([...document.querySelectorAll('.opp-label')].map((n) => n.textContent)).toEqual(['Asha', 'Meera', 'Dev']);
    expect(screen.getByText('Host')).toBeTruthy();
    expect(screen.getByText(/14 cards/)).toBeTruthy();
    expect(within(zone('Draw pile')).getByLabelText('52 cards')).toBeTruthy();
    expect(within(zone('Discard pile')).getByRole('img', { name: '7♠' })).toBeTruthy();
    expect(within(zone('your hand')).getAllByRole('button', { pressed: false })).toHaveLength(13);
    expect(screen.getByRole('img', { name: '5♥' })).toBeTruthy(); // opponent melds are face up
  });

  it('labels piles with a plain name and, before your first move, what they are for', () => {
    const { zone } = setup(rummy);
    expect(within(zone('Discard pile')).getByText(/anyone may take it/)).toBeTruthy();
  });

  it('puts the hand last, below your other zones', () => {
    setup(rummy);
    expect([...document.querySelectorAll('.mine .zone')].map((z) => z.getAttribute('aria-label'))).toEqual(['your melds', 'your hand']);
  });

  it('Solitaire: table only, columns named in plain words', () => {
    const { zone } = setup(solitaire);
    expect(screen.queryByRole('region', { name: 'Other players' })).toBeNull();
    expect(within(zone('Column 4')).getAllByRole('img')).toHaveLength(5);
  });

  it('always shows a Rules button that opens the how-to-play sheet', () => {
    setup(rummy);
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    const sheet = screen.getByRole('dialog', { name: 'How to play 13-card Rummy' });
    expect(within(sheet).getByText('On your turn')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('action bar (R6/R7): named buttons from permissions', () => {
  it('select cards → Discard / Put in melds; no GM-only destinations for a player', () => {
    const { send, bar, tapCard } = setup(rummy);
    tapCard('your hand', 'A♠');
    tapCard('your hand', '5♠');
    expect(within(bar()).getByText('A♠ 5♠ selected · from your hand')).toBeTruthy();
    expect(within(bar()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Discard', 'Put in melds']);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Discard' }));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: ['AS#0', '5S#0'] } });
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('shortcut: tap a card then a pile; a pile that is not allowed says why instead of doing nothing', () => {
    const { send, zone, tapCard } = setup(rummy);
    tapCard('your hand', 'A♠');
    fireEvent.click(zone('Discard pile'));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: ['AS#0'] } });
    tapCard('your hand', 'K♥');
    fireEvent.click(zone('Draw pile'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toBe("You can't put those cards on Draw pile.");
  });

  it('tapping a selected card again deselects it', () => {
    const { tapCard } = setup(rummy);
    tapCard('your hand', 'A♠');
    tapCard('your hand', 'A♠');
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('tap a pile to see what you can do: Draw a card / Take the top card', () => {
    const { send, zone, bar } = setup(rummy);
    fireEvent.click(zone('Draw pile'));
    expect(within(bar()).getByText(/Face down/)).toBeTruthy();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Draw a card' }));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } });
    fireEvent.click(zone('Discard pile'));
    expect(within(bar()).getByRole('button', { name: 'Take the top card (7♠)' })).toBeTruthy();
  });

  it('Solitaire: tap the Waste, then a named column; a column card takes its run with it', () => {
    const { send, zone, bar, tapCard } = setup(solitaire);
    fireEvent.click(zone('Waste'));
    fireEvent.click(within(bar()).getByRole('button', { name: 'To column 1' }));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'waste' }, to: { zone: 't1' }, cards: { ids: ['8D#0'] } });
    tapCard('Column 4', 'J♦');
    expect(within(bar()).getByText('J♦ 10♠ selected · from Column 4')).toBeTruthy();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(zone('Stock'));
    expect(within(bar()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Turn over onto Waste']);
  });

  it('sort hand sends the full order', () => {
    const { send } = setup(rummy);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by rank' }));
    const intent = send.mock.calls[0]![0] as Extract<GameIntent, { type: 'sort' }>;
    expect(intent.zone).toEqual({ zone: 'hand', seat: 's1' });
    expect(intent.order.slice(0, 3)).toEqual(['AS#0', '2H#0', '3C#0']);
  });

  it('Shuffle is offered on the draw pile to the host only', () => {
    const { zone } = setup(rummy);
    fireEvent.click(zone('Draw pile'));
    expect(screen.queryByRole('button', { name: 'Shuffle (host)' })).toBeNull();
    cleanup();
    setup(rummy, 's2');
    fireEvent.click(screen.getByRole('region', { name: 'Draw pile' }));
    expect(screen.getByRole('button', { name: 'Shuffle (host)' })).toBeTruthy();
  });

  it('Teen Patti (blind): your face-down cards can be peeked (look: owner) but not sorted', () => {
    const { send, zone, bar } = setup(teenPatti);
    expect(screen.queryByRole('button', { name: /Sort/ })).toBeNull();
    fireEvent.click(within(zone('your hand')).getAllByRole('button', { pressed: false })[0]!);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Peek (only you see)' }));
    expect(send).toHaveBeenCalledWith({ type: 'peek', zone: { zone: 'hand', seat: 's1' }, cards: { at: [0] } });
  });

  it("tapping another player's cards explains why nothing happens", () => {
    setup(rummy);
    fireEvent.click(within(document.querySelector('.opponent') as HTMLElement).getByRole('img', { name: '5♥' }));
    expect(screen.getByRole('alert').textContent).toBe("Those are Asha's cards.");
  });

  it('Show my cards is offered for your own hand', () => {
    const { send } = setup(rummy);
    fireEvent.click(screen.getByRole('button', { name: 'Show my cards' }));
    expect(send).toHaveBeenCalledWith({ type: 'reveal', zone: { zone: 'hand', seat: 's1' } });
  });
});

describe('what to do now', () => {
  it('names whose turn it is and what you should do', () => {
    setup(rummy);
    const guide = screen.getByRole('status', { name: 'What to do now' });
    expect(guide.textContent).toMatch(/Dev's turn.*Waiting for Dev/);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
  });

  it('on your turn: hint, glowing piles and an End turn button', () => {
    const { send, zone } = setup(rummy, 's1', { ...rummy.snapshot, turn: 's1' });
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toMatch(/Your turn.*Draw 1 card/);
    expect(zone('Draw pile').classList).toContain('glow');
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(send).toHaveBeenCalledWith({ type: 'endTurn' });
  });
});

describe('Bluff (rules game)', () => {
  it('a claim: big banner with Call bluff! / Believe it, and who believed so far', () => {
    const { sendRules } = setup(bluffClaim);
    const claim = screen.getByRole('region', { name: 'Claim' });
    expect(claim.textContent).toMatch(/Kabir says: 2 Kings/);
    expect(claim.textContent).toMatch(/Believed so far: Asha/);
    fireEvent.click(within(claim).getByRole('button', { name: 'Call bluff!' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'challenge' });
    fireEvent.click(within(claim).getByRole('button', { name: 'Believe it' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'pass' });
  });

  it('your turn: select cards → Play face down → the round’s rank is fixed → claim sent', () => {
    const { sendRules, bar, tapCard, zone } = setup(bluff);
    expect(within(zone('Centre pile')).getByText('This round: Kings')).toBeTruthy();
    tapCard('your hand', '2♠');
    tapCard('your hand', '6♣');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Play face down' }));
    fireEvent.click(within(bar()).getByRole('button', { name: 'Play 2 as Kings' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['2S#0', '6C#0'], rank: 'K' });
  });

  it('new round: pick any rank', () => {
    const { sendRules, bar, tapCard } = setup(bluff, 's1', { ...bluff.snapshot, rules: { ...bluff.snapshot.rules!, claim: null } });
    tapCard('your hand', 'Q♠');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Play face down' }));
    fireEvent.click(within(bar()).getByRole('button', { name: 'Claim 1 Queen' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['QS#0'], rank: 'Q' });
  });

  it('you may pass instead of playing; End turn is not shown (turns move by themselves)', () => {
    const { sendRules } = setup(bluff);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'pass' });
  });
});

describe('action log (R8)', () => {
  it('renders events as sentences with hidden cards hidden; the latest line is always visible', () => {
    setup(rummy);
    const log = document.querySelector('.log') as HTMLElement;
    expect(within(log).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'Game started',
      "Asha moved 4♥, 5♥ and 6♥ from Asha's hand to Asha's melds",
      'Meera drew 1 card from Draw pile',
      "Dev's turn",
    ]);
    expect(log.querySelector('summary')!.textContent).toMatch(/Dev's turn/);
  });
});

describe('first-game tour', () => {
  it('shows 3 steps once, then remembers it was seen', () => {
    localStorage.clear();
    render(<Table def={rummy.def} snapshot={rummy.snapshot} viewer="s1" send={() => {}} log={[]} />);
    const tour = screen.getByRole('dialog', { name: 'Quick tour' });
    expect(within(tour).getByText('Your cards')).toBeTruthy();
    fireEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(tour).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog', { name: 'Quick tour' })).toBeNull();
    cleanup();
    render(<Table def={rummy.def} snapshot={rummy.snapshot} viewer="s1" send={() => {}} log={[]} />);
    expect(screen.queryByRole('dialog', { name: 'Quick tour' })).toBeNull();
  });
});
