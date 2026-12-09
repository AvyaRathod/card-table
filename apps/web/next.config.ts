import type { NextConfig } from 'next';

// Pure static PWA: no server features. The game server is a separate Cloudflare Durable Object.
const config: NextConfig = {
  output: 'export',
  transpilePackages: ['@cardtable/schema', '@cardtable/engine', '@cardtable/templates'],
  // Dev only: let a phone on the same Wi-Fi load the dev server. Set DEV_ALLOWED_ORIGINS=192.168.1.37 (your Mac's LAN IP).
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
};
export default config;
