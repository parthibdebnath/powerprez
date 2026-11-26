import type { Fill, GradientStop, Shadow, SlideElement, Theme, Stroke } from '../model/types';
import { lerp, mixColor, resolveColor, withAlpha, parseColor } from '../model/util';
import { shapePath } from '../model/shapes';
import type { ShapeKind } from '../model/types';

export const lerpAngle = (a: number, b: number, t: number) => {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
};

export interface BoxState { x: number; y: number; w: number; h: number; rot: number; opacity: number; sx: number; sy: number }

export function boxOf(e: SlideElement): BoxState {
  return { x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot || 0, opacity: e.opacity ?? 1, sx: e.flipH ? -1 : 1, sy: e.flipV ? -1 : 1 };
}

export function lerpBox(a: BoxState, b: BoxState, t: number): BoxState {
  return {
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t),
    rot: lerpAngle(a.rot, b.rot, t), opacity: lerp(a.opacity, b.opacity, t),
    sx: lerp(a.sx, b.sx, t), sy: lerp(a.sy, b.sy, t),
  };
}

/** CSS transform placing a w×h box (origin 0,0) at state s, with rotation about the center. */
export function boxTransform(s: BoxState): string {
  let t = `translate(${s.x}px,${s.y}px)`;
  if (s.rot || s.sx !== 1 || s.sy !== 1) {
    t += ` translate(${s.w / 2}px,${s.h / 2}px)`;
    if (s.rot) t += ` rotate(${s.rot}deg)`;
    if (s.sx !== 1 || s.sy !== 1) t += ` scale(${Math.abs(s.sx) < 0.001 ? 0.001 : s.sx},${Math.abs(s.sy) < 0.001 ? 0.001 : s.sy})`;
    t += ` translate(${-s.w / 2}px,${-s.h / 2}px)`;
  }
  return t;
}

// ---------------- Fills ----------------

export interface PaintState {
  kind: 'none' | 'solid' | 'linear' | 'radial';
  color: string;          // solid
  angle: number;
  stops: GradientStop[];  // resolved colors
}

export function paintOf(f: Fill | null | undefined, theme: Theme): PaintState | null {
  if (!f || f.type === 'none') return { kind: 'none', color: 'rgba(0,0,0,0)', angle: 180, stops: [] };
  if (f.type === 'solid') return { kind: 'solid', color: resolveColor(f.color, theme), angle: 180, stops: [] };
  if (f.type === 'gradient') {
    return {
      kind: f.kind, color: '', angle: f.angle,
      stops: [...f.stops].sort((a, b) => a.offset - b.offset).map((s) => ({ offset: s.offset, color: resolveColor(s.color, theme) })),
    };
  }
  return null; // image fills can't interpolate
}

function sampleStops(stops: GradientStop[], o: number): string {
  if (!stops.length) return 'rgba(0,0,0,0)';
  if (o <= stops[0].offset) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (o <= stops[i].offset) {
      const a = stops[i - 1], b = stops[i];
      return mixColor(a.color, b.color, (o - a.offset) / Math.max(1e-6, b.offset - a.offset));
    }
  }
  return stops[stops.length - 1].color;
}

/** Can a and b be interpolated (otherwise cross-fade)? */
export function paintsCompatible(a: PaintState | null, b: PaintState | null): boolean {
  if (!a || !b) return false;
  const g = (p: PaintState) => p.kind === 'linear' || p.kind === 'radial';
  if (g(a) && g(b)) return a.kind === b.kind;
  return true;
}

/** Normalize two compatible paints so they have the same structure. */
export function alignPaints(a: PaintState, b: PaintState): [PaintState, PaintState] {
  // none <-> X: none becomes transparent version of X's color(s)
  const asGrad = (p: PaintState, like: PaintState): PaintState => {
    if (p.kind === 'linear' || p.kind === 'radial') return p;
    const c = p.kind === 'none' ? null : p.color;
    return {
      kind: like.kind, color: '', angle: like.angle,
      stops: like.stops.map((s) => ({ offset: s.offset, color: c ?? withAlpha(s.color, 0) })),
    };
  };
  if (a.kind === 'none' && b.kind === 'none') return [a, b];
  if ((a.kind === 'solid' || a.kind === 'none') && (b.kind === 'solid' || b.kind === 'none')) {
    const ac = a.kind === 'none' ? withAlpha(b.color, 0) : a.color;
    const bc = b.kind === 'none' ? withAlpha(a.color, 0) : b.color;
    return [{ ...a, kind: 'solid', color: ac }, { ...b, kind: 'solid', color: bc }];
  }
  const ga = asGrad(a, b), gb = asGrad(b, a);
  const offs = Array.from(new Set([...ga.stops.map((s) => s.offset), ...gb.stops.map((s) => s.offset)])).sort((x, y) => x - y);
  return [
    { ...ga, stops: offs.map((o) => ({ offset: o, color: sampleStops(ga.stops, o) })) },
    { ...gb, stops: offs.map((o) => ({ offset: o, color: sampleStops(gb.stops, o) })) },
  ];
}

export function lerpPaint(a: PaintState, b: PaintState, t: number): PaintState {
  if (a.kind === 'solid') return { ...a, color: mixColor(a.color, b.color, t) };
  if (a.kind === 'none') return a;
  return {
    kind: a.kind, color: '', angle: lerpAngle(a.angle, b.angle, t),
    stops: a.stops.map((s, i) => ({ offset: lerp(s.offset, b.stops[i].offset, t), color: mixColor(s.color, b.stops[i].color, t) })),
  };
}

// ---------------- Strokes / shadows ----------------

export interface StrokeState { color: string; width: number; dash: Stroke['dash'] }

export function strokeOf(s: Stroke | null | undefined, theme: Theme, other?: Stroke | null): StrokeState {
  if (!s || s.width <= 0) {
    const oc = other ? resolveColor(other.color, theme) : '#000';
    return { color: withAlpha(oc, 0), width: other?.width ?? 0, dash: other?.dash ?? 'solid' };
  }
  return { color: resolveColor(s.color, theme), width: s.width, dash: s.dash };
}

export function lerpStroke(a: StrokeState, b: StrokeState, t: number): StrokeState {
  return { color: mixColor(a.color, b.color, t), width: lerp(a.width, b.width, t), dash: t < 0.5 ? a.dash : b.dash };
}

export interface ShadowState { color: string; blur: number; x: number; y: number }

export function shadowOf(s: Shadow | null | undefined, theme: Theme, other?: Shadow | null): ShadowState | null {
  if (!s && !other) return null;
  if (!s) { const o = other!; return { color: withAlpha(resolveColor(o.color, theme), 0), blur: o.blur, x: o.x, y: o.y }; }
  return { color: resolveColor(s.color, theme), blur: s.blur, x: s.x, y: s.y };
}

export function lerpShadow(a: ShadowState | null, b: ShadowState | null, t: number): ShadowState | null {
  if (!a || !b) return a || b;
  return { color: mixColor(a.color, b.color, t), blur: lerp(a.blur, b.blur, t), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export const shadowCssFilter = (s: ShadowState | null) =>
  s && parseColor(s.color)[3] > 0.003 ? `drop-shadow(${s.x}px ${s.y}px ${s.blur / 2}px ${s.color})` : 'none';

// ---------------- Geometry morph between different shape kinds ----------------

const N = 96;

// Pure-JS path flattening (all our generated paths use absolute M/L/H/V/C/Q/A/Z).
// ~100× faster than SVGPathElement.getPointAtLength and needs no DOM.
type P2 = [number, number];

function arcToPoints(x0: number, y0: number, rx: number, ry: number, phiDeg: number, large: number, sweep: number, x: number, y: number, out: P2[]) {
  if (!rx || !ry) { out.push([x, y]); return; }
  const phi = (phiDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (co * rx * y1) / ry, cy1 = (-co * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (x0 + x) / 2, cy = sin * cx1 + cos * cy1 + (y0 + y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const steps = Math.max(4, Math.ceil((Math.abs(dt) / (2 * Math.PI)) * 64));
  for (let i = 1; i <= steps; i++) {
    const t = t1 + (dt * i) / steps;
    const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
}

/** Flatten a path into polylines (one per subpath). */
export function flattenPath(d: string): P2[][] {
  const tok = d.match(/[MLHVCQAZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  const polys: P2[][] = [];
  let cur: P2[] = [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = 'M';
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) cmd = tok[i++].toUpperCase();
    switch (cmd) {
      case 'M': x = num(); y = num(); if (cur.length) polys.push(cur); cur = [[x, y]]; sx = x; sy = y; cmd = 'L'; break;
      case 'L': x = num(); y = num(); cur.push([x, y]); break;
      case 'H': x = num(); cur.push([x, y]); break;
      case 'V': y = num(); cur.push([x, y]); break;
      case 'C': {
        const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
        for (let k = 1; k <= 20; k++) {
          const t = k / 20, mt = 1 - t;
          cur.push([mt * mt * mt * x + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3, mt * mt * mt * y + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3]);
        }
        x = x3; y = y3; break;
      }
      case 'Q': {
        const x1 = num(), y1 = num(), x2 = num(), y2 = num();
        for (let k = 1; k <= 14; k++) { const t = k / 14, mt = 1 - t; cur.push([mt * mt * x + 2 * mt * t * x1 + t * t * x2, mt * mt * y + 2 * mt * t * y1 + t * t * y2]); }
        x = x2; y = y2; break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), la = num(), sw = num(), ex = num(), ey = num();
        arcToPoints(x, y, rx, ry, rot, la, sw, ex, ey, cur);
        x = ex; y = ey; break;
      }
      case 'Z': cur.push([sx, sy]); x = sx; y = sy; polys.push(cur); cur = []; break;
      default: i++;
    }
  }
  if (cur.length) polys.push(cur);
  return polys;
}

function resample(poly: P2[], n: number): P2[] {
  const L: number[] = [0];
  for (let i = 1; i < poly.length; i++) L.push(L[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = L[L.length - 1];
  if (!total) return Array.from({ length: n }, () => [poly[0][0], poly[0][1]]);
  const out: P2[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const target = (k / n) * total;
    while (j < L.length - 1 && L[j] < target) j++;
    const seg = L[j] - L[j - 1] || 1, t = (target - L[j - 1]) / seg;
    out.push([poly[j - 1][0] + (poly[j][0] - poly[j - 1][0]) * t, poly[j - 1][1] + (poly[j][1] - poly[j - 1][1]) * t]);
  }
  return out;
}

const sampleCache = new Map<string, [number, number][] | null>();

/** Sample a single-contour shape outline into N points normalized to the unit box. Returns null for multi-contour shapes. */
export function sampleShape(kind: ShapeKind, w: number, h: number, adj: number): [number, number][] | null {
  // Normalize at the true aspect ratio so corner radii etc. are right.
  const key = `${kind}|${Math.round(w)}|${Math.round(h)}|${adj.toFixed(3)}`;
  if (sampleCache.has(key)) return sampleCache.get(key)!;
  const polys = flattenPath(shapePath(kind, w, h, adj));
  let res: [number, number][] | null = null;
  if (polys.length === 1 && polys[0].length > 2) {
    const pts = resample(polys[0], N).map(([x, y]) => [x / w, y / h] as [number, number]);
    // Normalize winding to clockwise (positive area in screen coords)
    let area = 0;
    for (let i = 0; i < N; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % N]; area += x1 * y2 - x2 * y1; }
    if (area < 0) pts.reverse();
    res = pts;
  }
  if (sampleCache.size > 500) sampleCache.clear();
  sampleCache.set(key, res);
  return res;
}

/** Rotate b's samples so they best align with a (minimal total squared distance). */
export function alignSamples(a: [number, number][], b: [number, number][]): [number, number][] {
  let best = 0, bestCost = Infinity;
  for (let off = 0; off < N; off += 2) {
    let c = 0;
    for (let i = 0; i < N; i += 4) {
      const p = a[i], q = b[(i + off) % N];
      c += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      if (c > bestCost) break;
    }
    if (c < bestCost) { bestCost = c; best = off; }
  }
  return b.map((_, i) => b[(i + best) % N]);
}

export function samplesPath(a: [number, number][], b: [number, number][], t: number, w: number, h: number): string {
  // Hot path (runs per frame per morphing shape): integer-ish math + array join beats toFixed.
  const parts: string[] = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i];
    const x = Math.round((p[0] + (q[0] - p[0]) * t) * w * 10) / 10;
    const y = Math.round((p[1] + (q[1] - p[1]) * t) * h * 10) / 10;
    parts[i] = (i ? 'L' : 'M') + x + ' ' + y;
  }
  return parts.join('') + 'Z';
}
