import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InstallPrompt, InstallRow } from './InstallPrompt';

const offer = () => {
  const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome: 'accepted' as const }),
  });
  window.dispatchEvent(e);
  return e;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Add to home screen modal', () => {
  it('shows nothing where the browser cannot install', () => {
    render(<InstallPrompt />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Chrome: the offer opens the modal (after other sheets close); the button runs the browser install', async () => {
    render(
      <>
        <div role="dialog" aria-label="other sheet" />
        <InstallPrompt />
      </>,
    );
    const e = offer();
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('dialog', { name: 'Add Card Table to your home screen' })).toBeNull(); // another sheet is open
    cleanup();
    render(<InstallPrompt />);
    act(() => void vi.advanceTimersByTime(2000));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to Home Screen' })));
    expect(e.prompt).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const iPhone = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');

  it('iPhone: the button shows the Share-menu steps', () => {
    iPhone();
    render(<InstallPrompt />);
    act(() => void vi.advanceTimersByTime(2000));
    fireEvent.click(screen.getByRole('button', { name: 'Add to Home Screen' }));
    expect(screen.getByText(/Add to Home Screen/, { selector: 'b' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks once: a refresh without answering, or a year later, does not bring it back', () => {
    iPhone();
    render(<InstallPrompt />);
    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.getByRole('dialog')).toBeTruthy();
    cleanup();
    vi.setSystemTime(Date.now() + 365 * 86_400_000);
    render(<InstallPrompt />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Chrome: a repeated browser offer does not reopen it', () => {
    render(<InstallPrompt />);
    offer();
    act(() => void vi.advanceTimersByTime(2000));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    act(() => void offer());
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the profile row still offers it after the one ask', () => {
    iPhone();
    localStorage.setItem('cardtable-install-dismissed', '1');
    render(<InstallRow />);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText(/in Safari’s toolbar/)).toBeTruthy();
  });
});
