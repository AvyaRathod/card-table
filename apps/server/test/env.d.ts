declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../src/room').Room>;
    NEARBY: DurableObjectNamespace<import('../src/nearby').Nearby>;
    CARDS: DurableObjectNamespace<import('../src/cards').Cards>;
    ADMIN_KEY?: string;
  }
}
