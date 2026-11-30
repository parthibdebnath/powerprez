import { useSyncExternalStore } from 'react';

// Minimal history router (no dependency).

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);

// Base path the app is served under ('' at the domain root, '/powerprez' on GitHub Pages).
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** App-relative path ('/edit/x') to a real URL path under the deploy base. */
export function appUrl(path: string): string { return BASE + path; }

function stripBase(p: string): string {
  return BASE && (p === BASE || p.startsWith(BASE + '/')) ? p.slice(BASE.length) || '/' : p;
}

export function navigate(path: string, replace = false) {
  if (replace) history.replaceState(null, '', appUrl(path));
  else history.pushState(null, '', appUrl(path));
  notify();
}

export function useLocation(): string {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => stripBase(location.pathname) + location.search);
}

export type Route =
  | { name: 'home' }
  | { name: 'edit'; id: string }
  | { name: 'play'; id: string; slide: number }
  | { name: 'presenter'; id: string; slide: number }
  | { name: 'public'; id: string }
  | { name: 'test' };

export function parseRoute(loc: string): Route {
  const u = new URL(loc, location.origin);
  const p = u.pathname.split('/').filter(Boolean);
  const slide = Number(u.searchParams.get('slide') || 0);
  if (p[0] === 'edit' && p[1]) return { name: 'edit', id: p[1] };
  if (p[0] === 'play' && p[1]) return { name: 'play', id: p[1], slide };
  if (p[0] === 'presenter' && p[1]) return { name: 'presenter', id: p[1], slide };
  if (p[0] === 'p' && p[1]) return { name: 'public', id: p[1] };
  if (p[0] === '__test') return { name: 'test' };
  return { name: 'home' };
}
