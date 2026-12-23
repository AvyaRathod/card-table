// Share-preview images (1200x630): public/og/<game>.png for each game, from its art. Every other page uses og/card-table.jpg, a 3D render that this script does not make.
// Run after adding or changing art: `pnpm og`. The PNGs are committed.
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const sharp = createRequire(createRequire(import.meta.url).resolve('next'))('sharp'); // comes with Next
const pub = new URL('../public/', import.meta.url).pathname.replaceAll('%20', ' ');
mkdirSync(`${pub}og`, { recursive: true });

const art = (id, width) => sharp(readFileSync(`${pub}games/${id}.svg`), { density: 288 }).resize({ width }).toBuffer();
const text = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Helvetica, Arial, sans-serif">${body}</svg>`);
const page = (layers, id) => sharp({ create: { width: 1200, height: 630, channels: 3, background: '#0f1a17' } }).composite(layers).png({ palette: true }).toFile(`${pub}og/${id}.png`);

const ids = readdirSync(`${pub}games`).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4));
for (const id of ids)
  await page([
    { input: await sharp(await art(id, 1200)).resize(1200, 520).blur(40).toBuffer(), left: 0, top: 0 },
    { input: await art(id, 832), left: 184, top: 0 },
    { input: text('<rect y="520" width="1200" height="110" fill="#d5f25b"/><text x="600" y="590" text-anchor="middle" font-size="44" font-weight="700" fill="#17302b">Play free with friends on Card Table</text>'), left: 0, top: 0 },
  ], id);

console.log(`${ids.length} images in public/og`);
