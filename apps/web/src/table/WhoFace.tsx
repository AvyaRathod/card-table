import type { WhoFace as Face } from '@cardtable/rules';

const HAIR = { black: '#23201f', brown: '#7a4a2a', blond: '#e8c25a', red: '#c4512a', grey: '#a9adb3' } as const;
const SKIN = ['', '#f6d3b8', '#e3ab80', '#b87a4e', '#7c4a2d'] as const;
const SHIRTS = ['#3f7fc4', '#2f9a78', '#c65b7c', '#8a63b8', '#d0882f'];

/** One of the 24 people, drawn from their features, so what you see is exactly what the questions ask about. `n` picks the shirt. */
export function WhoFace({ face: f, n }: { face: Face; n: number }) {
  const hair = HAIR[f.hair];
  const skin = SKIN[f.skin];
  const bald = f.cut === 'bald';
  return (
    <svg viewBox="0 0 80 84" className="who-face" aria-hidden="true">
      <rect width="80" height="84" rx="10" fill={n % 2 ? '#dbe9f6' : '#e9e4f5'} />
      {f.cut === 'long' && <path d="M17 38C17 12 63 12 63 38V70H17Z" fill={hair} />}
      {f.cut === 'curly' && [[20, 30], [18, 42], [27, 20], [40, 15], [53, 20], [60, 30], [62, 42]].map(([x, y]) => <circle key={`${x}`} cx={x} cy={y} r="10" fill={hair} />)}
      {f.cut === 'bun' && <circle cx="40" cy="10" r="9" fill={hair} />}
      <path d="M12 84C12 68 26 64 40 64S68 68 68 84Z" fill={SHIRTS[n % SHIRTS.length]} />
      <rect x="33" y="54" width="14" height="14" rx="5" fill={skin} />
      {!bald && f.cut !== 'long' && f.cut !== 'curly' && <path d="M20 40C18 14 62 14 60 40Z" fill={hair} />}
      <circle cx="21" cy="42" r="4.5" fill={skin} />
      <circle cx="59" cy="42" r="4.5" fill={skin} />
      <ellipse cx="40" cy="41" rx="19" ry="21" fill={skin} />
      {!bald && <path d={f.cut === 'curly' ? 'M21 36C24 20 56 20 59 36C52 28 46 30 40 29C34 30 28 28 21 36Z' : 'M21 37C21 17 59 17 59 37C54 28 44 27 34 27C28 28 24 31 21 37Z'} fill={hair} />}
      {f.beard && <path d="M21 44C22 68 58 68 59 44C56 53 50 53 40 53S24 53 21 44Z" fill={bald && f.hair === 'black' ? HAIR.black : hair} />}
      <circle cx="33" cy="41" r="2.6" fill="#1d1d1f" />
      <circle cx="47" cy="41" r="2.6" fill="#1d1d1f" />
      <path d="M40 43v5" stroke="#00000045" strokeWidth="2.4" strokeLinecap="round" />
      {f.smile ? <path d="M32 53C35 59.5 45 59.5 48 53Z" fill="#fff" stroke="#7a2e2e" strokeWidth="1.6" strokeLinejoin="round" /> : <path d="M35 56h10" stroke="#7a2e2e" strokeWidth="2.4" strokeLinecap="round" />}
      {f.moustache && <path d="M28 52C32 46 38 48 40 50C42 48 48 46 52 52C46 53.5 43 52.5 40 51.5C37 52.5 34 53.5 28 52Z" fill={hair} stroke="#00000030" />}
      {f.glasses && (
        <g fill="#ffffff55" stroke="#1d1d1f" strokeWidth="2.2">
          <circle cx="32" cy="41" r="7" />
          <circle cx="48" cy="41" r="7" />
          <path d="M39 41h2M25 40l-5-2M55 40l5-2" fill="none" />
        </g>
      )}
      {f.earrings && [21, 59].map((x) => <circle key={x} cx={x} cy="50" r="3.4" fill="#ffc933" stroke="#8a6400" />)}
      {f.hat && (
        <g>
          {f.cut === 'short' && <path d="M19 28h6v14l-5-2zM61 28h-6v14l5-2z" fill={hair} />}
          <path d="M22 27C22 4 58 4 58 27Z" fill="#2d3f73" />
          <rect x="13" y="24" width="54" height="6.5" rx="3.2" fill="#22305a" />
          <path d="M22 20H58V25H22Z" fill="#ffc933" />
        </g>
      )}
      {f.scarf && <path d="M22 64C30 72 50 72 58 64L61 71C52 80 28 80 19 71ZM46 72l10 1 2 11H46Z" fill="#d8392f" stroke="#8f1d17" />}
    </svg>
  );
}
