import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudDevPlugin } from './devtools/cloudDevPlugin';
import type { Plugin } from 'vite';

/** Lists every JS/CSS file (and the test deck's clip) of the build in precache.json, so the service worker can store the whole
 *  app as soon as it installs (not just the screens visited so far) and keep working offline. */
const precacheList = (): Plugin => ({
  name: 'precache-list',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => /\.(js|css|webm)$/.test(f)).sort();
    this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
  },
});

export default defineConfig(({ command }) => ({
  // BASE_PATH lets the same build run under a subpath (e.g. /powerprez/ on GitHub Pages).
  base: process.env.BASE_PATH || '/',
  // In `npm run dev`, /api/cloud runs locally against .cloud-dev/ (site password: "dev").
  // a new id per build: the service worker is registered under it, so each deploy re-runs its install
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  plugins: [react(), precacheList(), ...(command === 'serve' ? [cloudDevPlugin({ dir: '.cloud-dev', publishPassword: process.env.DEV_CLOUD_PASSWORD || 'dev', delayMs: Number(process.env.DEV_CLOUD_DELAY || 0) })] : [])],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: { react: ['react', 'react-dom'] },
      },
    },
  },
}));
