// Two sample partner cafes with one owner and separate staff, made through the app's own API: everything here could be typed into /admin and /partner.
// node cafes.mjs <app address> <sign-in address>, against a local copy with the stand-in sign-in service (any password).
// The logos and pictures are drawings made for this sample, not the cafes' own.
import { readFileSync } from 'node:fs';

const [app, auth] = process.argv.slice(2);
if (!/^http:\/\/localhost:/.test(app ?? '')) throw new Error('only for a local copy');
const file = (name) => readFileSync(new URL(name, import.meta.url));
const token = async (email, path = '/signup') => (await (await fetch(`${auth}/auth/v1${path}`, { method: 'POST', body: JSON.stringify({ email, password: 'demo-only' }) })).json()).access_token;
const as = (t) => async (method, path, body) => {
  const raw = body instanceof Uint8Array;
  const res = await fetch(app + path, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': raw ? 'image/png' : 'application/json' }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const r = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${r.error}`);
  return r;
};

const OWNER = 'owner@demo.test';
const offer = { terms: '', imageId: null, trigger: { on: 'open' }, minGroup: null, maxGroup: null, from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], hours: null, perSession: 1, totalCap: null };
const CAFES = [
  {
    create: { name: 'Capybara', slug: 'capybara', timezone: 'Asia/Kolkata', currency: 'INR' },
    staff: ['capybara-staff1@demo.test', 'capybara-staff2@demo.test'],
    logo: 'capybara-logo.png',
    settings: {
      welcome: 'Slow down, sip something and play a round. No rush, ever.',
      wifi: { name: 'Capybara Guest', password: 'nohurry2026' },
      wifiOnCard: true,
      showBillAmount: true,
      radiusM: 150,
      theme: {
        v: 1, page: '#f4f1e1', card: '#fffdf5', text: '#33271c', button: '#3f6b3a', accent: '#b4540a', table: '#4c7a72', tableText: '#fbfdf6',
        cardBack: '#f0a04b', cardBackDetail: '#5a3a1e', cardBackPattern: 'logo', font: 'poppins', corners: 'round', gameColours: 'own', poweredBy: true,
      },
    },
    games: { featured: ['same-same', 'draw-guess', 'would-you-rather', 'who-is-it', 'trivia'], hidden: ['truth-or-dare', 'never-have-i-ever'] },
    tables: ['Window', 'Sofa', 'Garden 1', 'Garden 2', 'Long table', 'Corner'],
    seats: [2, 4, 4, 4, 8, 2],
    pack: {
      game: 'trivia', name: 'Capybara corner', about: 'All about our favourite animal.',
      prompt: [
        'What kind of animal is a capybara?|A rodent|A small bear|A pig|A marsupial',
        'Which continent do wild capybaras come from?|South America|Africa|Asia|Australia',
        'What do capybaras mostly eat?|Grass|Fish|Insects|Seeds',
        'Which record does the capybara hold?|Largest living rodent|Fastest swimmer|Longest sleeper|Loudest mammal',
        'Which pet is a close cousin of the capybara?|Guinea pig|Hamster|Ferret|Hedgehog',
        'What helps a capybara swim?|Slightly webbed feet|Fins|A flat tail|Hollow bones',
        'Where do capybaras like to be when they feel in danger?|In the water|Up a tree|In a burrow|On a cliff',
        'How long can a capybara stay under water?|About five minutes|About five seconds|About an hour|About a day',
        'What is a baby capybara called?|A pup|A cub|A kit|A foal',
        'Where are a capybara’s eyes, ears and nose?|High on its head|Low on its head|Under its chin|On its sides only',
        'How do capybaras like to live?|In groups|Always alone|Only in pairs|In flocks with birds',
        'In which country do zoo capybaras famously take hot baths in winter?|Japan|Canada|Norway|Egypt',
      ],
    },
    offers: [
      { ...offer, headline: 'Two bubble teas, one price', text: 'Been here half an hour? Buy one bubble tea and the second is on us.', terms: 'The cheaper one is free. One per table per visit.', trigger: { on: 'minutes', minutes: 30 }, minGroup: 2, image: 'capybara-soak.png' },
      { ...offer, headline: 'Fries for the whole herd', text: '20% off a big basket of fries for tables of four or more.', terms: 'Monday to Thursday, 4 to 8 pm.', trigger: { on: 'games', games: 2 }, minGroup: 4, days: [1, 2, 3, 4], hours: { start: 960, end: 1200 }, totalCap: 200, image: 'capybara-basket.png' },
    ],
  },
  {
    create: { name: 'Bring Me Coffee', slug: 'bring-me-coffee', timezone: 'Asia/Kolkata', currency: 'INR' },
    staff: ['coffee-staff1@demo.test', 'coffee-staff2@demo.test'],
    logo: 'coffee-logo.png',
    settings: {
      welcome: 'Coffee first. Then we deal the cards.',
      wifi: { name: 'BringMeCoffee', password: 'doubleshot' },
      wifiOnCard: false,
      showBillAmount: false,
      radiusM: 100,
      theme: {
        v: 1, page: '#22130d', card: '#35201a', text: '#fbeedb', button: '#e59a4c', accent: '#f0c078', table: '#5a2a1f', tableText: '#fff3e2',
        cardBack: '#f4e4c9', cardBackDetail: '#b5452c', cardBackPattern: 'logo', font: 'playfair', corners: 'sharp', gameColours: 'cafe', poweredBy: true,
      },
    },
    games: { featured: ['judgement', 'bluff', 'hearts', 'cabo', 'imposter'], hidden: ['housie', 'land-grab-cut-throat'] },
    tables: ['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Bar 1', 'Bar 2', 'Bar 3', 'Terrace'],
    seats: [2, 2, 4, 6, 1, 1, 1, 6],
    pack: {
      game: 'would-you-rather', name: 'Coffee or…', about: 'Hard choices for coffee people.',
      prompt: null, // filled below, in the format the game asks for
    },
    offers: [
      { ...offer, headline: 'Second cup, half price', text: 'You’ve earned it. Any second coffee at this table is 50% off.', terms: 'Same size or smaller. One per table per visit.', trigger: { on: 'minutes', minutes: 45 }, image: 'coffee-second-cup.png' },
      { ...offer, headline: 'Late slice', text: 'Any cake with two coffees for ₹99 more.', terms: 'Every day after 6 pm, while cakes last.', hours: { start: 1080, end: 1410 }, minGroup: 2, image: 'coffee-cake.png' },
    ],
  },
];
const WYR = [['Only iced coffee for ever', 'Only hot coffee for ever'], ['Give up coffee', 'Give up dessert'], ['Coffee with no milk', 'Coffee with no sugar'], ['Free coffee for a year', 'Free cake for a year'], ['One perfect cup a day', 'Five average cups a day'], ['Smell coffee but never drink it', 'Drink it but never smell it']];

const superAdmin = as(await token('super@test.dev', '/token'));
const owner = as(await token(OWNER));
for (const c of CAFES) {
  const { id } = await superAdmin('POST', '/admin/api/cafes', c.create);
  const at = `/partner/api/${id}`;
  await owner('POST', '/cafes/api/invites/accept', { token: (await superAdmin('POST', `${at}/invites`, { role: 'admin' })).token });
  for (const email of c.staff) await as(await token(email))('POST', '/cafes/api/invites/accept', { token: (await owner('POST', `${at}/invites`, { role: 'staff' })).token });
  const logoId = (await owner('POST', `${at}/images?kind=logo`, file(c.logo))).id;
  await owner('PATCH', at, { ...c.settings, logoId });
  await owner('PUT', `${at}/games`, c.games);
  const { tables } = await owner('POST', `${at}/tables`, { labels: c.tables });
  for (const [i, label] of c.tables.entries()) await owner('PATCH', `${at}/tables/${tables.find((t) => t.label === label).id}`, { seats: c.seats[i] });
  await owner('POST', `${at}/networks`, { label: `${c.create.name} guest Wi-Fi` });
  const { prompt, ...pack } = c.pack;
  const made = await owner('POST', `${at}/packs`, pack);
  await owner('POST', `${at}/packs/${made.id}/items`, { kind: 'prompt', texts: prompt ?? WYR.map((x) => x.join('|')) });
  for (const { image, ...o } of c.offers) {
    const saved = await owner('POST', `${at}/offers`, { ...o, imageId: (await owner('POST', `${at}/images?kind=promo`, file(image))).id });
    await owner('POST', `${at}/offers/${saved.id}/state`, { state: 'on', allowed: true });
  }
  console.log(`${c.create.name}: ${app}/c/${c.create.slug}`);
  for (const t of tables.slice(0, 2)) console.log(`  ${t.label}: ${app}/t#${t.token}`);
}
