import type { NextConfig } from 'next';

// Pure static PWA: no server features. The game server is a separate Cloudflare Durable Object.
const config: NextConfig = {
  output: 'export',
  transpilePackages: ['@cardtable/schema'],
};
export default config;
