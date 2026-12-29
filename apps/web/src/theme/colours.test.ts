import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const src = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(src, f), 'utf8');
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^()]*\)|(?<![-\w])(?:white|black|red|green|blue|yellow|orange|gold|pink|purple|gr[ae]y|silver|brown)(?![-\w(])/gi;

/** Each rule's own colours: not those in shadows, in a variable's fallback, or in a picture's address. */
function inStylesheet(css: string): string[] {
  const out: string[] = [];
  for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const own = body!
      .replace(/url\("[^"]*"\)/g, '')
      .replace(/var\(--[\w-]+, (?:[^()]|\([^()]*\))*\)/g, '')
      .split(';')
      .filter((d) => !/^\s*(box-shadow|text-shadow|filter)\s*:/.test(d))
      .join(';');
    const colours = [...new Set(own.match(COLOUR))].map((c) => c.toLowerCase().replace(/\s+/g, ''));
    if (colours.length) out.push(`${selector!.trim().replace(/\s+/g, ' ')} | ${colours.join(' ')}`);
  }
  return out;
}

it('a colour written straight into a stylesheet or a screen is on the artwork list', () => {
  const known = new Map<string, Set<string>>();
  for (const line of read('theme/artwork.txt').split('\n').filter((l) => l && !l.startsWith('//'))) {
    const [file, selector, colours = ''] = line.split(' | ') as [string, string, string?];
    known.set(`${file} | ${selector}`, new Set([...(known.get(`${file} | ${selector}`) ?? []), ...colours.split(' ')]));
  }
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => !f.startsWith('site') && !f.includes('(site)') && !/\.test\./.test(f));
  const found = [
    ...files.filter((f) => f.endsWith('.css')).flatMap((f) => inStylesheet(read(f)).map((l) => `${f} | ${l}`)),
    ...files.filter((f) => f.endsWith('.tsx') && /['"`(:](#[0-9a-f]{3,8}['"`;]|(rgb|hsl)a?\(\d)/i.test(read(f))).map((f) => `${f} | drawing`),
  ];
  expect(found.length).toBeGreaterThan(50);
  const missing = found.filter((l) => {
    const [file, selector, colours = ''] = l.split(' | ') as [string, string, string?];
    const ok = known.get(`${file} | ${selector}`);
    return !ok || !colours.split(' ').every((c) => ok.has(c) || !c);
  });
  expect(missing, 'Use a variable (theme/README.md). Only if it is artwork, or keeps its colour in every cafe, add these lines to theme/artwork.txt').toEqual([]);
});
