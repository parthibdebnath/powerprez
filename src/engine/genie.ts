import type { Animation as Build, SlideElement } from '../model/types';

// macOS-style Genie (minimize to / restore from the Dock).
//
// The object is drawn as N thin strips (clipped copies of its content). Each strip is squeezed
// toward the Dock point by a funnel curve and slides toward it, so together they bend like the
// macOS window. Every strip gets its own precomputed WAAPI keyframes (transform + opacity only),
// so the browser composites the whole effect without per-frame JavaScript.

export const isGenie = (a: Build) => (a.kind === 'entrance' && a.effect === 'genie') || (a.kind === 'exit' && a.effect === 'genieOut');

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeInOut = (x: number) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

interface Frame { a: number; q0: number; q1: number; vis: number }

/**
 * Geometry in the "along/across" frame: `along` runs toward the Dock (0 = the edge of the object
 * farthest from it), `across` is perpendicular. Returns, for minimize progress t (0..1), where a
 * strip whose band center sits at `vc` (0..1 along the object) is: its along offset, and the
 * across extent it is squeezed to.
 */
function stripAt(t: number, vc: number, len: number, wid: number, dockAlong: number, dockAcross: number, dockWidth: number): Frame {
  const curve = smooth(t / 0.45);                  // funnel forms first…
  const slide = easeInOut((t - 0.22) / 0.78);       // …while the window pours into the Dock
  const travel = Math.max(dockAlong, len * 0.2);
  const a = slide * travel;                         // all strips slide together
  const pos = vc * len + a;                         // where this strip is now (along)
  const u = clamp01(pos / Math.max(1, dockAlong));
  const f = smooth(u) * curve;                      // squeeze grows toward the Dock
  const q0 = (dockAcross - dockWidth / 2) * f;
  const q1 = wid + (dockAcross + dockWidth / 2 - wid) * f;
  const vis = pos > dockAlong + 1 ? 0 : 1;          // strips that reached the Dock are gone
  return { a, q0, q1, vis };
}

/**
 * Run a Genie build on a rendered element. Returns its animations (finish() jumps to the end).
 * The strips stay until the animations are cancelled, which the player does once the
 * element's final visibility has been committed, so nothing flashes.
 */
export function runGenie(node: HTMLElement, a: Build, el: SlideElement, W: number, H: number, opacity: number, delay: number, duration: number): Animation[] | null {
  if (node.querySelector('video, audio, iframe')) return null; // media isn't cloned: use the fallback effect
  const minimize = a.kind === 'exit';
  const dir = a.direction || 'down';
  const at = a.dockAt ?? 0.5;
  const w = el.w, h = el.h;
  const vertical = dir === 'down' || dir === 'up';  // strips are horizontal bands when the Dock is above/below
  // Dock point in slide coords, then in the object's along/across frame.
  const dx = vertical ? at * W : dir === 'right' ? W : 0;
  const dy = vertical ? (dir === 'down' ? H : 0) : at * H;
  const len = vertical ? h : w, wid = vertical ? w : h;
  const dockAlong = dir === 'down' ? dy - el.y : dir === 'up' ? el.y + h - dy : dir === 'right' ? dx - el.x : el.x + w - dx;
  const dockAcross = vertical ? dx - el.x : dy - el.y;
  const dockWidth = Math.max(18, wid * 0.08);
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;

  const N = Math.max(20, Math.min(72, Math.round(len / 8)));
  const K = 28; // keyframes per strip
  const kids = [...node.childNodes];
  const host = document.createElement('div');
  host.className = 'genie-host';
  const anims: Animation[] = [];
  for (let i = 0; i < N; i++) {
    // band i in along units, measured from the far side (index 0 = farthest from the Dock)
    const b0 = (i / N) * len, b1 = ((i + 1) / N) * len;
    const strip = document.createElement('div');
    strip.className = 'genie-strip';
    const ov = 0.6; // overlap to hide seams
    const s0 = Math.max(0, b0 - ov), s1 = Math.min(len, b1 + ov);
    // clip in real (x, y) element coords
    const inset = vertical
      ? (dir === 'down' ? `inset(${s0}px 0 ${len - s1}px 0)` : `inset(${len - s1}px 0 ${s0}px 0)`)
      : (dir === 'right' ? `inset(0 ${len - s1}px 0 ${s0}px)` : `inset(0 ${s0}px 0 ${len - s1}px)`);
    strip.style.clipPath = inset;
    for (const k of kids) {
      const c = k.cloneNode(true);
      if (c instanceof Element) { c.removeAttribute('data-el'); c.querySelectorAll('[data-el]').forEach((n) => n.removeAttribute('data-el')); }
      strip.append(c);
    }
    const vc = (b0 + b1) / 2 / len;
    // Band edges and center in the object's real coordinate along the strip axis
    // (y for horizontal bands, x for vertical ones); "down"/"right" run with it, "up"/"left" against.
    const real = (alongPos: number) => (sign > 0 ? alongPos : len - alongPos);
    const r0 = real(b0), r1 = real(b1), rc = (r0 + r1) / 2;
    const frames: Keyframe[] = [];
    for (let k = 0; k <= K; k++) {
      const p = k / K;
      const t = minimize ? p : 1 - p;
      const f = stripAt(t, vc, len, wid, dockAlong, dockAcross, dockWidth);
      const e0 = stripAt(t, b0 / len, len, wid, dockAlong, dockAcross, dockWidth);
      const e1 = stripAt(t, b1 / len, len, wid, dockAlong, dockAcross, dockWidth);
      const s = Math.max(0.0001, (f.q1 - f.q0) / wid);
      // Shear so the band's center line follows the funnel: each strip becomes a slanted
      // parallelogram instead of a rectangle, which removes the stair-steps on the curved edges.
      const shear = ((e1.q0 + e1.q1) - (e0.q0 + e0.q1)) / 2 / (r1 - r0 || 1);
      const off = f.q0 - shear * rc;
      const transform = vertical
        ? `matrix(${s}, 0, ${shear}, 1, ${off}, ${sign * f.a})`
        : `matrix(1, ${shear}, 0, ${s}, ${sign * f.a}, ${off})`;
      frames.push({ transform, opacity: f.vis * opacity, offset: p });
    }
    host.append(strip);
    anims.push(strip.animate(frames, { duration: Math.max(1, duration), delay, fill: 'both', easing: 'linear' }));
  }
  // Hide the real content while the strips stand in for it.
  const saved = kids.map((k) => (k instanceof HTMLElement || k instanceof SVGElement ? [k, k.style.visibility] as const : null));
  saved.forEach((s) => { if (s) s[0].style.visibility = 'hidden'; });
  node.append(host);
  let done = false;
  const restore = () => {
    if (done) return;
    done = true;
    host.remove();
    saved.forEach((s) => { if (s) s[0].style.visibility = s[1]; });
  };
  // Restore when the player cancels (after it has committed the final shown/hidden state).
  anims[0].addEventListener('cancel', restore);
  // Entrance: the end frame is the untouched object, so restoring at the end is seamless.
  if (!minimize) anims[0].addEventListener('finish', () => requestAnimationFrame(restore));
  return anims;
}
