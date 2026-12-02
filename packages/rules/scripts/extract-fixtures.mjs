// Builds test/fixtures/*.json from docs/rule-library/games/*.md: the game's JSON block plus schema/id/name,
// and zones from the zone table (preset perms + backticked perm tweaks). Run: node packages/rules/scripts/extract-fixtures.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const src = join(root, 'docs/rule-library/games');
const out = join(root, 'packages/rules/test/fixtures');
mkdirSync(out, { recursive: true });

const presets = {
  'Draw pile': { take: 'top', put: 'gm', shuffle: 'gm' },
  Discard: { take: 'top', put: 'any' },
  Hand: { take: 'owner', put: 'owner', reorder: 'owner' },
  'Face-up area': { take: 'any', put: 'any' },
  'Centre stack': { take: 'any', put: 'any' },
  'Trick area': { put: 'any' },
  'Won pile': {},
};

for (const file of readdirSync(src).filter((f) => f.endsWith('.md')).sort()) {
  const md = readFileSync(join(src, file), 'utf8');
  const name = /^# \d+\. (.+?)(?: \(.*\))?$/m.exec(md)[1];
  const game = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(md)[1]);
  const zones = md
    .split('\n')
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
    .filter((c) => c.length === 6 && presets[c[1]])
    .map(([zid, preset, owner, visibility, layout, tweak]) => {
      const [id, copies] = zid.split(' ×');
      const perms = { ...presets[preset] };
      for (const m of tweak.matchAll(/(take|put|look|shuffle|reorder) `(\w+)`/g)) perms[m[1]] = m[2];
      return { id, owner, layout, visibility, perms, ...(copies ? { copies: Number(copies) } : {}) };
    });
  if (game.turns?.order === 'anticlockwise') game.turns.order = 'counterclockwise'; // schema spells it counterclockwise
  const { players, deck, ...rest } = game;
  const def = { schema: 1, id: file.slice(3, -3), name, players, deck, zones, counters: [], ...rest };
  writeFileSync(join(out, file.replace(/\.md$/, '.json')), JSON.stringify(def, null, 2) + '\n');
}
