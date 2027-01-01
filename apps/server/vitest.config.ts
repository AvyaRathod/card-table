import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// The database is the local Supabase one (`supabase db start`), wired in by wrangler.jsonc's localConnectionString.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          LOYALTY_TEST_CODES: '1',
          TWILIO_VERIFY_URL: 'https://verify.test/v2/Services/VA1',
          TWILIO_API_KEY: 'SKtest',
          TWILIO_API_SECRET: 'secret',
        },
      },
    }),
  ],
  test: { name: 'server', setupFiles: ['./test/setup.ts'], fileParallelism: false },
}));
