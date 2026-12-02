import { applyPersist, type Persist } from './animations';

// Keeps liquid-glass lenses live while presenting. A lens shows a copy of the objects beneath it
// (src/render/Glass.tsx); whatever the slideshow does to a real object it also does to that
// object's copies, with the same keyframes and timing, so the view through the lens animates
// along. When the lens itself moves, the copy inside it moves the opposite way (times the
// magnification), so the lens travels across the slide instead of carrying its picture along.

const q = (id: string) => `[data-mirror="${CSS.escape(id)}"]`;

/** Copies of object `id` inside lenses under `root`. */
export const mirrorsOf = (root: ParentNode, id: string) => Array.from(root.querySelectorAll<HTMLElement>(q(id)));

/** The lens's own copy layer, if `node` is a lens. */
const lensLayer = (node: HTMLElement) => node.querySelector<HTMLElement>('[data-glass-mirror]');

const parseT = (t: unknown): [number, number] | null => {
  if (typeof t !== 'string') return null;
  const m = t.match(/(-?[\d.]+)px\s+(-?[\d.]+)px/);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : t === 'none' || t === '' ? [0, 0] : null;
};

/** Mirror persisted build state (spin / grow / moved...) onto copies, and counter-move a moved lens. */
export function syncPersist(root: ParentNode, node: HTMLElement, id: string, p: Persist | undefined) {
  for (const c of mirrorsOf(root, id)) applyPersist(c, p);
  const lens = lensLayer(node);
  if (lens) {
    const m = Number(lens.dataset.glassMirror) || 1;
    (lens.style as CSSStyleDeclaration & { translate: string }).translate = p && (p.tx || p.ty) ? `${-p.tx * m}px ${-p.ty * m}px` : '';
  }
}

/** Run the same animation on the object's copies (and counter-motion inside a moving lens). */
export function syncAnimate(root: ParentNode, node: HTMLElement, id: string, keyframes: Keyframe[], opts: KeyframeAnimationOptions): Animation[] {
  const out: Animation[] = [];
  for (const c of mirrorsOf(root, id)) out.push(c.animate(keyframes, opts));
  const lens = lensLayer(node);
  if (lens && keyframes.some((k) => k.translate != null)) {
    const m = Number(lens.dataset.glassMirror) || 1;
    const inv = keyframes.filter((k) => k.translate != null).map((k) => {
      const t = parseT(k.translate) || [0, 0];
      return { offset: k.offset, easing: k.easing, translate: `${-t[0] * m}px ${-t[1] * m}px` } as Keyframe;
    });
    if (inv.length > 1) out.push(lens.animate(inv, opts));
  }
  return out;
}

/** For builds drawn by special code (typing, letters, Genie): copies simply fade in or out alongside. */
export function syncFade(root: ParentNode, id: string, dir: 'in' | 'out', opacity: number, delay: number, duration: number): Animation[] {
  return mirrorsOf(root, id).map((c) => c.animate(dir === 'in' ? [{ opacity: 0 }, { opacity }] : [{ opacity }, { opacity: 0 }], { delay, duration: Math.max(1, duration), fill: 'both', easing: 'ease-in-out' }));
}
