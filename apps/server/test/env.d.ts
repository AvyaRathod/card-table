declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../src/room').Room>;
    NEARBY: DurableObjectNamespace<import('../src/nearby').Nearby>;
    CARDS: DurableObjectNamespace<import('../src/cards').Cards>;
    HYPERDRIVE: Hyperdrive;
    SUPABASE_URL?: string;
    SUPABASE_JWKS?: string;
    /** Private JWK the tests sign admin tokens with (vitest.config.ts). */
    TEST_AUTH_KEY: string;
  }
}
