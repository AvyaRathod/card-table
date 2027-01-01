import { generateKeyPairSync } from 'node:crypto';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// A stand-in for Neon Auth: tests sign tokens with this key; the worker trusts only its public half.
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const kid = 'test-key';

// The database is the local Supabase one (`supabase db start`), wired in by wrangler.jsonc's localConnectionString.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          NEON_AUTH_URL: 'https://auth.test/neondb/auth',
          NEON_AUTH_JWKS: JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'EdDSA', use: 'sig' }] }),
          LOYALTY_TEST_CODES: '1',
          TEST_AUTH_KEY: JSON.stringify({ ...privateKey.export({ format: 'jwk' }), kid, alg: 'EdDSA' }),
        },
      },
    }),
  ],
  test: { name: 'server', setupFiles: ['./test/setup.ts'], fileParallelism: false },
}));
