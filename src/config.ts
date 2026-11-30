// Deployment wiring. The app is served from two sites that back each other up:
// either one can publish (through the Vercel functions) and play any published deck.

const trim = (s: string) => s.replace(/\/+$/, '');

/** Origin of the publishing API. Empty = same origin (the Vercel deployment itself). */
export const API_ORIGIN = trim(import.meta.env.VITE_API_ORIGIN || '');

/** Public Blob store, read directly when the API can't be reached. */
export const BLOB_BASE = trim(import.meta.env.VITE_BLOB_BASE || 'https://7wo7pxymusqqtkxi.public.blob.vercel-storage.com');

/** Sites that serve the app, primary first. Every published deck can be watched on each of them. */
export const SITES = (import.meta.env.VITE_SITES || 'https://powerprez.vercel.app,https://parthibdebnath.github.io/powerprez')
  .split(',').map((s: string) => trim(s.trim())).filter(Boolean);

export const api = (path: string) => `${API_ORIGIN}${path}`;
