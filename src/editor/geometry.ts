import type { SlideElement } from '../model/types';
import { aabb, rotatePt, type Box, type Pt } from '../model/util';

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const HANDLE_DIR: Record<Handle, [number, number]> = {
  nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0],
};

export interface RBox { x: number; y: number; w: number; h: number; rot: number }

/**
 * Resize a rotated box by dragging handle `hd` to slide point `p`.
 * The opposite edge/corner stays fixed in slide space (or the center with `fromCenter`).
 */
export function resizeBox(b: RBox, hd: Handle, p: Pt, opts: { keepAspect?: boolean; fromCenter?: boolean; min?: number } = {}): RBox {
  const [hx, hy] = HANDLE_DIR[hd];
  const min = opts.min ?? 4;
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const q = rotatePt(p, c, -b.rot); // pointer in the box's local (unrotated) frame
  const lx = q.x - c.x, ly = q.y - c.y;
  let w = b.w, h = b.h;
  if (opts.fromCenter) {
    if (hx) w = Math.max(min, 2 * Math.abs(lx));
    if (hy) h = Math.max(min, 2 * Math.abs(ly));
  } else {
    const ax = -hx * b.w / 2, ay = -hy * b.h / 2;
    if (hx) w = Math.max(min, hx * (lx - ax));
    if (hy) h = Math.max(min, hy * (ly - ay));
  }
  if (opts.keepAspect && b.w > 0 && b.h > 0) {
    const ar = b.w / b.h;
    if (hx && hy) {
      // dominant axis by relative change
      if (w / b.w > h / b.h) h = w / ar; else w = h * ar;
    } else if (hx) h = w / ar;
    else if (hy) w = h * ar;
  }
  let cl: Pt;
  if (opts.fromCenter) cl = { x: 0, y: 0 };
  else {
    const ax = -hx * b.w / 2, ay = -hy * b.h / 2;
    cl = {
      x: hx ? ax + hx * w / 2 : 0,
      y: hy ? ay + hy * h / 2 : 0,
    };
    // edge handles with keepAspect grow symmetrically on the other axis
  }
  const wc = rotatePt({ x: c.x + cl.x, y: c.y + cl.y }, c, b.rot);
  return { x: wc.x - w / 2, y: wc.y - h / 2, w, h, rot: b.rot };
}

// ---------------- Snapping ----------------

export interface Guide { axis: 'x' | 'y'; pos: number; from: number; to: number }

export interface SnapTargets { xs: { v: number; lo: number; hi: number }[]; ys: { v: number; lo: number; hi: number }[] }

export function snapTargets(els: SlideElement[], exclude: Set<string>, W: number, H: number): SnapTargets {
  const xs: SnapTargets['xs'] = [
    { v: 0, lo: 0, hi: H }, { v: W / 2, lo: 0, hi: H }, { v: W, lo: 0, hi: H },
  ];
  const ys: SnapTargets['ys'] = [
    { v: 0, lo: 0, hi: W }, { v: H / 2, lo: 0, hi: W }, { v: H, lo: 0, hi: W },
  ];
  for (const e of els) {
    if (exclude.has(e.id) || e.hidden) continue;
    const b = aabb(e);
    for (const v of [b.x, b.x + b.w / 2, b.x + b.w]) xs.push({ v, lo: b.y, hi: b.y + b.h });
    for (const v of [b.y, b.y + b.h / 2, b.y + b.h]) ys.push({ v, lo: b.x, hi: b.x + b.w });
  }
  return { xs, ys };
}

/** Snap a moving box; returns offset to apply and guides to draw. */
export function snapMove(b: Box, t: SnapTargets, threshold: number): { dx: number; dy: number; guides: Guide[] } {
  const myX = [b.x, b.x + b.w / 2, b.x + b.w];
  const myY = [b.y, b.y + b.h / 2, b.y + b.h];
  let bestX: { d: number; v: number } | null = null, bestY: { d: number; v: number } | null = null;
  for (const m of myX) for (const c of t.xs) { const d = c.v - m; if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, v: c.v }; }
  for (const m of myY) for (const c of t.ys) { const d = c.v - m; if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, v: c.v }; }
  const dx = bestX?.d ?? 0, dy = bestY?.d ?? 0;
  const nb = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
  return { dx, dy, guides: guidesFor(nb, t, 0.5) };
}

/** All guides currently aligned (within eps) for a box. */
export function guidesFor(b: Box, t: SnapTargets, eps = 0.5): Guide[] {
  const out: Guide[] = [];
  const myX = [b.x, b.x + b.w / 2, b.x + b.w];
  const myY = [b.y, b.y + b.h / 2, b.y + b.h];
  for (const m of myX) {
    const hits = t.xs.filter((c) => Math.abs(c.v - m) <= eps);
    if (hits.length) {
      const lo = Math.min(b.y, ...hits.map((h) => h.lo)), hi = Math.max(b.y + b.h, ...hits.map((h) => h.hi));
      out.push({ axis: 'x', pos: m, from: lo, to: hi });
    }
  }
  for (const m of myY) {
    const hits = t.ys.filter((c) => Math.abs(c.v - m) <= eps);
    if (hits.length) {
      const lo = Math.min(b.x, ...hits.map((h) => h.lo)), hi = Math.max(b.x + b.w, ...hits.map((h) => h.hi));
      out.push({ axis: 'y', pos: m, from: lo, to: hi });
    }
  }
  return out;
}

/** Snap a single coordinate (used for resize edges). */
export function snapValue(v: number, cands: { v: number }[], threshold: number): number | null {
  let best: number | null = null, bd = threshold + 1;
  for (const c of cands) { const d = Math.abs(c.v - v); if (d <= threshold && d < bd) { bd = d; best = c.v; } }
  return best;
}
