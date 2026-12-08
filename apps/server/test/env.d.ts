declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../src/room').Room>;
    NEARBY: DurableObjectNamespace<import('../src/nearby').Nearby>;
    CARDS: DurableObjectNamespace<import('../src/cards').Cards>;
    DB: D1Database;
    ACCESS_TEAM_DOMAIN?: string;
    ACCESS_AUD?: string;
    ADMIN_EMAILS?: string;
    ACCESS_JWKS?: string;
    /** Private JWK the tests sign admin tokens with (vitest.config.ts). */
    TEST_ACCESS_KEY: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
