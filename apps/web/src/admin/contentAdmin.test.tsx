import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentAdmin } from './ContentAdmin';

const pack = (id: string, gameId: string, name: string, more = {}) => ({ id, gameId, name, about: '', builtin: true, enabled: true, items: 2, on: 2, updatedAt: '', updatedBy: 'built-in', ...more });
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => (cleanup(), vi.unstubAllGlobals()));

describe('content admin', () => {
  it('lists a game’s packs, opens one, adds, edits and switches items; trivia adds part by part', async () => {
    let items = [
      { id: 1, packId: 'tod-couples', kind: 'prompt', text: 'Old truth', enabled: true },
      { id: 2, packId: 'tod-couples', kind: 'answer', text: 'A dare', enabled: true },
    ];
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      const m = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (url.endsWith('/packs') && m === 'GET') return reply({ packs: [pack('fill-blank-shared', 'fill-blank', 'Shared answer cards'), pack('tod-couples', 'truth-or-dare', 'Couples'), pack('trivia-general', 'trivia', 'General knowledge')] });
      if (url.endsWith('/items') && m === 'GET') return reply({ items });
      if (url.endsWith('/items') && m === 'POST') {
        items = [...items, ...body.texts.map((text: string, i: number) => ({ id: 10 + i, packId: 'tod-couples', kind: body.kind, text, enabled: true }))];
        return reply({ ok: true, added: body.texts.length, skipped: 0 });
      }
      if (url.includes('/items/') && m === 'PATCH') {
        const id = Number(url.split('/').pop());
        items = items.map((i) => (i.id === id ? { ...i, ...body } : i));
        return reply(items.find((i) => i.id === id));
      }
      return reply({ error: 'unexpected' }, 500);
    });
    vi.stubGlobal('fetch', fetch);
    render(<ContentAdmin />);
    // Fill the Blank first: its shared answer cards pack.
    expect(await screen.findByText('Shared answer cards')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Game/), { target: { value: 'truth-or-dare' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('button', { name: 'Edit: Old truth' })).toBeTruthy();
    expect(screen.queryByText('A dare')).toBeNull(); // Truths tab first
    fireEvent.change(screen.getByLabelText(/New truths, one per line/), { target: { value: 'New one\nNew two\n' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add 2 truths' })));
    expect(screen.getByRole('status').textContent).toBe('Added 2.');
    expect(screen.getByRole('button', { name: 'Edit: New two' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit: Old truth' }));
    fireEvent.change(screen.getByLabelText('truth'), { target: { value: 'Better truth' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(screen.getByRole('button', { name: 'Edit: Better truth' })).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Better truth' })));
    expect(screen.getByRole('switch', { name: 'Better truth' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/2 of 3 truths on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Dares' }));
    expect(screen.getByRole('button', { name: 'Edit: A dare' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /packs$/ }));
    fireEvent.change(screen.getByLabelText(/Game/), { target: { value: 'trivia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = (await screen.findByLabelText('Question')).closest('form')!;
    const add = within(form).getByRole('button', { name: 'Add a question' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText('Question'), { target: { value: '2+2?' } });
    fireEvent.change(within(form).getByLabelText('Right answer'), { target: { value: '4' } });
    within(form).getAllByLabelText('Wrong answer').forEach((el, i) => fireEvent.change(el, { target: { value: `${i}` } }));
    expect(add.disabled).toBe(false);
    await act(async () => fireEvent.click(add));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/packs\/trivia-general\/items$/), expect.objectContaining({ body: JSON.stringify({ kind: 'prompt', texts: ['2+2?|4|0|1|2'] }) }));
  });

  it('creates a pack for the picked game and opens it', async () => {
    const fetch = vi.fn((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? reply(pack('friends-1', 'never-have-i-ever', 'Friends', { builtin: false, items: 0, on: 0 }))
        : url.endsWith('/items')
          ? reply({ items: [] })
          : reply({ packs: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    render(<ContentAdmin />);
    fireEvent.change(await screen.findByLabelText(/Game/), { target: { value: 'never-have-i-ever' } });
    expect(screen.getByRole('heading', { name: 'New Never Have I Ever pack' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Friends' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create pack' })));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/api\/packs$/), expect.objectContaining({ method: 'POST', body: JSON.stringify({ game: 'never-have-i-ever', name: 'Friends', about: '' }) }));
    expect(((await screen.findByLabelText('Pack name')) as HTMLInputElement).value).toBe('Friends');
  });
});
