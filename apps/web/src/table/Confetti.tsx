'use client';
import { type CSSProperties, useMemo } from 'react';

/** A quiet confetti pop for a winners screen: a few dozen pieces in the app's own colours, falling once and fading out. */
const COLOURS = ['var(--accent)', 'var(--good)', 'var(--have)', 'var(--havenot)', 'var(--muted)'];
const PIECES = 28;

export function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: PIECES }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.4,
        duration: 1.8 + Math.random() * 0.9,
        drift: (Math.random() - 0.5) * 140,
        spin: 360 + Math.random() * 540,
        width: 6 + Math.random() * 4,
        height: 10 + Math.random() * 6,
        colour: COLOURS[i % COLOURS.length],
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <i
          key={i}
          style={
            {
              left: `${p.left}%`,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--drift': `${p.drift}px`,
              '--spin': `${p.spin}deg`,
              '--w': `${p.width}px`,
              '--h': `${p.height}px`,
              '--c': p.colour,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
