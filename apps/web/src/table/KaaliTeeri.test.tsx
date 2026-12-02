import type { GameIntent, RedactedEvent, RulesIntent, Snapshot } from '@cardtable/schema';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Fixture, fixtures } from './fixtures';
import { hint } from './hints';
import { lastHand } from './KaaliTeeri';
import { Table } from './Table';

afterEach(cleanup);
const bidding = fixtures.find((f) => f.name === 'Kaali Teeri: bidding')!;
const play = fixtures.find((f) => f.name === 'Kaali Teeri: play')!;
const withRules = (f: Fixture, rules: Partial<NonNullable<Snapshot['rules']>>, extra: Partial<Snapshot> = {}): Snapshot => ({ ...f.snapshot, ...extra, rules: { ...f.snapshot.rules!, ...rules } });

function setup(f: Fixture, snapshot = f.snapshot, viewer = f.viewer, log: RedactedEvent[] = f.log) {
  const send = vi.fn<(i: GameIntent) => void>();
  const sendRules = vi.fn<(i: RulesIntent) => void>();
  render(<Table def={f.def} snapshot={snapshot} viewer={viewer} send={send} sendRules={sendRules} log={log} coach={false} />);
  return { send, sendRules };
}
const strip = () => screen.getByRole('status', { name: 'Bid' });

describe('Kaali Teeri: bidding panel', () => {
  it('your turn: shows the high bid, offers Bid (high + 5) and Pass; +5 / − change the amount', () => {
    const { sendRules } = setup(bidding);
    expect(strip().textContent).toContain('High bid: Asha 165');
    expect(strip().textContent).toContain('Passed: Dev');
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toMatch(/Bid 170 or more, or Pass/);
    const panel = screen.getByRole('group', { name: 'Your bid' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Bid 170' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'bid', amount: 170 });
    expect(within(panel).getByRole('button', { name: 'Bid less' })).toHaveProperty('disabled', true);
    fireEvent.click(within(panel).getByRole('button', { name: 'Bid 5 more' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Bid 175' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'bid', amount: 175 });
    fireEvent.click(within(panel).getByRole('button', { name: 'Pass' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'pass' });
    // Opponent tiles: who holds the high bid and who passed.
    expect(screen.getByText('High 165')).toBeTruthy();
    expect(screen.getByText('Passed')).toBeTruthy();
  });

  it("not your turn: no panel, the line says who you're waiting for", () => {
    setup(bidding, { ...bidding.snapshot, turn: 's3' });
    expect(screen.queryByRole('group', { name: 'Your bid' })).toBeNull();
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toMatch(/Asha has the high bid, 165\. Waiting for Meera/);
  });

  it('the bid winner picks trump (suits show how many you hold), then partner cards you do not hold', () => {
    const { sendRules } = setup(bidding, withRules(bidding, { phase: 'chooseTrump', prompt: { kind: 'chooseTrump', seat: 's1' }, auction: { ...bidding.snapshot.rules!.auction!, bidder: 's1' } }));
    const pick = screen.getByRole('dialog', { name: 'Pick trump' });
    fireEvent.click(within(pick).getByRole('button', { name: 'Hearts (you hold 3)' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'chooseTrump', suit: 'H' });
    cleanup();

    const s = setup(bidding, withRules(bidding, { phase: 'chooseTrump', trump: 'H', prompt: { kind: 'callPartners', seat: 's1' }, auction: { ...bidding.snapshot.rules!.auction!, bidder: 's1' } }));
    const call = screen.getByRole('dialog', { name: 'Call partner cards' });
    expect(within(call).getByRole('button', { name: 'A♠' })).toHaveProperty('disabled', true); // you hold it
    const confirm = () => within(call).getByRole('button', { name: /^(Pick|Call)/ });
    expect(confirm()).toHaveProperty('disabled', true);
    fireEvent.click(within(call).getByRole('button', { name: 'A♥' }));
    fireEvent.click(within(call).getByRole('button', { name: 'K♠' }));
    expect(confirm().textContent).toBe('Call A♥, K♠ and lead');
    fireEvent.click(confirm());
    expect(s.sendRules).toHaveBeenLastCalledWith({ type: 'callPartners', cards: ['AH', 'KS'] });
  });
});

describe('Kaali Teeri: header strip and play', () => {
  it('shows bid, trump, partner cards with who is revealed, and the running points', () => {
    setup(play);
    const t = strip().textContent!;
    expect(t).toContain('Bid: Asha 165');
    expect(t).toContain('Trump: ♥');
    expect(t).toContain('Partners: A♥, K♠');
    expect(t).toContain('revealed: Meera');
    // Bid team = Asha 40 + Meera 30; needs more than 165; everyone else 25 + 0 + 10.
    expect(screen.getByLabelText('Points').textContent).toBe('Bid team 70 (needs 166) · Others 35');
    expect(screen.getAllByText('Partner').length).toBe(1);
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toMatch(/drag a ♥ card to the Middle/);
  });

  it('you hold a called card: a private note says you are secretly on the bidder’s team', () => {
    setup(play, withRules(play, { auction: { ...play.snapshot.rules!.auction!, partnerCards: ['KH', 'KS'], partners: [] } }));
    expect(screen.getByText(/Secret: you hold K♥, so you are on Asha’s team/)).toBeTruthy();
    expect(strip().textContent).toContain('still secret');
  });

  it('drag (or tap a card, then the Middle) plays one card; no button bar, no manual point buttons', () => {
    const { send } = setup(play);
    const card = (c: string) => within(screen.getByRole('region', { name: 'your hand' })).getByRole('img', { name: c });
    fireEvent.click(card('K♥'));
    fireEvent.click(card('9♥')); // a new tap replaces the selection: one card per hand
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByRole('status', { name: 'What to do now' }).textContent).toBe('1 selected: drag onto the Middle (or tap it) to play.');
    fireEvent.click(screen.getByRole('region', { name: 'Middle' }));
    expect(send).toHaveBeenCalledWith({ type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'trick' }, cards: { ids: ['9H#0'] } });
    expect(screen.queryByRole('button', { name: 'points plus 1' })).toBeNull();
  });

  it('lastHand reads who won the hand, its cards, points and any partner revealed', () => {
    const auction = play.snapshot.rules!.auction!;
    const view = (partners: string[]) => ({ ...play.snapshot.rules!, auction: { ...auction, partners } });
    const mv = (seq: number, seat: string, id: string): RedactedEvent => ({ seq, at: 0, actor: seat, kind: 'moved', from: { zone: 'hand', seat }, to: { zone: 'trick' }, positions: [0], cards: [{ id, faceUp: true }] });
    const log: RedactedEvent[] = [
      { seq: 1, at: 0, actor: null, kind: 'rules', view: view([]) },
      mv(2, 's1', '2H#0'),
      mv(3, 's2', 'KH#0'),
      mv(4, 's3', 'AH#0'),
      { seq: 5, at: 0, actor: null, kind: 'rules', view: view(['s3']) },
      { seq: 6, at: 0, actor: null, kind: 'counter', counter: { counter: 'points', seat: 's3' }, delta: 20, value: 20 },
      { seq: 7, at: 0, actor: null, kind: 'moved', from: { zone: 'trick' }, to: { zone: 'won', seat: 's3' }, positions: [0, 1, 2], cards: [{ hidden: true }, { hidden: true }, { hidden: true }] },
    ];
    expect(lastHand(play.snapshot, log)).toEqual({ seq: 7, winner: 's3', cards: ['2H#0', 'KH#0', 'AH#0'], points: 20, revealed: ['s3'] });
  });

  it('hint: waiting for the bid winner to call partners', () => {
    const snap = withRules(play, { phase: 'chooseTrump', prompt: { kind: 'callPartners', seat: 's2' } });
    expect(hint(snap, 's1').text).toBe('Asha is calling 2 secret partner cards…');
  });
});
