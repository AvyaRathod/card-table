import type { Numbers as Figures, ScanNumbers } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AllNumbers } from './AllNumbers';
import { Numbers } from './Numbers';
import { todayIn } from './range';
import { busyHours } from './words';

const day = (hours: Record<number, number>) => Array.from({ length: 24 }, (_, h) => hours[h] ?? 0);
const scans = (more: Partial<ScanNumbers> = {}): ScanNumbers => ({ tables: { scans: 0, joined: 0 }, links: 0, byTable: [], byLink: [], byHour: day({}), byDay: [], ...more });
const figures = (more: Partial<Figures> = {}): Figures => ({
  currency: 'INR', timezone: 'Asia/Kolkata', sessions: 17, leftOut: { restarted: 1, short: 2 }, estimated: 1, averageStaySeconds: 4163, averagePhones: 2.64, averageParty: { people: 3.63, sessions: 8 }, playedShare: 0.5,
  byHour: day({ 20: 1.5, 23: 0.76, 0: 0.05 }), games: [{ gameId: 'bluff', plays: 3, minutes: 65 }], bills: { paid: 7, average: 208571, perPerson: 54800, perTableHour: 139048 }, offers: [], compare: null, scans: scans(), ...more,
});
let urls: string[];
let answer: () => Response | Promise<Response>;
beforeEach(() => {
  urls = [];
  answer = () => Response.json(figures());
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-02T20:00:00Z') }); // 3 March, 1:30 am in India
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  vi.stubGlobal('fetch', async (url: string) => (urls.push(url.replace(/^https?:\/\/[^/]+/, '')), answer()));
});
afterEach(() => (cleanup(), vi.useRealTimers(), vi.unstubAllGlobals(), localStorage.clear()));
const show = async () => act(async () => void render(<Numbers cafeId="c1" slug="hop-house" timezone="Asia/Kolkata" />));
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const page = () => document.body.textContent;

it('the days are the cafe’s own', async () => {
  expect([todayIn('Asia/Kolkata'), todayIn('America/New_York')]).toEqual(['2026-03-03', '2026-03-02']);
  await show();
  await tap('Today');
  await tap('30 days');
  await tap('Other days');
  await act(async () => void fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2025-12-24' } }));
  expect(urls).toEqual(['2026-02-25&to=2026-03-03', '2026-03-03&to=2026-03-03', '2026-02-02&to=2026-03-03', '2025-12-24&to=2026-03-03'].map((q) => `/partner/api/c1/numbers?from=${q}`));
  await act(async () => void fireEvent.change(screen.getByLabelText('First day'), { target: { value: '' } }));
  expect(page()).toContain('Pick a first and a last day.');
  expect(urls).toHaveLength(4);
});

it('says what was left out, what is an estimate, and what the numbers can’t tell', async () => {
  await show();
  expect(page()).toContain('₹2,085.71');
  expect(page()).toContain('1 h 9 min');
  expect(page()).toContain('Left out of all averages: 2 shorter than 2 minutes and 1 restarted by staff.');
  expect(page()).toMatch(/1 stay ended without staff closing the table.*an estimate/);
  expect(page()).toContain('People per stay: 3.6, from the 8 stays where staff entered it.');
  expect(page()).toContain('at least 30 paid bills on both sides');
  expect(page()).not.toContain('Offers');
  expect(screen.getByRole('list', { name: 'Tables in use, by hour' }).textContent).toMatch(/^8:00.PM1\.5.*11:00.PM0\.8.*12:00.AMunder 0\.1$/);
  expect(document.querySelector('.numbers')!.classList).toContain('ph-no-capture');
});

it('played against not played always comes with its warning', async () => {
  const side = { sessions: 30, averageStaySeconds: 3600, averageBill: 60000, perTableHour: 60000 };
  answer = () => Response.json(figures({ compare: { played: side, didNot: side }, offers: [{ id: 'o', headline: 'Free fries', shown: 9, closed: 4, claimed: 3, redeemed: 2 }] }));
  await show();
  expect(page()).toContain('Groups that play may differ in other ways, so this is not proof that games raise spending.');
  expect(screen.getByRole('row', { name: 'Free fries 9 4 3 2' })).toBeTruthy();
});

it('nothing yet, and a server that can’t be reached', async () => {
  answer = () => Response.json(figures({ sessions: 0, byHour: day({}), games: [] }));
  await show();
  expect(page()).toContain('No table was opened in these days.');
  answer = () => Promise.reject(new Error('down'));
  await tap('Today');
  expect(screen.getByRole('alert').textContent).toBe('Could not reach the server.');
  answer = () => Response.json(figures());
  await tap('Try again');
  expect(page()).toContain('₹2,085.71');
});

it('scans: who sat down, which tables and links brought nobody, and long lists folded', async () => {
  const table = (n: number, scans: number, joined = 0) => ({ id: `t${n}`, label: `Table ${n}`, scans, joined });
  const busy = scans({
    tables: { scans: 40, joined: 30 },
    links: 5,
    byTable: [table(1, 20, 15), ...Array.from({ length: 10 }, (_, i) => table(i + 2, 2, 1)), table(12, 0), { id: 'b', label: 'Bar 1', scans: 0, joined: 0 }],
    byLink: [{ id: 'w', label: 'Window', scans: 5 }, { id: 'm', label: 'Menu', scans: 0 }],
    byHour: day({ 20: 45 }),
    byDay: Array.from({ length: 8 }, (_, i) => ({ day: `2026-03-0${i + 1}`, scans: i })),
  });
  // No stay at all: the scans still show.
  answer = () => Response.json(figures({ sessions: 0, byHour: day({}), games: [], scans: busy }));
  await show();
  expect(page()).toContain('Went on to sit down30 (75%)');
  expect(screen.getByRole('list', { name: 'Scans by table' }).children).toHaveLength(10);
  expect(screen.getByRole('list', { name: 'Scans by table' }).firstChild!.textContent).toBe('Table 120 · 75%');
  expect(screen.getByText('1 more').closest('details')!.open).toBe(false);
  expect(page()).toContain('Not scanned in these days: Table 12, Bar 1.');
  expect(page()).toContain('Links not opened in these days: Menu.');
  expect(screen.getByText('Day by day').closest('details')!.open).toBe(false);
  expect(page()).toContain('Counting began in January 2027');
});

it('downloads the stays of the days on the screen', async () => {
  await show();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    urls.push(this.download);
  });
  Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL() {} }); // jsdom has neither
  answer = () => new Response('Table');
  await tap('Download the file (CSV)');
  expect(urls.slice(1)).toEqual(['/partner/api/c1/numbers.csv?from=2026-02-25&to=2026-03-03', 'hop-house-2026-02-25-to-2026-03-03.csv']);
  click.mockRestore();
});

it('all cafes: one row each, in its own currency, only when opened', async () => {
  answer = () => Response.json({ cafes: [{ id: 'a', name: 'Hop House', ...figures() }, { id: 'b', name: 'Blue Door', ...figures({ currency: 'EUR', bills: { paid: 0, average: null, perPerson: null, perTableHour: null } }) }, { id: 'c', name: 'Kiosk', ...figures({ currency: 'JPY' }) }] });
  const { container } = render(<AllNumbers />);
  expect(urls).toEqual([]);
  const details = container.querySelector('details')!;
  details.open = true;
  await act(async () => void fireEvent(details, new Event('toggle')));
  expect(urls).toEqual([expect.stringMatching(/^\/admin\/api\/cafes\/numbers\?from=/)]);
  expect(screen.getByRole('row', { name: /Hop House/ }).textContent).toContain('₹2,085.71');
  expect(screen.getByRole('row', { name: /Blue Door/ }).textContent).toMatch(/––$/);
  expect(screen.getByRole('row', { name: /Kiosk/ }).textContent).toContain('¥208,571');
  expect(details.classList).toContain('ph-no-capture');
});

it('an evening over midnight stays in one piece', () => {
  expect(busyHours(day({ 18: 1, 20: 2, 23: 1, 0: 1, 1: 0.5 }))).toEqual([18, 19, 20, 21, 22, 23, 0, 1]);
  expect(busyHours(day({ 0: 1, 23: 1 }))).toEqual([23, 0]);
  expect(busyHours(day({}))).toEqual([]);
  expect(busyHours(Array(24).fill(1))).toHaveLength(24);
});
