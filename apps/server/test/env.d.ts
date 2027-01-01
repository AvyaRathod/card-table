declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../src/room').Room>;
    NEARBY: DurableObjectNamespace<import('../src/nearby').Nearby>;
    CARDS: DurableObjectNamespace<import('../src/cards').Cards>;
    CHALLENGE: DurableObjectNamespace<import('../src/challenge').Challenge>;
    FLOOR: DurableObjectNamespace<import('../src/floor').Floor>;
    HYPERDRIVE: Hyperdrive;
    NEON_AUTH_URL?: string;
    NEON_AUTH_JWKS?: string;
    /** Private JWK the tests sign admin tokens with (vitest.config.ts). */
    TEST_AUTH_KEY: string;
  }
}
