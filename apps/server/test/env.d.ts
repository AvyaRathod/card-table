declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../src/room').Room>;
    NEARBY: DurableObjectNamespace<import('../src/nearby').Nearby>;
    CARDS: DurableObjectNamespace<import('../src/cards').Cards>;
    CHALLENGE: DurableObjectNamespace<import('../src/challenge').Challenge>;
    FLOOR: DurableObjectNamespace<import('../src/floor').Floor>;
    HYPERDRIVE: Hyperdrive;
    TWILIO_VERIFY_URL?: string;
  }
}
