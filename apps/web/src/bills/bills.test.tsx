import type { CafePublic, GuestMsg, StaffTable } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CafeShell } from '../cafe/CafeShell';
import { TableBar } from '../cafe/TableBar';
import { writeSeat } from '../cafe/seat';
import { BillBox, RecentBills } from './StaffBill';

vi.mock('../theme/theme', async (real) => ({ ...(await real<object>()), setTheme() {} }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

type Call = { method: string; url: string; body: unknown };
let calls: Call[];
let answer: (c: Call) => unknown;
class Socket {
  static last: Socket;
  readyState = 1;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor() {
    Socket.last = this;
  }
  send() {}
  close() {}
}
beforeEach(() => {
  calls = [];
  answer = () => ({ ok: true });
  sessionStorage.clear();
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', url: new URL(url).pathname, body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(c);
    const a = answer(c);
    return a instanceof Response ? a : Response.json(a);
  });
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear()));
const posted = () => calls.filter((c) => c.method !== 'GET').map((c) => [c.url.replace(/.*\/(tables|bills)\//, ''), c.body]);
const tap = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('at the table', () => {
  const cafe = { id: 'c1', slug: 'hop', name: 'Hop House', logo: null, theme: null, welcome: '', games: { hidden: [], featured: [] } } as CafePublic;
  type Bill = Extract<GuestMsg, { type: 'table' }>['bill'];
  const say = (bill: Bill) => act(async () => Socket.last.onmessage!({ data: JSON.stringify({ type: 'table', label: 'Table 7', since: '2026-03-02T10:00:00.000Z', code: '4821', phones: 2, roomCode: 'XYZ234', rooms: [{ code: 'XYZ234', host: 'Asha', people: ['Asha'], game: null }], night: { games: [], scores: [], ended: false }, me: 'p1', wifi: null, bill, offers: [], loyalty: null } satisfies GuestMsg) }));
  const sit = async () => {
    answer = () => cafe;
    writeSeat({ cafeId: 'c1', tableId: 't7', label: 'Table 7', phone: 'p'.repeat(22), code: '4821', room: 'XYZ234', host: true, cafe, at: Date.now() });
    render(<CafeShell><TableBar /></CafeShell>);
    await say(null);
  };

  it('asks for the bill, and can take that back until it is ready', async () => {
    await sit();
    await tap(/Table 7/);
    await tap('Ask for the bill');
    expect(posted()).toEqual([['api/bill', { cafeId: 'c1', phone: 'p'.repeat(22) }]]);
    await say({ status: 'requested', amount: null, currency: 'INR' });
    expect(screen.queryByRole('button', { name: 'Ask for the bill' })).toBeNull();
    await tap(/Not yet/);
    expect(posted()[1]![0]).toBe('api/bill/cancel');
    await say({ status: 'ready', amount: 124050, currency: 'INR' });
    expect(screen.queryByRole('button', { name: /Not yet/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Your bill' }).textContent).toContain('₹1,240.50');
  });

  it('ready: every page says so, once for each amount, never recorded; without an amount when the cafe keeps it', async () => {
    await sit();
    await say({ status: 'ready', amount: 124050, currency: 'INR' });
    expect(screen.getByRole('status').textContent).toContain('Your bill is ready: ₹1,240.50');
    expect(screen.getByRole('status').classList).toContain('ph-no-capture');
    await tap('OK');
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    await sit(); // another page
    await say({ status: 'ready', amount: 124050, currency: 'INR' });
    expect(screen.queryByRole('status')).toBeNull();
    await say({ status: 'ready', amount: 99900, currency: 'INR' });
    expect(screen.getByRole('status').textContent).toContain('₹999.00');
    await say({ status: 'ready', amount: null, currency: 'INR' });
    expect(screen.getByRole('status').textContent).toMatch(/^Your bill is ready\. Table 7/);
  });
});

describe('on the staff page', () => {
  const session = (bill: NonNullable<StaffTable['session']>['bill'] = null): NonNullable<StaffTable['session']> => ({ id: 's1', since: '2026-03-02T10:00:00.000Z', openedBy: 'staff', code: '4821', phones: [], remote: 0, game: null, playSeconds: 0, partySize: null, loyalty: null, bill });
  const box = (bill?: NonNullable<StaffTable['session']>['bill'], off = false) => <BillBox cafeId="c1" tableId="t7" session={session(bill)} off={off} />;
  beforeEach(() => void (answer = (c) => (c.method === 'GET' ? { currency: 'INR', showBillAmount: true } : {})));

  it('reads the amount back, asks once, then sends whole minor units', async () => {
    const { rerender } = render(box());
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: '1,240.5' } });
    expect(screen.getByText('Read as ₹1,240.50')).toBeTruthy();
    await tap('Bill is ready');
    expect(posted()).toEqual([]);
    expect(screen.getByRole('group', { name: 'Is this right?' }).textContent).toContain('₹1,240.50');
    await tap('Go back');
    expect((screen.getByLabelText(/Amount/) as HTMLInputElement).value).toBe('1,240.5');
    await tap('Bill is ready');
    await tap('Yes, tell the table');
    expect(posted()).toEqual([['t7/bill', { status: 'ready', amount: 124050 }]]);
    rerender(box({ status: 'ready', amount: 124050, currency: 'INR' }));
    await tap('Paid');
    expect(screen.getByRole('group', { name: 'Paid?' }).textContent).toContain('₹1,240.50');
    await tap('Yes, it’s paid');
    expect(posted()[1]).toEqual(['t7/bill', { status: 'paid', amount: 124050 }]);
  });

  it('what can’t be read can’t be sent; without an amount it says what that means', async () => {
    render(box({ status: 'requested', amount: null, currency: 'INR' }));
    expect(screen.getByText('They asked for the bill.')).toBeTruthy();
    type(/Amount/, '12.345.6');
    expect((screen.getByRole('button', { name: 'Paid' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Bill is ready' }) as HTMLButtonElement).disabled).toBe(true);
    type(/Amount/, '');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Paid' }) as HTMLButtonElement).disabled).toBe(false));
    await tap('Paid');
    expect(screen.getByRole('group').textContent).toMatch(/No amount.*missing from your average bill/);
    answer = () => Response.json({ error: 'This table isn’t open any more.' }, { status: 409 });
    await tap('Yes, it’s paid');
    expect(screen.getByRole('alert').textContent).toBe('This table isn’t open any more.');
  });

  it('nothing can be sent while the list is out of date', async () => {
    render(box({ status: 'ready', amount: 100, currency: 'INR' }, true));
    await act(async () => {});
    expect((screen.getByRole('button', { name: 'Paid' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('corrects a paid bill, showing the old and the new amount first', async () => {
    const bill = { sessionId: 's9', table: 'Table 3', paidAt: '2026-03-02T10:00:00.000Z', amount: 5000, currency: 'INR' };
    answer = (c) => (c.method === 'GET' ? { bills: [bill] } : { ...bill, amount: 55000 });
    const { container } = render(<RecentBills cafeId="c1" />);
    expect(calls).toEqual([]); // asked for when opened
    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Correct the bill of Table 3/ }));
    type(/really paid/, '550');
    await tap('Check');
    expect(screen.getByRole('group', { name: 'Table 3 paid' }).textContent).toMatch(/₹550\.00.*Instead of ₹50\.00/);
    await tap('Yes, correct it');
    expect(posted()).toEqual([['s9', { amount: 55000 }]]);
    expect(await screen.findByText('₹550.00')).toBeTruthy();
    expect(container.querySelector('.ph-no-capture')).toBe(details);
  });
});
