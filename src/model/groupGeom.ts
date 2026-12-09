import type { SlideElement, GroupElement } from './types';
import { rotatePt, aabb } from './util';

// Coordinate mapping between a group's local space and its parent's space.
// A group renders as: box (x,y,w,h) rotated/flipped about its center; children
// live in a cw×ch local space scaled by (w/cw, h/ch).

export interface RB { x: number; y: number; w: number; h: number; rot: number }

/** A group's scale per axis. Flat groups (a row of lines has no height) aren't scaled on that axis. */
export const scaleOf = (g: GroupElement) => [g.w && g.cw ? g.w / g.cw : 1, g.h && g.ch ? g.h / g.ch : 1] as const;
const mirrored = (g: GroupElement) => !!g.flipH !== !!g.flipV;

/** Child box (group-local) → box in the group's parent space. */
export function toParent(b: RB, g: GroupElement): RB {
  const [sx, sy] = scaleOf(g);
  let cx = (b.x + b.w / 2) * sx - g.w / 2, cy = (b.y + b.h / 2) * sy - g.h / 2;
  if (g.flipH) cx = -cx;
  if (g.flipV) cy = -cy;
  const p = rotatePt({ x: cx, y: cy }, { x: 0, y: 0 }, g.rot || 0);
  const w = b.w * sx, h = b.h * sy;
  const c = { x: g.x + g.w / 2 + p.x, y: g.y + g.h / 2 + p.y };
  return { x: c.x - w / 2, y: c.y - h / 2, w, h, rot: (mirrored(g) ? -b.rot : b.rot) + (g.rot || 0) };
}

/** Box in the group's parent space → group-local box. */
export function fromParent(B: RB, g: GroupElement): RB {
  const [sx, sy] = scaleOf(g);
  const p = rotatePt({ x: B.x + B.w / 2 - (g.x + g.w / 2), y: B.y + B.h / 2 - (g.y + g.h / 2) }, { x: 0, y: 0 }, -(g.rot || 0));
  let cx = p.x, cy = p.y;
  if (g.flipH) cx = -cx;
  if (g.flipV) cy = -cy;
  const w = B.w / sx, h = B.h / sy;
  const lc = { x: (cx + g.w / 2) / sx, y: (cy + g.h / 2) / sy };
  const r = B.rot - (g.rot || 0);
  return { x: lc.x - w / 2, y: lc.y - h / 2, w, h, rot: mirrored(g) ? -r : r };
}

/** Ancestor groups of `id`, outermost first (empty for top-level); null if not found. */
export function pathTo(els: readonly SlideElement[], id: string): GroupElement[] | null {
  for (const e of els) {
    if (e.id === id) return [];
    if (e.type === 'group') {
      const sub = pathTo(e.children, id);
      if (sub) return [e, ...sub];
    }
  }
  return null;
}

export function findDeep(els: readonly SlideElement[], id: string): SlideElement | undefined {
  for (const e of els) {
    if (e.id === id) return e;
    if (e.type === 'group') { const f = findDeep(e.children, id); if (f) return f; }
  }
  return undefined;
}

/** Element box in slide space. */
export function worldBox(els: readonly SlideElement[], id: string): RB | null {
  const chain = pathTo(els, id);
  const el = findDeep(els, id);
  if (!chain || !el) return null;
  let b: RB = { x: el.x, y: el.y, w: el.w, h: el.h, rot: el.rot || 0 };
  for (let i = chain.length - 1; i >= 0; i--) b = toParent(b, chain[i]);
  return b;
}

/** Copy of an element with its geometry expressed in slide space (for overlays, editors, clipboard). */
export function worldify<T extends SlideElement>(els: readonly SlideElement[], el: T): T {
  const b = worldBox(els, el.id);
  return b ? { ...el, x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot } : el;
}

/** Set an element's geometry from a slide-space box (works at any depth). Mutates (immer draft). */
export function setWorldBox(els: SlideElement[], id: string, B: RB) {
  const chain = pathTo(els, id);
  const el = findDeep(els, id);
  if (!chain || !el) return;
  let b = B;
  for (const g of chain) b = fromParent(b, g);
  el.x = b.x; el.y = b.y; el.w = Math.max(0, b.w); el.h = Math.max(0, b.h);
  el.rot = (((b.rot % 360) + 360) % 360);
}

/** All ids in a subtree. */
export function collectIds(els: readonly SlideElement[], out = new Set<string>()): Set<string> {
  for (const e of els) { out.add(e.id); if (e.type === 'group') collectIds(e.children, out); }
  return out;
}

/** Bake any pending group scale (w≠cw) into children so local space is 1:1. Mutates. */
export function bakeScale(g: GroupElement) {
  const [sx, sy] = scaleOf(g);
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) { g.cw = g.w; g.ch = g.h; return; }
  const scaleEl = (k: SlideElement) => {
    k.x *= sx; k.y *= sy; k.w *= sx; k.h *= sy;
    if (k.type === 'group') { k.cw *= sx; k.ch *= sy; k.children.forEach(scaleEl); }
  };
  g.children.forEach(scaleEl);
  g.cw = g.w; g.ch = g.h;
}

/**
 * Shrink/grow a group's box to tightly fit its children while keeping every
 * child exactly where it is on the slide. Mutates; no-op if already tight.
 */
export function fitGroup(g: GroupElement) {
  if (!g.children.length) return;
  bakeScale(g);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const c of g.children) {
    const b = aabb(c);
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  const eps = 0.01;
  if (Math.abs(x1) < eps && Math.abs(y1) < eps && Math.abs(x2 - g.w) < eps && Math.abs(y2 - g.h) < eps) return;
  const nw = Math.max(1, x2 - x1), nh = Math.max(1, y2 - y1);
  // center shift in local space → parent space
  let dx = x1 + nw / 2 - g.w / 2, dy = y1 + nh / 2 - g.h / 2;
  if (g.flipH) dx = -dx;
  if (g.flipV) dy = -dy;
  const d = rotatePt({ x: dx, y: dy }, { x: 0, y: 0 }, g.rot || 0);
  const ncx = g.x + g.w / 2 + d.x, ncy = g.y + g.h / 2 + d.y;
  for (const c of g.children) { c.x -= x1; c.y -= y1; }
  g.x = ncx - nw / 2; g.y = ncy - nh / 2; g.w = nw; g.h = nh; g.cw = nw; g.ch = nh;
}

/** The element list that contains `id` (top-level array or a group's children). */
export function containerOf(els: SlideElement[], id: string): SlideElement[] | null {
  for (const e of els) {
    if (e.id === id) return els;
    if (e.type === 'group') { const c = containerOf(e.children, id); if (c) return c; }
  }
  return null;
}
