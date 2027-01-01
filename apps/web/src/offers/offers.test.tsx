import type { CafePublic, CafeSettings, GuestMsg, Offer, OfferEdit, OfferView } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeSeat } from '../cafe/seat';
import { TableBar } from '../cafe/TableBar';
import { Offers } from './Offers';
import { OfferSpot } from './OfferSpot';
import { Redeem } from './Redeem';
import { fromTime, offerText, toTime } from './words';

const cafe: CafePublic = { id: 'c1', slug: 'hop-house', name: 'Hop House', logo: null, theme: null, welcome: '', games: { hidden: [], featured: [] } };
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const view = (o: Partial<OfferView> = {}): OfferView => ({ id: 'o1', headline: 'Free fries', text: 'With any pitcher', terms: 'One a table', image: null, since: ago(1), closed: false, claim: null, redeemed: false, ...o });

let sockets: Socket[] = [];
class Socket {
  readyState = 1;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  constructor() {
    sockets.push(this);
  }
  send() {}
  close() {}
}
const tell = (offers: OfferView[]) =>
  act(async () => sockets.at(-1)!.onmessage!({ data: JSON.stringify({ type: 'table', label: 'Table 7', since: ago(60), code: '4821', phones: 3, roomCode: 'XYZ234', rooms: [{ code: 'XYZ234', host: 'Asha', people: ['Asha'], game: null }], night: { games: [], scores: [], ended: false }, me: 'p1', wifi: null, bill: null, offers, loyalty: null } satisfies GuestMsg) }));

type Call = { method: string; path: string; body: any };
let calls: Call[];
let answer: (c: Call) => Response | object | undefined;
const no = (status: number, error: string) => Response.json({ error }, { status });
const sent = (path: string) => calls.filter((c) => c.path.endsWith(path));
beforeEach(() => {
  sockets = [];
  calls = [];
  answer = () => ({ ok: true });
  localStorage.clear();
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('confirm', () => true);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', path: new URL(url).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const r = answer(c) ?? no(404, 'not found');
    return r instanceof Response ? r : Response.json(r);
  });
  writeSeat({ cafeId: 'c1', tableId: 't7', label: 'Table 7', phone: 'phonephonephonephone12', code: '4821', room: 'XYZ234', host: false, cafe, at: Date.now() });
});
afterEach(() => (cleanup(), vi.useRealTimers(), vi.unstubAllGlobals()));
const click = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const dialog = () => screen.queryByRole('dialog', { name: 'Free fries' });

describe('on a guest’s phone', () => {
  it('fills the screen at a break; its cross works at once and it never comes back', async () => {
    const { unmount } = render(<OfferSpot />);
    const since = ago(1);
    await tell([view({ since })]);
    expect(dialog()!.textContent).toMatch(/With any pitcher.*One a table/);
    expect(document.activeElement).toBe(dialog());
    expect(sent('/offers/o1/shown')).toHaveLength(1);
    await click('Close this offer');
    expect(dialog()).toBeNull();
    expect(sent('/offers/o1/closed')[0]!.body).toMatchObject({ cafeId: 'c1', phone: 'phonephonephonephone12' });
    await tell([view({ since })]); // the server never heard of it
    expect(dialog()).toBeNull();
    unmount();
    render(<OfferSpot />);
    await tell([view({ since })]);
    expect(dialog()).toBeNull();
  });

  it('Escape closes it, and Tab stays inside', async () => {
    render(<OfferSpot />);
    await tell([view()]);
    const claim = screen.getByRole('button', { name: 'Claim' });
    claim.focus();
    fireEvent.keyDown(claim, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close this offer' }));
    act(() => void window.dispatchEvent(new PopStateEvent('popstate'))); // left over from a pop-up before this one
    fireEvent.popState(window, { state: null });
    expect(dialog()).toBeTruthy();
    await new Promise((r) => setTimeout(r, 550));
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape' }));
    expect(dialog()).toBeNull();
  });

  it('never covers a turn: it waits, steps aside when play goes on, and after 5 minutes only a banner asks', async () => {
    const { rerender } = render(<OfferSpot rest={false} />);
    await tell([view()]);
    expect(dialog()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<OfferSpot rest />);
    expect(dialog()).toBeTruthy();
    rerender(<OfferSpot rest={false} />);
    expect(dialog()).toBeNull();
    expect(sent('/offers/o1/closed')).toHaveLength(0);
    cleanup();
    render(<OfferSpot rest={false} />);
    await tell([view({ since: ago(5) })]);
    expect(dialog()).toBeNull();
    await click(/Free fries.*See offer/);
    expect(dialog()).toBeTruthy();
  });

  it('claims: the code shows, unrecorded, with its time; then used', async () => {
    const since = ago(1);
    const { rerender } = render(<OfferSpot />);
    await tell([view({ since })]);
    await click('Claim');
    expect(sent('/offers/o1/claim')).toHaveLength(1);
    await tell([view({ since, claim: { code: 'K7M2PX', until: new Date(Date.now() + 15 * 60_000).toISOString() } })]);
    const code = within(dialog()!).getByText(/K7M 2PX/);
    expect(code.closest('.ph-no-capture')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toMatch(/^1[45]:\d\d$/);
    // The game goes on: the phone that claimed keeps a way back to the code.
    rerender(<OfferSpot rest={false} />);
    await click(/Your offer code/);
    expect(within(dialog()!).getByText(/K7M 2PX/)).toBeTruthy();
    await tell([view({ since, redeemed: true })]);
    expect(dialog()!.textContent).toContain('Used ✓');
  });

  it('says why a claim failed, and offers a new code when one ran out', async () => {
    const since = ago(1);
    answer = (c) => (c.path.endsWith('/claim') ? no(409, 'This offer is over.') : { ok: true });
    render(<OfferSpot />);
    await tell([view({ since })]);
    await click('Claim');
    expect(screen.getByRole('alert').textContent).toBe('This offer is over.');
    await tell([view({ since, claim: { code: 'K7M2PX', until: ago(1) } })]);
    expect(screen.queryByText(/K7M/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Get a new code' })).toBeTruthy();
  });

  it('a photo that fails leaves its place, and the table sheet keeps a closed offer', async () => {
    render(<TableBar />);
    await tell([view({ image: 'img1' })]);
    const photo = document.querySelector('.offer-photo')!;
    fireEvent.error(photo.querySelector('img')!);
    expect(document.querySelector('.offer-photo')!.children).toHaveLength(0);
    await click('Close this offer');
    await click(/Table 7 · code/);
    await click(/Free fries.*See offer/);
    expect(dialog()).toBeTruthy();
  });
});

const edit: OfferEdit = { headline: 'Free fries', text: '', terms: '', imageId: null, trigger: { on: 'minutes', minutes: 30 }, minGroup: 4, maxGroup: null, from: null, until: null, days: [1, 2, 3, 4], hours: { start: 1020, end: 1200 }, perSession: 1, totalCap: null };

it('says an offer in one line', () => {
  expect(offerText(edit)).toBe('Tables of 4 or more, after 30 minutes of play, Monday to Thursday, 5–8 pm');
  expect(offerText({ ...edit, minGroup: null, trigger: { on: 'games', games: 1 }, days: [5, 7], hours: { start: 1350, end: 60 }, from: '2027-01-02', totalCap: 50, perSession: 2 })).toBe(
    'Every table, after 1 finished game, Friday and Sunday, 10:30 pm–1 am, from 2 January 2027, up to 2 times a table, until it has been used 50 times',
  );
  expect(offerText({ ...edit, minGroup: 2, maxGroup: 4, trigger: { on: 'open' }, days: [1, 2, 3, 4, 5, 6, 7], hours: null })).toBe('Tables of 2 to 4, as soon as the table opens, every day, all day');
  expect([toTime(65), fromTime('17:30')]).toEqual(['01:05', 1050]);
});

describe('in the cafe’s settings', () => {
  const settings = { id: 'c1', timezone: 'Asia/Kolkata', theme: null } as CafeSettings;
  const offer = (o: Partial<Offer> = {}): Offer => ({ ...edit, id: 'o1', state: 'draft', results: { shown: 0, closed: 0, claimed: 0, redeemed: 0 }, ...o });
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('a first offer: typed, previewed, summed up, allowed, on', async () => {
    let made: Offer;
    answer = (c) => (c.method === 'GET' ? { offers: [] } : c.path.endsWith('/state') ? { ...made, state: 'on' } : (made = offer(c.body)));
    render(<Offers cafe={settings} />);
    await screen.findByText(/no offers yet/);
    await click('New offer');
    type(/^Headline/, 'Free nachos');
    expect(within(screen.getByRole('region', { name: 'Preview' })).getByText('Free nachos')).toBeTruthy();
    type('It shows', 'games');
    expect(screen.getByText(/we can’t see how the game ends/)).toBeTruthy();
    await click('Sunday');
    expect(screen.getByText(/In short:/).parentElement!.textContent).toBe('In short: Every table, after 2 finished games, Monday to Saturday, all day.');
    const on = screen.getByRole('button', { name: 'Switch on' }) as HTMLButtonElement;
    expect(on.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/allowed where we are, including any rules on alcohol/));
    await act(async () => on.click());
    expect(calls.map((c) => [c.method, c.path])).toEqual([['GET', '/partner/api/c1/offers'], ['POST', '/partner/api/c1/offers'], ['POST', '/partner/api/c1/offers/o1/state']]);
    expect(calls[1]!.body).toMatchObject({ headline: 'Free nachos', trigger: { on: 'games', games: 2 }, days: [1, 2, 3, 4, 5, 6] });
    expect(calls[2]!.body).toEqual({ state: 'on', allowed: true });
    expect(await screen.findByText('“Free nachos” is on.')).toBeTruthy();
  });

  it('half saved: trying again changes that offer, and makes no second one', async () => {
    answer = (c) => (c.method === 'GET' ? { offers: [] } : c.path.endsWith('/state') ? no(500, 'broken') : offer(c.body));
    render(<Offers cafe={settings} />);
    await screen.findByText(/no offers yet/);
    await click('New offer');
    type(/^Headline/, 'Free nachos');
    fireEvent.click(screen.getByLabelText(/allowed where we are/));
    await act(async () => screen.getByRole('button', { name: 'Switch on' }).click());
    expect((await screen.findByRole('alert')).textContent).toContain('broken');
    await act(async () => screen.getByRole('button', { name: 'Switch on' }).click());
    expect(calls.map((c) => c.method)).toEqual(['GET', 'POST', 'POST', 'PATCH', 'POST']);
  });

  it('lists what came of each, orders and pauses', async () => {
    const a = offer({ state: 'on', totalCap: 50, results: { shown: 12, closed: 5, claimed: 6, redeemed: 4 } });
    const b = offer({ id: 'o2', headline: 'Two for one' });
    answer = (c) => (c.method === 'GET' ? { offers: [a, b] } : c.method === 'PUT' ? { offers: [b, a] } : { ...a, state: 'paused' });
    render(<Offers cafe={settings} />);
    expect((await screen.findByRole('list', { name: 'Your offers' })).textContent).toContain('Seen by 12 tables · closed 5 · claimed 6 · used 4 of 50');
    await click('Move Two for one up');
    expect(sent('/offers/order')[0]!.body).toEqual({ ids: ['o2', 'o1'] });
    await click('Pause Free fries');
    expect(screen.getByRole('list', { name: 'Your offers' }).textContent).toContain('Paused');
  });
});

it('staff see what a code is for before they use it', async () => {
  const found = { headline: 'Free fries', text: '', terms: 'One a table', table: 'Table 7', phones: 3, partySize: 5, until: ago(-10), redeemed: false };
  answer = (c) => (c.body.code === 'AAAAAA' ? no(404, 'That code isn’t right') : { ...found, redeemed: c.path.endsWith('/redeem') });
  render(<Redeem cafeId="c1" />);
  const input = screen.getByLabelText('The guest’s offer code') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'aaa aaa' } });
  await click('Check');
  expect(screen.getByRole('alert').textContent).toContain('isn’t right');
  fireEvent.change(input, { target: { value: 'k7m2px' } });
  expect(input.value).toBe('K7M 2PX');
  await click('Check');
  expect(screen.getByRole('dialog').textContent).toMatch(/Table 7: 3 phones, 5 people.*Free fries.*One a table/);
  expect(sent('/redeem')).toHaveLength(0);
  await click('Yes, use this offer');
  expect(sent('/redeem')[0]!.body).toEqual({ code: 'K7M2PX' });
  expect(screen.getByRole('status').textContent).toContain('Give this to Table 7');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Yes, use this offer' })).toBeNull());
});
