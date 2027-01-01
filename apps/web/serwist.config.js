// Run after `next build` by `serwist build`: injects the precache manifest (static assets + prerendered pages) into out/sw.js.
import { createRequire } from 'node:module';
import { serwist } from '@serwist/next/config';

// Resolve bare imports with Node, so a stray Yarn PnP manifest (.pnp.cjs) in a parent folder can't hijack esbuild's resolution.
const nodeResolve = {
  name: 'node-resolve',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => ({ path: createRequire(`${args.resolveDir}/`).resolve(args.path) }));
  },
};

export default serwist({ swSrc: 'src/sw.ts', swDest: 'out/sw.js', globIgnores: ['public/og/**', 'public/_headers', '.next/server/app/{about,venues}.html'], esbuildOptions: { plugins: [nodeResolve] } });
