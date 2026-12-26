import { useEffect, useRef } from 'react';

/** Open sheets, the last one on top: Escape and the phone's Back button close that one only. */
const stack: { id: string; close: () => void }[] = [];
/** History entries whose sheet has just unmounted, waiting to see if it comes straight back (React re-running effects). */
let dropping: ReturnType<typeof setTimeout> | undefined;
let made = 0;
const current = () => (history.state as { ctSheet?: string } | null)?.ctSheet;

const key = (e: KeyboardEvent) => e.key === 'Escape' && stack.at(-1)?.close();
const back = () => {
  const top = stack.at(-1);
  if (top && current() !== top.id) top.close();
};

export function useDismiss(onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  const id = useRef('');
  useEffect(() => {
    if (!stack.length) (addEventListener('keydown', key), addEventListener('popstate', back));
    if (id.current && current() === id.current) clearTimeout(dropping);
    else {
      id.current = `sheet-${++made}`;
      history.pushState({ ...history.state, ctSheet: id.current }, '');
    }
    const me = { id: id.current, close: () => close.current() };
    stack.push(me);
    return () => {
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) (removeEventListener('keydown', key), removeEventListener('popstate', back));
      // Closed by its button: take its history entry with it. Not after a link has moved on to another page.
      dropping = setTimeout(() => current() === me.id && history.back());
    };
  }, []);
}
