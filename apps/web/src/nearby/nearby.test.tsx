import type { NearbyClientMsg, NearbyServerMsg } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getProfile, setName, setPref } from '../profile';
import { NearbyClient } from './client';
import { InviteToast } from './InviteToast';
import { NearbyPlayers } from './NearbyPlayers';

class FakeWS {
  static all: FakeWS[] = [];
  readyState = 0;
  sent: NearbyClientMsg[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(public url: string) {
    FakeWS.all.push(this);
  }
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    act(() => this.onopen?.());
  }
  recv(m: NearbyServerMsg) {
    act(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }
}
const last = () => FakeWS.all.at(-1)!;
const make = () => new NearbyClient({ server: 'http://srv', WebSocket: FakeWS as unknown as typeof WebSocket, random: () => 0 });
let visibility = 'visible';

beforeEach(() => {
  FakeWS.all = [];
  localStorage.clear();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility as DocumentVisibilityState);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('GM list: hello with profile, invite, then "said yes"; toggling visibility re-says hello', () => {
  setPref('nearbyVisible', true);
  setName('Asha');
  const client = make();
  render(<NearbyPlayers code="ABCDEF" gameName="Bluff" client={client} />);
  expect(last().url).toBe('ws://srv/nearby/ws');
  last().open();
  expect(last().sent).toEqual([{ type: 'hello', id: getProfile().id, name: 'Asha', visible: true }]);
  screen.getByText(/can see your name/);
  last().recv({ type: 'presence', people: [{ id: 'r', name: 'Ravi' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
  expect(last().sent.at(-1)).toEqual({ type: 'invite', to: 'r', code: 'ABCDEF', game: 'Bluff', from: 'Asha' });
  screen.getByText('Invited…');
  last().recv({ type: 'inviteReply', fromId: 'r', name: 'Ravi', accepted: true });
  screen.getByText('Ravi said yes · Joining');
  fireEvent.click(screen.getByRole('checkbox'));
  expect(last().sent.at(-1)).toEqual({ type: 'hello', id: getProfile().id, name: 'Asha', visible: false });
});

it('pauses while hidden, reconnects with backoff after a drop', () => {
  vi.useFakeTimers();
  const client = make();
  const release = client.acquire();
  client.setMe({ id: 'me', name: 'Me', visible: true });
  last().open();
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  expect(last().readyState).toBe(3);
  vi.advanceTimersByTime(60_000);
  expect(FakeWS.all).toHaveLength(1); // no reconnect while hidden
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  expect(FakeWS.all).toHaveLength(2);
  last().open();
  expect(last().sent).toEqual([{ type: 'hello', id: 'me', name: 'Me', visible: true }]);
  last().close(); // network drop
  vi.advanceTimersByTime(1);
  expect(FakeWS.all).toHaveLength(3);
  release();
  expect(last().readyState).toBe(3);
});

it('invite toast: shows the invite, Join replies yes and goes to the join flow; No thanks replies no', () => {
  setPref('nearbyVisible', false);
  const client = make();
  const go = vi.fn();
  render(<InviteToast client={client} go={go} />);
  last().open();
  expect(last().sent[0]).toMatchObject({ type: 'hello', name: 'Guest', visible: false });
  last().recv({ type: 'invite', fromId: 'gm', from: 'Asha', code: 'ABCDEF', game: 'Bluff' });
  expect(screen.getByRole('alertdialog').textContent).toBe('Asha invites you to play BluffJoinNo thanks');
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  expect(last().sent.at(-1)).toEqual({ type: 'inviteReply', to: 'gm', accepted: true });
  expect(go).toHaveBeenCalledWith('/join#ABCDEF');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  last().recv({ type: 'invite', fromId: 'gm2', from: 'Meera', code: 'BCDEFG', game: 'Rummy' });
  fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
  expect(last().sent.at(-1)).toEqual({ type: 'inviteReply', to: 'gm2', accepted: false });
});
