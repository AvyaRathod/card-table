import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminKey } from '../profile';
import { Admin, parseCards } from './Admin';

type Card = { id: string; text: string };
let cards: Card[];
let calls: { method: string; url: string; key: string | null; body: unknown }[];

/** A fake /cards server: dedupes ignoring case like the real one; any key but "good" is refused. */
function fakeServer() {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const key = new Headers(init.headers).get('x-admin-key');
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url, key, body });
    if (method !== 'GET' && key !== 'good') return Response.json({ error: 'wrong admin key' }, { status: 401 });
    const id = url.split('/cards/')[1];
    if (method === 'POST')
      for (const text of body.texts as string[]) if (!cards.some((c) => c.text.toLowerCase() === text.toLowerCase())) cards.push({ id: `id-${text}`, text });
    if (method === 'PATCH') cards = cards.map((c) => (c.id === id ? { id, text: body.text } : c));
    if (method === 'DELETE') cards = cards.filter((c) => c.id !== id);
    return Response.json({ cards });
  });
}

beforeEach(() => {
  localStorage.clear();
  cards = [{ id: 'c0', text: 'A goose' }];
  calls = [];
  vi.stubGlobal('fetch', fakeServer());
});
afterEach(() => (cleanup(), vi.unstubAllGlobals()));

const login = (key: string) => {
  fireEvent.change(screen.getByLabelText('Admin key'), { target: { value: key } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

describe('admin: shared cards', () => {
  it('asks for the key, remembers it on this device, and forgets it', async () => {
    render(<Admin />);
    login('good');
    expect(await screen.findByDisplayValue('A goose')).toBeTruthy();
    expect(getAdminKey()).toBe('good');
    fireEvent.click(screen.getByRole('button', { name: 'Forget key' }));
    expect(getAdminKey()).toBe('');
    expect(screen.getByLabelText('Admin key')).toBeTruthy();
  });

  it('adds, edits, deletes and pastes many, sending the key', async () => {
    localStorage.setItem('cardtable.adminKey', JSON.stringify('good'));
    render(<Admin />);
    await screen.findByDisplayValue('A goose');
    fireEvent.change(screen.getByLabelText('New card'), { target: { value: '  A duck ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByDisplayValue('A duck')).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ method: 'POST', key: 'good', body: { texts: ['A duck'] } });

    const first = screen.getByLabelText('Card 1');
    fireEvent.change(first, { target: { value: 'A swan' } });
    fireEvent.blur(first);
    expect(await screen.findByDisplayValue('A swan')).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { text: 'A swan' } });

    fireEvent.click(screen.getByRole('button', { name: 'Delete card 1' }));
    await waitFor(() => expect(screen.queryByDisplayValue('A swan')).toBeNull());

    fireEvent.change(screen.getByLabelText(/Paste many/), { target: { value: 'One\n\ntwo\nONE\n a duck' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add pasted' }));
    expect(await screen.findByText('Added 2.')).toBeTruthy();
    expect(cards.map((c) => c.text)).toEqual(['A duck', 'One', 'two']);
  });

  it('shows the server refusing a wrong key', async () => {
    render(<Admin />);
    login('bad');
    await screen.findByDisplayValue('A goose');
    fireEvent.click(screen.getByRole('button', { name: /Import from Family/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/wrong admin key/);
  });

  it('import reads an export (JSON) or plain lines', () => {
    expect(parseCards(JSON.stringify(['A', 'b', 'a']))).toEqual(['A', 'b']);
    expect(parseCards(JSON.stringify({ cards: [{ id: 'x', text: ' C ' }] }))).toEqual(['C']);
    expect(parseCards('one\ntwo\n')).toEqual(['one', 'two']);
  });
});
