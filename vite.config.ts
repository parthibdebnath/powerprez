import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudDevPlugin } from './devtools/cloudDevPlugin';

export default defineConfig(({ command }) => ({
  // BASE_PATH lets the same build run under a subpath (e.g. /powerprez/ on GitHub Pages).
  base: process.env.BASE_PATH || '/',
  // In `npm run dev`, /api/cloud runs locally against .cloud-dev/ (site password: "dev").
  plugins: [react(), ...(command === 'serve' ? [cloudDevPlugin({ dir: '.cloud-dev', publishPassword: process.env.DEV_CLOUD_PASSWORD || 'dev', delayMs: Number(process.env.DEV_CLOUD_DELAY || 0) })] : [])],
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
