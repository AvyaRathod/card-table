declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import('../../apps/server/src/room').Room>;
    SIM_SEED: string;
    SIM_STEPS: string;
  }
}
// apps/web/src/net/ws.ts is typed for the DOM: it guards on `window`/`document` (absent here) and clears possibly-undefined timers.
declare var window: EventTarget | undefined;
declare var document: EventTarget & { visibilityState: string };
declare function clearTimeout(id: number | undefined): void;
