'use client';
import { type CafeSettings, type Theme, type ThemeColour, themeProblems } from '@cardtable/schema';
import { type FormEvent, useState } from 'react';
import { ThemePreview } from '../theme/ThemePreview';
import { cafeApi, imageUrl } from './lib';
import { LOOKS } from './looks';
import { SaveBar, useAction, useUnsaved } from './parts';

const COLOURS: { title: string; fields: [ThemeColour, string][] }[] = [
  { title: 'Pages', fields: [['page', 'Page'], ['card', 'Panels on the page'], ['text', 'Text'], ['button', 'Main button'], ['accent', 'Highlights']] },
  { title: 'Card table', fields: [['table', 'The table'], ['tableText', 'Words on the table'], ['cardBack', 'Back of the cards'], ['cardBackDetail', 'Pattern on the back']] },
];
type Choices = 'cardBackPattern' | 'font' | 'corners' | 'gameColours';
const CHOICES: { [K in Choices]: { label: string; options: [Theme[K], string][] } } = {
  cardBackPattern: { label: 'Card back pattern', options: [['lattice', 'Criss-cross'], ['plain', 'Plain'], ['logo', 'Your logo']] },
  font: { label: 'Lettering', options: [['bricolage', 'Bricolage (Card Table’s own)'], ['inter', 'Inter (clean)'], ['poppins', 'Poppins (round)'], ['playfair', 'Playfair (classic)'], ['space-grotesk', 'Space Grotesk (modern)']] },
  corners: { label: 'Corners', options: [['sharp', 'Sharp'], ['soft', 'Soft'], ['round', 'Round']] },
  gameColours: { label: 'Party and quiz games', options: [['own', 'Keep each game’s own colours'], ['cafe', 'Use your colours']] },
};
const same = (a: Theme | null, b: Theme | null) => JSON.stringify(a && Object.entries(a).sort()) === JSON.stringify(b && Object.entries(b).sort());

/** The cafe's look: start from a ready-made one, change what you like, see it live. Guests see nothing until Publish. */
export function Look({ cafe, onCafe }: { cafe: CafeSettings; onCafe: (c: CafeSettings) => void }) {
  const [draft, setDraft] = useState<Theme | null>(cafe.theme);
  const { busy, note, setNote, run } = useAction();
  const dirty = !same(draft, cafe.theme);
  useUnsaved(dirty);
  const problems = draft ? themeProblems(draft) : [];
  const change = (theme: Theme | null) => (setDraft(theme), setNote(null));
  const publish = (theme: Theme | null, done: string) =>
    run(async () => {
      const saved = await cafeApi<CafeSettings>(cafe.id, 'PATCH', '', { theme });
      onCafe(saved);
      setDraft(saved.theme);
      return done;
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void publish(draft, 'Published. Guests see it the next time they open the app at your cafe.');
  };
  return (
    <form className="setup pc-look" onSubmit={submit}>
      <div className="pc-look-cols">
        <section className="pc-preview" aria-label="Preview">
          <ThemePreview theme={draft} logo={imageUrl(cafe.logoId)} name={cafe.name} />
        </section>
        <div className="form">
          <p className="lead">Pick a look to start from, then change any colour. Guests see nothing until you publish.</p>
          <div className="pc-looks" role="group" aria-label="Ready-made looks">
            {LOOKS.map((l) => (
              <button key={l.name} type="button" className="pc-look-pick" aria-pressed={same(draft, l.theme)} onClick={() => change(l.theme)}>
                <span aria-hidden="true">
                  {(['page', 'button', 'table', 'cardBack'] as const).map((f) => (
                    <i key={f} style={{ background: l.theme[f] }} />
                  ))}
                </span>
                {l.name}
              </button>
            ))}
          </div>
          {draft && (
            <>
              {COLOURS.map(({ title, fields }) => (
                <fieldset key={title}>
                  <legend>{title}</legend>
                  {fields.map(([field, label]) => (
                    <div key={field}>
                      <Colour label={label} value={draft[field]} onChange={(c) => change({ ...draft, [field]: c })} />
                      {problems
                        .filter((p) => p.field === field)
                        .map((p) => (
                          <p key={p.text} role="alert" className="pc-problem">
                            {p.text}{' '}
                            {p.fix ? (
                              <button type="button" className="btn small" onClick={() => change({ ...draft, [field]: p.fix! })}>
                                <i aria-hidden="true" style={{ background: p.fix }} /> Fix it for me
                              </button>
                            ) : (
                              'Make the colour behind it lighter or darker.'
                            )}
                          </p>
                        ))}
                    </div>
                  ))}
                </fieldset>
              ))}
              {(Object.keys(CHOICES) as Choices[]).map((k) => (
                <label key={k}>
                  {CHOICES[k].label}
                  <select value={draft[k]} onChange={(e) => change({ ...draft, [k]: e.target.value } as Theme)}>
                    {CHOICES[k].options.map(([v, text]) => (
                      <option key={v} value={v} disabled={v === 'logo' && !cafe.logoId}>
                        {text}
                        {v === 'logo' && !cafe.logoId ? ' (add it under Cafe details first)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          )}
          {cafe.theme && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => confirm('Go back to Card Table’s own look? Your colours are lost, and guests see the change straight away.') && void publish(null, 'Back to Card Table’s look.')}
            >
              Back to Card Table’s look
            </button>
          )}
        </div>
      </div>
      <SaveBar note={note ?? (dirty && problems.length ? { ok: true, text: `Before you can publish: ${problems.map((p) => p.text).join(' ')}` } : null)} busy={busy} disabled={!draft || !dirty || problems.length > 0} label={dirty ? 'Publish' : draft ? 'Published' : 'Pick a look first'} />
    </form>
  );
}

/** A colour by picker, or typed as a brand guide gives it (#1A2B3C). */
export function Colour({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="pc-colour">
      <input type="color" aria-label={label} value={value} onChange={(e) => (setTyped(null), onChange(e.target.value.toLowerCase()))} />
      <span>{label}</span>
      <input
        className="pc-hex"
        aria-label={`${label}, colour code`}
        value={typed ?? value}
        maxLength={7}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => {
          const hex = `#${e.target.value.trim().replace(/^#/, '').toLowerCase()}`;
          setTyped(e.target.value);
          if (/^#[0-9a-f]{6}$/.test(hex)) onChange(hex);
        }}
        onBlur={() => setTyped(null)}
      />
    </div>
  );
}
