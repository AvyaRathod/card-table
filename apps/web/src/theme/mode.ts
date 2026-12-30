/**
 * Light or dark, for the whole app: the player's choice (profile, Dark mode), else the phone's. It sits on <html> as
 * `data-mode`, put there by ThemeBoot before anything is painted, and every stylesheet asks it (`html[data-mode='dark']`),
 * never the phone directly: a screen that asked the phone stayed dark for someone who had picked light.
 */
export type Mode = 'light' | 'dark';

/** The phone's status bar, per mode: the home screen's background. */
const BAR = { light: '#eef1ea', dark: '#0f1a17' };

/** ThemeBoot runs this function's source text, so it uses nothing from outside itself. */
export function applyMode(root: HTMLElement, chosen: unknown, phoneDark: boolean, bar: Record<Mode, string>): void {
  const mode = chosen === 'light' || chosen === 'dark' ? chosen : phoneDark ? 'dark' : 'light';
  root.setAttribute('data-mode', mode);
  root.ownerDocument.querySelectorAll('meta[name="theme-color"]:not([data-cafe-look])').forEach((m) => m.setAttribute('content', bar[mode]));
}

/** For ThemeBoot's inline script. */
export const MODE_BOOT = `(${applyMode.toString()})(document.documentElement,(JSON.parse(localStorage.getItem('cardtable.prefs'))||{}).theme,matchMedia('(prefers-color-scheme: dark)').matches,${JSON.stringify(BAR)})`;

export const phoneDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
export const setMode = (chosen: unknown) => applyMode(document.documentElement, chosen, phoneDark(), BAR);
