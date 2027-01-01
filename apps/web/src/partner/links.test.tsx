import { type CafeLink, type CafeSettings, LINKS_MAX } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Links } from './Links';

const cafe = { id: 'c1', slug: 'hop-house', name: 'Hop House', logoId: null, qrStyle: null } as CafeSettings;
const link = (label: string, n = 1): CafeLink => ({ id: `l${n}`, label, code: `abcd${String(n).padStart(4, '0')}`, createdAt: '2027-01-01T00:00:00Z' });
let links: CafeLink[];
let calls: string[];
let failWith: string | null;
const confirm = vi.fn(() => true);
beforeEach(() => {
  links = [];
  calls = [];
  failWith = null;
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  vi.stubGlobal('confirm', confirm);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace('/partner/api/c1', '');
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path} ${(init?.body as string) ?? ''}`.trim());
    if (failWith) return Response.json({ error: failWith }, { status: 409 });
    const label = init?.body ? (JSON.parse(init.body as string) as { label: string }).label : '';
    return Response.json(method === 'GET' ? { links } : method === 'POST' ? link(label, 9) : method === 'PATCH' ? { ...links[0]!, label } : { ok: true });
  });
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), confirm.mockReset().mockReturnValue(true)));

const onNumbers = vi.fn();
const show = async () => act(async () => void render(<Links cafe={cafe} onNumbers={onNumbers} />));
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const address = (label: string) => (screen.getByLabelText(`Address of ${label}`) as HTMLInputElement).value;

it('says what links are for, and a suggestion goes once it is used', async () => {
  await show();
  expect(document.body.textContent).toContain('They don’t open a table');
  await tap('Add Window');
  expect(calls.at(-1)).toBe('POST /links {"label":"Window"}');
  expect(address('Window')).toBe(`${location.origin}/q/abcd0009`);
  expect(await screen.findByAltText('QR code for Window')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add Window' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Add Menu' })).toBeTruthy();
  await tap('Open Numbers');
  expect(onNumbers).toHaveBeenCalled();
});

it('a name of their own; the server’s no is shown and the name stays', async () => {
  await show();
  const name = screen.getByLabelText('Or name it yourself') as HTMLInputElement;
  fireEvent.change(name, { target: { value: ' Flyer ' } });
  failWith = 'There is already a link with that name.';
  await tap('Add this link');
  expect(calls.at(-1)).toBe('POST /links {"label":"Flyer"}');
  expect(screen.getByRole('alert').textContent).toBe(failWith);
  expect(name.value).toBe(' Flyer ');
});

it('renames, and removes after saying that the link keeps working', async () => {
  links = [link('Menu')];
  await show();
  await tap('Rename Menu');
  fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Drinks menu' } });
  await tap('Save');
  expect(calls.at(-1)).toBe('PATCH /links/l1 {"label":"Drinks menu"}');
  confirm.mockReturnValueOnce(false);
  await tap('Remove Drinks menu');
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/still open your cafe’s page, but they are no longer counted/));
  expect(calls.at(-1)).toMatch(/^PATCH/);
  await tap('Remove Drinks menu');
  expect(calls.at(-1)).toBe('DELETE /links/l1');
  expect(screen.queryByText('Drinks menu')).toBeNull();
});

it('copies the address; with the clipboard blocked it is selected instead', async () => {
  links = [link('Menu')];
  const writeText = vi.fn(async (_: string) => {});
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  await show();
  await tap('Copy the address of Menu');
  expect(writeText).toHaveBeenCalledWith(address('Menu'));
  const button = screen.getByText('Copied ✓');
  writeText.mockRejectedValue(new Error('blocked'));
  await act(async () => void fireEvent.click(button));
  expect(screen.getByText(/Press and hold the address/)).toBeTruthy();
  const field = screen.getByLabelText('Address of Menu') as HTMLInputElement;
  expect(field.selectionEnd! - field.selectionStart!).toBe(field.value.length);
});

it('at the most there can be: no form, but why', async () => {
  links = Array.from({ length: LINKS_MAX }, (_, i) => link(`Place ${i}`, i));
  await show();
  expect(screen.getByText(/Remove one to add another/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add this link' })).toBeNull();
});
