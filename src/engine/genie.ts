import type { Animation as Build, SlideElement } from '../model/types';

// macOS-style Genie (minimize to / restore from the Dock).
//
// The object is captured once, ahead of time, as a bitmap at the screen's real resolution
// (prepareGenie, run while the slide sits idle). During the build a canvas replaces it and the
// bitmap is redrawn every frame one device-pixel row (or column) at a time, each squeezed to the
// exact width of the funnel at that point. That gives a continuous curve with no strips or
// seams, and costs only a few hundred drawImage calls per frame (fine without a GPU).

export const isGenie = (a: Build) => (a.kind === 'entrance' && a.effect === 'genie') || (a.kind === 'exit' && a.effect === 'genieOut');

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeInOut = (x: number) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

/** Geometry of the effect in an "along / across" frame: along runs toward the Dock. */
interface Geo { len: number; wid: number; dockAlong: number; dockAcross: number; dockWidth: number; travel: number }

/**
 * For minimize progress t, a point at `along` (0 = the object's edge farthest from the Dock):
 * how far it has slid toward the Dock, and the across-range [q0, q1] its row is squeezed into.
 */
function funnel(t: number, along: number, g: Geo) {
  const curve = smooth(t / 0.45);              // the funnel forms first…
  const slide = easeInOut((t - 0.22) / 0.78);   // …while the object pours into the Dock
  const a = slide * g.travel;
  const pos = along + a;
  const f = smooth(clamp01(pos / Math.max(1, g.dockAlong))) * curve;
  return {
    a, pos,
    q0: (g.dockAcross - g.dockWidth / 2) * f,
    q1: g.wid + (g.dockAcross + g.dockWidth / 2 - g.wid) * f,
  };
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

interface Raster { canvas: HTMLCanvasElement; k: number; pad: number }
const cache = new WeakMap<HTMLElement, { key: string; p: Promise<Raster | null> }>();

/** Room around the object for its shadow, in slide px. */
const padOf = (el: SlideElement) => (el.shadow ? Math.ceil(el.shadow.blur + Math.max(Math.abs(el.shadow.x), Math.abs(el.shadow.y))) + 2 : 2);

/** Device pixels per slide pixel for this node right now. */
function pixelScale(node: HTMLElement, el: SlideElement) {
  const r = node.getBoundingClientRect();
  const css = el.w ? r.width / el.w : 1;
  return Math.max(0.25, Math.min(css * (window.devicePixelRatio || 1), 4096 / Math.max(el.w, el.h, 1)));
}

/** Objects Genie can capture: not rotated or flipped, no media, no transformed ancestors. */
function capturable(node: HTMLElement, el: SlideElement) {
  if (el.rot || el.flipH || el.flipV) return false;
  if (node.querySelector('video, audio, iframe')) return false;
  for (let p = node.parentElement; p && !p.classList.contains('slide'); p = p.parentElement) {
    const tf = getComputedStyle(p).transform;
    if (tf && tf !== 'none') return false;
  }
  return true;
}

/** Capture the object (call while idle, before the build plays). Cached per node and size. */
export function prepareGenie(node: HTMLElement, el: SlideElement): Promise<Raster | null> {
  if (!capturable(node, el)) return Promise.resolve(null);
  const k = pixelScale(node, el);
  const key = JSON.stringify([el, Math.round(k * 100)]);
  const hit = cache.get(node);
  if (hit && hit.key === key) return hit.p;
  const pad = padOf(el);
  const p = (async () => {
    // Capture a visible copy parked off the slide (same parent, so theme variables and fonts match).
    // The object itself is usually hidden while its entrance build waits, and the snapshot copies every
    // child's computed style, so capturing it directly produced a blank image: no Genie, just a pop-in.
    const copy = node.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-el');
    copy.querySelectorAll('[data-el]').forEach((n) => n.removeAttribute('data-el'));
    copy.classList.remove('genie-hidden');
    copy.setAttribute('aria-hidden', 'true');
    Object.assign(copy.style, { visibility: 'visible', opacity: '1', left: '-100000px', top: '0', transform: 'none', translate: 'none', scale: 'none', rotate: 'none', pointerEvents: 'none' });
    try {
      node.parentElement!.appendChild(copy);
      const { toCanvas } = await import('html-to-image');
      const canvas = await toCanvas(copy, {
        width: el.w + pad * 2, height: el.h + pad * 2, pixelRatio: k,
        // render the box at the capture origin, visible, without its slide placement
        // (the clone carries every computed property, including the logical insets that would
        //  otherwise win over left/top, so set those too)
        style: { left: `${pad}px`, top: `${pad}px`, insetInlineStart: `${pad}px`, insetBlockStart: `${pad}px`, insetInlineEnd: 'auto', insetBlockEnd: 'auto', transform: 'none', translate: 'none', scale: 'none', rotate: 'none', visibility: 'visible', opacity: '1', position: 'absolute', margin: '0' },
        cacheBust: false,
      });
      return { canvas, k, pad };
    } catch {
      return null;
    } finally {
      copy.remove();
    }
  })();
  cache.set(node, { key, p });
  return p;
}

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

/** Position of a node's box in its slide's coordinates (sum of offsets up to `.slide`). */
function slideOffset(node: HTMLElement) {
  let x = 0, y = 0;
  for (let n: HTMLElement | null = node; n && !n.classList.contains('slide'); n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
  return { x, y };
}

/**
 * Run a Genie build. Returns the timing animation (finish() jumps to the end), or null when the
 * object can't be captured (rotated, media...), in which case the caller uses a fallback effect.
 */
export function runGenie(node: HTMLElement, a: Build, el: SlideElement, W: number, H: number, opacity: number, delay: number, duration: number): Animation | null {
  if (!capturable(node, el)) return null;
  const raster = prepareGenie(node, el);
  const minimize = a.kind === 'exit';
  const dir = a.direction || 'down';
  const at = a.dockAt ?? 0.5;
  const { x: ex, y: ey } = slideOffset(node);
  const w = el.w, h = el.h;
  const vertical = dir === 'down' || dir === 'up';
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;
  const dx = vertical ? at * W : dir === 'right' ? W : 0;
  const dy = vertical ? (dir === 'down' ? H : 0) : at * H;
  const len = vertical ? h : w, wid = vertical ? w : h;
  const dockAlong = dir === 'down' ? dy - ey : dir === 'up' ? ey + h - dy : dir === 'right' ? dx - ex : ex + w - dx;
  const g: Geo = {
    len, wid, dockAlong, dockAcross: vertical ? dx - ex : dy - ey,
    dockWidth: Math.max(18, wid * 0.08), travel: Math.max(dockAlong, len * 0.2),
  };

  // Canvas covering the object and the path to the Dock, in the node's parent coordinates.
  const pad = padOf(el);
  const bx0 = Math.min(ex - pad, dx), by0 = Math.min(ey - pad, dy);
  const bx1 = Math.max(ex + w + pad, dx), by1 = Math.max(ey + h + pad, dy);
  const parentOff = { x: ex - node.offsetLeft, y: ey - node.offsetTop };
  const cv = document.createElement('canvas');
  cv.className = 'genie-canvas';
  Object.assign(cv.style, { left: `${bx0 - parentOff.x}px`, top: `${by0 - parentOff.y}px`, width: `${bx1 - bx0}px`, height: `${by1 - by0}px` });
  node.after(cv);
  const ctx = cv.getContext('2d')!;
  let R: Raster | null = null;

  const anim = cv.animate([{ opacity }, { opacity }], { duration: Math.max(1, duration), delay, fill: 'both', easing: 'linear' });

  const draw = (p: number) => {
    if (!R) return;
    const { canvas: img, k } = R;
    const cw = Math.round((bx1 - bx0) * k), ch = Math.round((by1 - by0) * k);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    ctx.clearRect(0, 0, cw, ch);
    const t = minimize ? p : 1 - p;
    if (t >= 1) return;
    const n = vertical ? img.height : img.width;         // device rows/columns of the capture
    const across = vertical ? img.width : img.height;
    for (let j = 0; j < n; j++) {
      const local = (j + 0.5) / k - pad;                   // slide px from the object's top/left
      const along = sign > 0 ? local : len - local;
      const f = funnel(t, along, g);
      if (f.pos > g.dockAlong) continue;                   // this row has poured into the Dock
      const s = (f.q1 - f.q0) / g.wid;
      if (s <= 0.0005) continue;
      const q0 = f.q0 - pad * s;                           // include the shadow margin
      const size = (g.wid + pad * 2) * s;
      const shift = sign * f.a;
      if (vertical) {
        const y = (ey + local + shift - by0) * k - 0.5;
        ctx.drawImage(img, 0, j, across, 1, (ex + q0 - bx0) * k, y, size * k, 1.02);
      } else {
        const x = (ex + local + shift - bx0) * k - 0.5;
        ctx.drawImage(img, j, 0, 1, across, x, (ey + q0 - by0) * k, 1.02, size * k);
      }
    }
  };

  node.classList.add('genie-hidden');
  let raf = 0, done = false, last = -1;
  const loop = () => {
    const ct = Number(anim.currentTime) || 0;
    const p = clamp01((ct - delay) / Math.max(1, duration));
    if (p !== last && R) { draw(p); last = p; }
    if (anim.playState === 'running' || anim.playState === 'paused') raf = requestAnimationFrame(loop);
  };
  raster.then((r) => {
    if (done) return;
    if (!r) { cleanup(); return; } // capture failed: show the object as is
    R = r;
    last = -1;
    loop();
  });
  raf = requestAnimationFrame(loop);

  const cleanup = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    cv.remove();
    node.classList.remove('genie-hidden');
  };
  anim.addEventListener('finish', () => {
    draw(1);
    // Restore: maximize ends on the untouched object; minimize waits until the player hides it.
    if (!minimize) requestAnimationFrame(cleanup);
  });
  anim.addEventListener('cancel', cleanup);
  return anim;
}
