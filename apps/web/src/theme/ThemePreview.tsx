import type { Theme } from '@cardtable/schema';

/** Stand-in until Agent A's preview is merged: the lead keeps theirs. */
export function ThemePreview({ theme, name }: { theme: Theme | null; logo?: string | null; name: string }) {
  return (
    <div className="theme-preview" style={theme ? { background: theme.page, color: theme.text, padding: 16, borderRadius: 14 } : { padding: 16 }}>
      <strong>{name}</strong>
      <p>{theme ? 'Your look' : 'Card Table’s own look'}</p>
    </div>
  );
}
