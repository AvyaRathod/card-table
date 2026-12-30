import { BUILTIN_PACKS, gameById, resolveGame } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardText } from '../table/FillBlank';
import { getContent } from './content';
import { PackPicker } from './GameOptions';

const friends = { id: 'friends', game: 'truth-or-dare', name: 'Friends', about: 'Just mates.', prompts: ['t1', 't2', 't3', 't4', 't5'], answers: ['d1', 'd2', 'd3', 'd4', 'd5'] };

afterEach(() => (cleanup(), localStorage.clear()));

describe('packs from the server', () => {
  it('the picker lists built-in and added packs; picking one sets the options', () => {
    localStorage.setItem('cardtable.content', JSON.stringify([...BUILTIN_PACKS, friends]));
    const onChange = vi.fn();
    render(<PackPicker game={gameById('truth-or-dare')} value={{ mode: 'singles' }} onChange={onChange} />);
    expect((screen.getByRole('radio', { name: /Singles/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Friends/ }));
    expect(onChange).toHaveBeenCalledWith({ mode: 'singles', pack: 'friends' });
    fireEvent.click(screen.getByRole('radio', { name: /Couples/ }));
    expect(onChange).toHaveBeenLastCalledWith({ mode: 'couples', pack: 'tod-couples' });
  });

  it('a game built from the server’s pack shows its text', () => {
    localStorage.setItem('cardtable.content', JSON.stringify([friends]));
    const r = resolveGame('truth-or-dare', { pack: 'friends' }, 'local', getContent());
    expect(r.ok).toBe(true);
    if (r.ok) expect([cardText(r.def, 'P1#0'), cardText(r.def, 'A4#0')]).toEqual(['t2', 'd5']);
  });

  it('a cafe that hides the usual pack: the picker starts on the one that will be played', () => {
    localStorage.setItem('cardtable.content', JSON.stringify([...BUILTIN_PACKS.filter((p) => p.id !== 'tod-couples'), friends]));
    render(<PackPicker game={gameById('truth-or-dare')} value={{ mode: 'couples' }} onChange={() => {}} />);
    expect((screen.getByRole('radio', { name: /Singles/ }) as HTMLInputElement).checked).toBe(true);
    expect(resolveGame('truth-or-dare', { mode: 'couples' }, 'online', getContent())).toMatchObject({ ok: true, options: { pack: 'tod-singles' } });
  });
});
