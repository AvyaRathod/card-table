// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GEESE, goosePath } from '@cardtable/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GOOSE_ART, GOOSE_INFO, GOOSE_SPOTS } from './gooseBoard';
import { RaceBoard, useWalk, walkSteps } from './RaceBoard';

afterEach(() => (cleanup(), vi.useRealTimers()));
const squares = (from: number, a: number, b: number) => walkSteps([{ seat: 's1', from, legs: goosePath(from, a, b) }]).filter((s) => !s.rolling).map((s) => s.at).filter((n, i, all) => n !== all[i - 1]);
const count = (a: number, b: number) => Array.from({ length: Math.abs(b - a) }, (_, i) => a + Math.sign(b - a) * (i + 1));

describe('race board', () => {
  it('hops on every square: a throw, a goose, a danger, and back from the end', () => {
    expect(squares(0, 1, 2)).toEqual([1, 2, 3]);
    expect(squares(0, 3, 2)).toEqual(count(0, 10));
    expect(squares(0, 6, 3)).toEqual(count(0, 26));
    expect(squares(40, 1, 1)).toEqual([41, 42, ...count(42, 30)]);
    expect(squares(55, 1, 2)).toEqual([56, 57, 58, ...count(58, 1)]);
    expect(squares(60, 3, 2)).toEqual([61, 62, 63, 62, 61]);
  });

  it('every square has a place; every special one says what it does', () => {
    for (let n = 0; n <= 63; n++) expect(GOOSE_SPOTS[n], `${n}`).toBeTruthy();
    expect(Object.keys(GOOSE_INFO).map(Number).sort((a, b) => a - b)).toEqual([...GEESE, 6, 19, 26, 31, 42, 52, 53, 58, 63].sort((a, b) => a - b));
  });

  it('a tapped square comes up with its explanation, and closes', () => {
    render(<RaceBoard art={GOOSE_ART} spots={GOOSE_SPOTS} info={GOOSE_INFO} tokens={[]} walk={null} />);
    fireEvent.click(screen.getByRole('button', { name: '31, The well: what it does' }));
    expect(screen.getByRole('dialog').textContent).toContain('another player lands in the well');
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('follows the moving piece, also where scrolling answers with a promise (new Chrome)', () => {
    const scroll = vi.fn(() => Promise.resolve());
    Element.prototype.scrollIntoView = scroll as never;
    const at = (n: number) => <RaceBoard art={GOOSE_ART} spots={GOOSE_SPOTS} info={GOOSE_INFO} tokens={[{ seat: 's1', name: 'Asha', at: 3, node: null }]} walk={{ seat: 's1', at: n, move: 0, leg: 0, ms: 100, rolling: false, places: { s1: n } }} />;
    const { rerender } = render(at(1));
    rerender(at(2));
    expect(screen.getByRole('img', { name: 'Asha, on 2' })).toBeTruthy();
    expect(scroll).toHaveBeenCalledTimes(2);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('plays a new throw once, never one from before you arrived', () => {
    vi.useFakeTimers();
    const Show = ({ n }: { n: number }) => {
      const w = useWalk({ n, moves: [{ seat: 's1', from: 0, legs: [{ to: 3 }] }] });
      return <p>{w ? `${w.at}${w.rolling ? ' rolling' : ''}` : 'still'}</p>;
    };
    const { rerender, container } = render(<Show n={4} />);
    expect(container.textContent).toBe('still');
    rerender(<Show n={5} />);
    expect(container.textContent).toBe('0 rolling');
    act(() => void vi.advanceTimersByTime(810));
    expect(container.textContent).toBe('1');
    act(() => void vi.advanceTimersByTime(5000));
    expect(container.textContent).toBe('still');
    rerender(<Show n={4} />);
    expect(container.textContent).toBe('still');
  });
});
