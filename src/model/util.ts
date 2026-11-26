import type { Theme, ThemeColorKey } from './types';

const ALPHA = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function uid(len = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[bytes[i] % 62];
  return s;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const round = (v: number, p = 2) => Math.round(v * 10 ** p) / 10 ** p;

// ---------------- Colors ----------------

export type RGBA = [number, number, number, number];

const THEME_KEYS = new Set<ThemeColorKey>(['bg', 'bg2', 'text', 'text2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']);

export function isThemeRef(c: string | undefined | null): boolean {
  return !!c && c[0] === '@';
}

/** Resolve "@accent1" (optionally "@accent1/50" for 50% alpha) against a theme. */
export function resolveColor(c: string | undefined | null, theme: Theme): string {
  if (!c) return 'transparent';
  if (c[0] !== '@') return c;
  const [key, alpha] = c.slice(1).split('/');
  const base = THEME_KEYS.has(key as ThemeColorKey) ? theme.colors[key as ThemeColorKey] : '#000';
  if (!alpha) return base;
  const rgba = parseColor(base);
  return rgbaToCss([rgba[0], rgba[1], rgba[2], rgba[3] * (Number(alpha) / 100)]);
}

export function resolveFont(f: string | undefined, theme: Theme): string {
  if (!f) return fontStack(theme.fonts.body);
  if (f === '@heading') return fontStack(theme.fonts.heading);
  if (f === '@body') return fontStack(theme.fonts.body);
  return fontStack(f);
}

export function fontStack(name: string): string {
  const generic = /mono/i.test(name) ? 'ui-monospace, monospace' : /serif|playfair|lora|fraunces|merriweather|georgia|times/i.test(name) && !/sans/i.test(name) ? 'Georgia, serif' : 'system-ui, sans-serif';
  return `"${name}", ${generic}`;
}

const colorCache = new Map<string, RGBA>();
let ctx: CanvasRenderingContext2D | null = null;

export function parseColor(c: string): RGBA {
  const hit = colorCache.get(c);
  if (hit) return hit;
  let out: RGBA = [0, 0, 0, 1];
  const s = c.trim();
  if (s === 'transparent' || s === 'none' || s === '') out = [0, 0, 0, 0];
  else if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h.slice(0, 6), 16);
    out = [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  } else {
    const m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      out = [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 ? p[3] : 1];
    } else if (typeof document !== 'undefined') {
      // Named / other syntaxes: let the browser normalize.
      ctx ||= document.createElement('canvas').getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000';
        ctx.fillStyle = s;
        const norm = String(ctx.fillStyle);
        if (norm !== s) out = parseColor(norm);
      }
    }
  }
  if (colorCache.size > 4000) colorCache.clear();
  colorCache.set(c, out);
  return out;
}

export function rgbaToCss([r, g, b, a]: RGBA): string {
  return a >= 1 ? `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})` : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${round(a, 3)})`;
}

export function toHex(c: string): string {
  const [r, g, b] = parseColor(c);
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function alphaOf(c: string): number {
  return parseColor(c)[3];
}

export function withAlpha(c: string, a: number): string {
  const [r, g, b] = parseColor(c);
  return rgbaToCss([r, g, b, a]);
}

// Interpolate in linear-light RGB with premultiplied alpha — avoids the muddy
// midpoints of naive sRGB lerp and the "flash of black" when fading from transparent.
const toLin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toSrgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function mixColor(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const A = parseColor(a), B = parseColor(b);
  const aa = A[3], ba = B[3];
  const alpha = lerp(aa, ba, t);
  if (alpha <= 0.0001) return 'rgba(0,0,0,0)';
  const ch = (i: number) => {
    const v = (toLin(A[i]) * aa * (1 - t) + toLin(B[i]) * ba * t) / alpha;
    return clamp(toSrgb(v), 0, 255);
  };
  return rgbaToCss([ch(0), ch(1), ch(2), alpha]);
}

export function luminance(c: string): number {
  const [r, g, b] = parseColor(c);
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

export function hexToHsv(hex: string): [number, number, number] {
  const [r0, g0, b0] = parseColor(hex);
  const r = r0 / 255, g = g0 / 255, b = b0 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

// ---------------- Geometry ----------------

export interface Box { x: number; y: number; w: number; h: number; rot?: number }
export interface Pt { x: number; y: number }

export const deg2rad = (d: number) => (d * Math.PI) / 180;

export function rotatePt(p: Pt, c: Pt, deg: number): Pt {
  const r = deg2rad(deg), cos = Math.cos(r), sin = Math.sin(r);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** Axis-aligned bounds of a (possibly rotated) box. */
export function aabb(b: Box): Box {
  if (!b.rot) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const pts = [
    { x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h },
  ].map((p) => rotatePt(p, c, b.rot!));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b0 of boxes) {
    const b = aabb(b0);
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function normAngle(d: number): number {
  d %= 360;
  return d < 0 ? d + 360 : d;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function debounce<T extends (...a: never[]) => void>(fn: T, ms: number): T & { flush(): void; cancel(): void } {
  let t: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<T> | null = null;
  const run = () => { t = null; if (lastArgs) { const a = lastArgs; lastArgs = null; fn(...a); } };
  const d = ((...args: Parameters<T>) => { lastArgs = args; if (t) clearTimeout(t); t = setTimeout(run, ms); }) as T & { flush(): void; cancel(): void };
  d.flush = () => { if (t) { clearTimeout(t); run(); } };
  d.cancel = () => { if (t) clearTimeout(t); t = null; lastArgs = null; };
  return d;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** A detached element in an inert document: parsing never runs scripts or loads images. */
let inertDoc: Document | null = null;
export function inertDiv(html: string): HTMLDivElement {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const d = inertDoc.createElement('div');
  d.innerHTML = html;
  return d;
}

export function htmlToText(html: string): string {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, '');
  const d = inertDiv('');
  d.innerHTML = html.replace(/<\/(p|div|li)>/gi, '</$1>\n').replace(/<br\s*\/?>/gi, '\n');
  return (d.textContent || '').replace(/\n+$/, '');
}

export function textToHtml(text: string): string {
  return text.split('\n').map((l) => `<p>${escapeHtml(l) || '<br>'}</p>`).join('');
}
