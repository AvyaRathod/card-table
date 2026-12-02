import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=0 turns off the self-signed cert (used by the e2e script; localhost is already a secure context).
const https = process.env.HTTPS !== '0';

// Emits sw.js that precaches every built file, so the page reloads with no network.
function serviceWorker() {
  return {
    name: 'spike-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', ...Object.keys(bundle).map((f) => `./${f}`), './manifest.webmanifest'];
      const version = Date.now();
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const C='spike-${version}',F=${JSON.stringify(files)};
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)))});
`,
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [...(https ? [basicSsl()] : []), serviceWorker()],
});
