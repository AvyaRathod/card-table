/// <reference lib="webworker" />
// Service worker source; `serwist build` bundles it to out/sw.js and fills __SW_MANIFEST. Excluded from the app tsconfig (webworker vs DOM libs).
import { defaultCache } from '@serwist/next/worker';
import { type PrecacheEntry, Serwist } from 'serwist';

declare const self: ServiceWorkerGlobalScope & { __SW_MANIFEST: (PrecacheEntry | string)[] | undefined };

new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // Every page is static and reads its query (?t=klondike, #CODE) in the browser: /play?t=… is the precached /play, offline too.
  precacheOptions: { ignoreURLParametersMatching: [/.*/] },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
}).addEventListeners();
