import type { GameIntent, RulesIntent } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHALLENGE_SECONDS } from '@cardtable/rules';
import { type Fixture, fixtures } from './fixtures';
import { addSampleGame } from '../../../../packages/templates/test/sampleGame';
import { Table } from './Table';

addSampleGame(); // its help names the piles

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

  it('labels piles with a plain name only: what they are for lives in the rules sheet', () => {
    const { zone } = setup(rummy);
    expect(within(zone('Discard pile')).getByText('Discard pile')).toBeTruthy();
    expect(within(zone('Discard pile')).queryByText(/anyone may take it/)).toBeNull();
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
    expect(within(bar()).getByText('A♠ 5♠')).toBeTruthy();
    expect(bar().closest('.thumb')).toBeTruthy(); // under your thumb, not at the top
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
    expect(screen.getByRole('alert').textContent).toBe("Can't go on Draw pile");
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
    expect(within(bar()).getByText('Draw pile · 52')).toBeTruthy();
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
    expect(within(bar()).getByText('J♦ 10♠')).toBeTruthy();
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
    expect(screen.getByRole('alert').textContent).toBe("Asha's cards");
  });

  it('Show my cards is offered for your own hand', () => {
    const { send } = setup(rummy);
    fireEvent.click(screen.getByRole('button', { name: 'Show my cards' }));
    expect(send).toHaveBeenCalledWith({ type: 'reveal', zone: { zone: 'hand', seat: 's1' } });
  });
});

describe('what to do now', () => {
  it('names whose turn it is in a toast that fades; no hint text while you wait', () => {
    vi.useFakeTimers();
    try {
      setup(rummy);
      expect(screen.getByRole('status', { name: 'Turn' }).textContent).toBe("Dev's turn");
      expect(screen.queryByRole('status', { name: 'What to do now' })).toBeNull();
      act(() => void vi.advanceTimersByTime(2500));
      expect(screen.queryByRole('status', { name: 'Turn' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
  });

  it('turn toast: gone after exactly 2s, and a tap dismisses it at once', () => {
    vi.useFakeTimers();
    try {
      setup(rummy);
      act(() => void vi.advanceTimersByTime(1990));
      expect(screen.getByRole('status', { name: 'Turn' })).toBeTruthy();
      act(() => void vi.advanceTimersByTime(10));
      expect(screen.queryByRole('status', { name: 'Turn' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    cleanup();
    setup(rummy);
    fireEvent.click(screen.getByRole('status', { name: 'Turn' }));
    expect(screen.queryByRole('status', { name: 'Turn' })).toBeNull();
  });

  it('on your turn: an End turn button in the thumb dock', () => {
    const { send } = setup(rummy, 's1', { ...rummy.snapshot, turn: 's1' });
    expect(screen.getByRole('status', { name: 'Turn' }).textContent).toBe('Your turn');
    expect(screen.getByRole('button', { name: 'End turn' }).closest('.thumb')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(send).toHaveBeenCalledWith({ type: 'endTurn' });
  });
});

describe('Bluff (rules game)', () => {
  const pile = () => screen.getByRole('region', { name: 'Centre pile' });
  /** Drag from a hand card to the pile with pointer events; jsdom has no layout, so the pile is "under the finger". */
  function dragToPile(card: string, under: () => Element | null = pile) {
    document.elementFromPoint = () => under();
    const el = within(screen.getByRole('region', { name: 'your hand' })).getByRole('img', { name: card }).closest('button')!;
    fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 100, clientY: 300 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 120, clientY: 200 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 200, clientY: 120 });
  }
  const release = () => fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 120 });

  it('shows only the centre pile on the table: the cleared cards are hidden', () => {
    setup(bluff);
    expect(pile()).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Cleared cards' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Deck' })).toBeNull();
    expect(screen.getByRole('region', { name: 'your hand' })).toBeTruthy();
    expect(screen.getAllByText(/\d+ cards/).length).toBeGreaterThanOrEqual(4); // opponents: name + count
  });

  it('select two cards, drag one onto the pile: both are played with the round’s fixed rank, no prompt', () => {
    const { sendRules, tapCard } = setup(bluff);
    expect(within(pile()).getByText('Kings')).toBeTruthy();
    tapCard('your hand', '2♠');
    tapCard('your hand', '6♣');
    expect(screen.queryByRole('toolbar')).toBeNull(); // no button bar in Bluff
    dragToPile('6♣');
    expect(pile().classList).toContain('over');
    expect(document.querySelector('.drag-ghost')!.querySelectorAll('.card')).toHaveLength(2);
    release();
    expect(sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['2S#0', '6C#0'], rank: 'K' });
    expect(screen.queryByRole('dialog', { name: 'Claim a rank' })).toBeNull();
  });

  it('dragging an unselected card adds it to the selection; dropping elsewhere cancels', () => {
    const { sendRules, tapCard } = setup(bluff);
    tapCard('your hand', '2♠');
    dragToPile('Q♠', () => document.querySelector('.guide'));
    expect(document.querySelector('.drag-ghost')!.querySelectorAll('.card')).toHaveLength(2);
    release();
    expect(sendRules).not.toHaveBeenCalled();
    expect(document.querySelector('.drag-ghost')).toBeNull();
  });

  it('leading a new round: a drop waits for the number; the row above the hand asks, then Play sends it', () => {
    const { sendRules } = setup(bluff, 's1', { ...bluff.snapshot, rules: { ...bluff.snapshot.rules!, claim: null } });
    dragToPile('Q♠');
    release();
    expect(sendRules).not.toHaveBeenCalled();
    expect(screen.getByText('What do you say they are?')).toBeTruthy();
    const picker = screen.getByRole('group', { name: 'Claim a rank' });
    expect(within(picker).getByRole('button', { name: 'Claim 1 Queen' }).getAttribute('aria-pressed')).toBe('true'); // what the card really is
    expect(within(picker).getAllByRole('button', { name: /^Claim / })).toHaveLength(13);
    fireEvent.click(within(picker).getByRole('button', { name: 'Claim 1 seven' }));
    expect(screen.getByText('This is a bluff · only you see this')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play 1 as seven' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['QS#0'], rank: '7' });
  });

  it('no drag needed: with cards selected, tapping the pile or the Play button plays them', () => {
    const { sendRules, tapCard } = setup(bluff);
    tapCard('your hand', 'K♦');
    fireEvent.click(screen.getByRole('button', { name: 'Play 1 as King' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['KD#0'], rank: 'K' });
    cleanup();
    const again = setup(bluff);
    again.tapCard('your hand', 'K♦');
    fireEvent.click(pile());
    expect(again.sendRules).toHaveBeenCalledWith({ type: 'claim', cards: ['KD#0'], rank: 'K' });
  });

  it('not your turn: dropping on the pile explains why and sends nothing', () => {
    const { sendRules } = setup(bluff, 's1', { ...bluff.snapshot, turn: 's3' });
    dragToPile('2♠');
    expect(pile().classList).not.toContain('over');
    release();
    expect(sendRules).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Not your turn');
  });

  it('a claim: every other player gets Call bluff! / Let it go above their hand, with a 20s countdown', () => {
    const now = Date.now();
    const log = bluffClaim.log.map((e) => ({ ...e, at: now - 5_000 }));
    const sendRules = vi.fn();
    render(<Table def={bluffClaim.def} snapshot={bluffClaim.snapshot} viewer="s1" send={() => {}} sendRules={sendRules} log={log} coach={false} />);
    const pop = screen.getByRole('group', { name: 'Call bluff?' });
    expect(pop.textContent).toMatch(/^Kabir: 2 Kings/);
    expect(within(pop).getByLabelText(`${CHALLENGE_SECONDS - 5} seconds left`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Call bluff!' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'challenge' });
    fireEvent.click(screen.getByRole('button', { name: 'Let it go' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'pass' });
  });

  it('the claimer (and anyone who already passed) sees only a small waiting pill', () => {
    for (const viewer of ['s5', 's2']) {
      setup(bluffClaim, viewer);
      expect(screen.queryByRole('group', { name: 'Call bluff?' })).toBeNull();
      expect(screen.getByRole('status', { name: 'Bluff call' }).textContent).toMatch(/: 2 Kings.*\d+s/);
      cleanup();
    }
  });

  it('after a bluff call the played cards are revealed to everyone with who takes the pile, then it fades', () => {
    vi.useFakeTimers();
    try {
      const called = fixtures.find((f) => f.name === 'Bluff: bluff called')!;
      setup(called, 's3');
      const r = screen.getByRole('alertdialog', { name: 'Bluff call result' });
      expect(r.textContent).toMatch(/Kabir: “2 Kings” · Asha called.*Bluff!Kabir picks up \d+ cards?Asha starts the next round/);
      expect(within(r).getAllByRole('img').map((i) => i.getAttribute('aria-label'))).toEqual(['K♠', '4♦']);
      act(() => void vi.advanceTimersByTime(5300));
      expect(screen.queryByRole('alertdialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('play to the last player: finished players get a place badge, you watch once you finish, no bluff popup', () => {
    const fin = fixtures.find((f) => f.name === 'Bluff: you finished')!;
    setup(fin);
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toBe('You finished 2nd!');
    const meera = [...document.querySelectorAll('.opponent')].find((o) => o.textContent?.includes('Meera'))!;
    expect(meera.className).toMatch(/finished/);
    expect(within(meera as HTMLElement).getByText('Finished 1st')).toBeTruthy();
    expect(screen.queryByText('Last')).toBeNull();
    cleanup();
    // A claim while you are out: no Call bluff popup for you.
    const snap = { ...fin.snapshot, rules: { ...fin.snapshot.rules!, phase: 'window' as const, claim: { seat: 's5', rank: '7' as const, count: 1 } } };
    setup(fin, 's1', snap);
    expect(screen.queryByRole('group', { name: 'Call bluff?' })).toBeNull();
    expect(screen.getByRole('status', { name: 'Bluff call' }).textContent).toMatch(/Kabir: 1 seven/);
  });

  it('at the end: standings 1st…last with the loser marked; the line says where you came', () => {
    const end = fixtures.find((f) => f.name === 'Bluff: game over')!;
    setup(end);
    const s = screen.getByRole('region', { name: 'Standings' });
    // The chart: 2nd, 1st, 3rd as drawn; read out best first.
    expect(within(within(s).getByRole('list', { name: 'Podium' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Meera1', 'You2', 'Kabir3']);
    expect([...s.querySelectorAll('.standings-list li')].map((li) => li.textContent)).toEqual([
      '1stMeeraWinner',
      '2ndYou',
      '3rdKabir',
      '4thAsha',
      '5thDevLoser: still had cards',
    ]);
    expect(s.querySelector('li.loser')?.textContent).toMatch(/Dev/);
    fireEvent.click(within(s).getByRole('button', { name: 'See the table' }));
    const dev = [...document.querySelectorAll('.opponent')].find((o) => o.textContent?.includes('Dev'))!;
    expect(within(dev as HTMLElement).getByText('Last')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toBe('Game over · You: 2nd');
    expect(screen.queryByRole('region', { name: 'Standings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See results' }));
    expect(screen.getByRole('region', { name: 'Standings' })).toBeTruthy();
  });

  it('you may pass instead of playing; End turn is not shown (turns move by themselves)', () => {
    const { sendRules } = setup(bluff);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(sendRules).toHaveBeenCalledWith({ type: 'pass' });
  });
});

describe('no move log', () => {
  it('the table shows no moves list or history tab', () => {
    setup(rummy);
    expect(document.querySelector('.log')).toBeNull();
    expect(screen.queryByLabelText('Moves')).toBeNull();
    expect(screen.queryByText('Meera drew 1 card from Draw pile')).toBeNull();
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
