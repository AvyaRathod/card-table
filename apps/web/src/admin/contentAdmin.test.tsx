import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentAdmin } from './ContentAdmin';

const pack = (id: string, gameId: string, name: string, more = {}) => ({ id, gameId, name, about: '', builtin: true, own: true, enabled: true, items: 2, on: 2, answers: 1, updatedAt: '', updatedBy: 'built-in', ...more });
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
    fireEvent.click(screen.getByRole('button', { name: 'Edit Couples' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Edit General knowledge' }));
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
        ? reply(pack('friends-1', 'never-have-i-ever', 'Friends', { builtin: false, items: 0, on: 0, answers: 0 }))
        : url.endsWith('/items')
          ? reply({ items: [] })
          : reply({ packs: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    render(<ContentAdmin />);
    fireEvent.change(await screen.findByLabelText(/Game/), { target: { value: 'never-have-i-ever' } });
    fireEvent.click(screen.getByRole('button', { name: 'New pack' }));
    expect(screen.getByRole('heading', { name: 'New Never Have I Ever pack' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Friends' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create pack' })));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/api\/packs$/), expect.objectContaining({ method: 'POST', body: JSON.stringify({ game: 'never-have-i-ever', name: 'Friends', about: '' }) }));
    expect(((await screen.findByLabelText('Pack name')) as HTMLInputElement).value).toBe('Friends');
    expect(await screen.findByText('Add 5 more statements, then players can pick this pack.')).toBeTruthy();
  });

  it('a cafe looks inside a shared pack, hides it, copies it, and pastes rows from a spreadsheet into its own', async () => {
    const shared = pack('trivia-general', 'trivia', 'General knowledge', { own: false, answers: 0, on: 30, items: 30 });
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      const m = init?.method ?? 'GET';
      if (url.endsWith('/games')) return reply({ off: [], testing: ['charades'] });
      if (url.endsWith('/packs')) return reply(m === 'POST' ? pack('ours', 'trivia', 'Ours', { builtin: false, answers: 0 }) : { packs: [shared] });
      if (url.endsWith('/items')) return reply(m === 'POST' ? { ok: true, added: 2, skipped: 0 } : { items: [{ id: 1, packId: 'x', kind: 'prompt', text: 'Q|A|B|C|D', enabled: true }] });
      return m === 'PATCH' ? reply({ ...shared, enabled: false }) : reply({ error: 'unexpected' }, 500);
    });
    vi.stubGlobal('fetch', fetch);
    render(<ContentAdmin api="/partner/api/c" />);
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: /^Charades/ })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: /^Team Trivia/ }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'See inside General knowledge' })));
    expect(screen.getByText('Q · A · B · C · D')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Team Trivia packs/ }));
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'General knowledge' })));
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/partner\/api\/c\/packs\/trivia-general$/), expect.objectContaining({ method: 'PATCH', body: '{"enabled":false}' }));
    expect(screen.getByText(/nobody can start Team Trivia/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy General knowledge' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ours' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create pack' })));
    expect(fetch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ body: JSON.stringify({ game: 'trivia', name: 'Ours', about: '', copy: 'trivia-general' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Paste a list' }));
    const paste = (value: string) => fireEvent.change(screen.getByLabelText(/one per line/), { target: { value } });
    paste('1+1?\t2\t3\t4\t5\nNo answers');
    expect(screen.getByRole('alert').textContent).toMatch(/^Line 2, “No answers”/);
    paste('1+1?\t2\t3\t4\t5\n2+2?\t4\t5\t6\t7');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add 2 questions' })));
    expect(fetch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ body: JSON.stringify({ kind: 'prompt', texts: ['1+1?|2|3|4|5', '2+2?|4|5|6|7'] }) }));
  });
});
