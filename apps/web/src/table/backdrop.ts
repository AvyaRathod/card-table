import type { MouseEvent, PointerEvent } from 'react';

/**
 * Props for the dimmed area behind a sheet: a tap on it closes. Only one that also began there: selecting text or
 * dragging a slider and letting go outside the sheet must not close it.
 */
export function backdrop(onClose: () => void) {
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void (e.currentTarget.dataset.down = String(e.target === e.currentTarget)),
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (e.target === e.currentTarget && e.currentTarget.dataset.down !== 'false') onClose();
    },
  };
}
