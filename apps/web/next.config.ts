import { withPostHogConfig } from '@posthog/nextjs-config';
import type { NextConfig } from 'next';

// Pure static PWA: no server features. The game server is a separate Cloudflare Durable Object.
const config: NextConfig = {
  output: 'export',
  transpilePackages: ['@cardtable/schema', '@cardtable/engine', '@cardtable/templates'],
  // Dev only: let a phone on the same Wi-Fi load the dev server. Set DEV_ALLOWED_ORIGINS=192.168.1.37 (your Mac's LAN IP).
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
};

// Error tracking: with a key (CI deploys) the build uploads its source maps to PostHog, so crashes show our real files and
// lines, then deletes them so they are never served. A failed upload is logged and must not stop a deploy.
const { POSTHOG_API_KEY, POSTHOG_PROJECT_ID } = process.env;
export default POSTHOG_API_KEY && POSTHOG_PROJECT_ID
  ? withPostHogConfig(config, { personalApiKey: POSTHOG_API_KEY, projectId: POSTHOG_PROJECT_ID, sourcemaps: { releaseName: 'cardtable-web', deleteAfterUpload: true, failOnError: false } })
  : config;
