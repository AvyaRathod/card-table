import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// The real server Worker + Room DO (apps/server) inside the workers pool; no `wrangler dev`.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: '../apps/server/wrangler.jsonc' },
      // SIM_SEED / SIM_STEPS from the shell reach the test as bindings.
      miniflare: { bindings: { SIM_SEED: process.env.SIM_SEED ?? '', SIM_STEPS: process.env.SIM_STEPS ?? '' } },
    }),
  ],
  test: { name: 'e2e', testTimeout: 60_000, silent: false },
});
