import type { Theme } from '@cardtable/schema';

const rest = { v: 1, cardBackPattern: 'lattice', gameColours: 'own', poweredBy: true } as const;

/** Ready-made looks to start from. Each one can be published as it is (looks.test.ts). */
export const LOOKS: { name: string; theme: Theme }[] = [
  { name: 'Dark wood', theme: { ...rest, page: '#241812', card: '#35241b', text: '#fbf1e6', button: '#f0a830', accent: '#f6c667', table: '#4a2f20', tableText: '#fff4e4', cardBack: '#a63d2f', cardBackDetail: '#f6c667', font: 'bricolage', corners: 'soft' } },
  { name: 'Daylight', theme: { ...rest, page: '#faf6ee', card: '#ffffff', text: '#2a2620', button: '#c2410c', accent: '#b45309', table: '#e9dfcc', tableText: '#2a2620', cardBack: '#9a3412', cardBackDetail: '#fde9c8', font: 'poppins', corners: 'round' } },
  { name: 'Midnight', theme: { ...rest, page: '#0f172a', card: '#1c2740', text: '#eef2fb', button: '#7cc4ff', accent: '#ffd166', table: '#16315c', tableText: '#f2f6ff', cardBack: '#b8325e', cardBackDetail: '#ffd9e4', font: 'space-grotesk', corners: 'soft' } },
  { name: 'Garden', theme: { ...rest, page: '#f3f7ef', card: '#ffffff', text: '#1d2b20', button: '#2f7a45', accent: '#a3570b', table: '#2c5e3c', tableText: '#f3faf0', cardBack: '#d9a441', cardBackDetail: '#4a3204', font: 'inter', corners: 'round' } },
  { name: 'Wine bar', theme: { ...rest, page: '#2a0f1b', card: '#3d1829', text: '#fdeff4', button: '#f2a7bd', accent: '#e8c27a', table: '#571f38', tableText: '#fff0f5', cardBack: '#e8c27a', cardBackDetail: '#571f38', font: 'playfair', corners: 'sharp' } },
];
