import { defineConfig } from 'vitest/config';

// Each package/app is its own Vitest project; a folder may add its own vitest.config.ts (e.g. jsdom for apps/web).
export default defineConfig({
  test: { projects: ['packages/*', 'apps/*', 'e2e'] },
});
