import type { Animation, Slide, SlideElement, Direction } from '../model/types';
import { CSS_EASINGS } from './easing';
import { collectIds, findDeep } from '../model/groupGeom';
import { isTyping, typingDuration } from './typing';

// Builds use the independent CSS transform properties (translate / scale / rotate)
// so they compose in slide space on top of an element's own rotation/flip
// (which lives in `transform`). All are compositor-friendly except clip/filter.

export interface Persist { tx: number; ty: number; scale: number; rotate: number; opacity: number | null }
export const NO_PERSIST: Persist = { tx: 0, ty: 0, scale: 1, rotate: 0, opacity: null };

export const ENTRANCE_EFFECTS: { id: string; label: string; dir?: boolean }[] = [
  { id: 'appear', label: 'Appear' }, { id: 'fade', label: 'Fade In' }, { id: 'flyIn', label: 'Fly In', dir: true },
  { id: 'floatIn', label: 'Float In', dir: true }, { id: 'rise', label: 'Rise Up' }, { id: 'zoom', label: 'Zoom' },
  { id: 'growTurn', label: 'Grow & Turn' }, { id: 'wipe', label: 'Wipe', dir: true }, { id: 'split', label: 'Split', dir: true },
  { id: 'wheel', label: 'Circle' }, { id: 'pop', label: 'Pop' }, { id: 'bounce', label: 'Bounce' },
  { id: 'drop', label: 'Drop' }, { id: 'spinIn', label: 'Spin In' }, { id: 'blur', label: 'Blur' }, { id: 'typewriter', label: 'Typing' }, { id: 'genie', label: 'Genie (Maximize)', dir: true },
];
export const EXIT_EFFECTS: { id: string; label: string; dir?: boolean }[] = [
  { id: 'disappear', label: 'Disappear' }, { id: 'fadeOut', label: 'Fade Out' }, { id: 'flyOut', label: 'Fly Out', dir: true },
  { id: 'floatOut', label: 'Float Out', dir: true }, { id: 'sink', label: 'Sink Down' }, { id: 'zoomOut', label: 'Zoom Out' },
  { id: 'shrinkTurn', label: 'Shrink & Turn' }, { id: 'wipeOut', label: 'Wipe', dir: true }, { id: 'splitOut', label: 'Split', dir: true },
  { id: 'wheelOut', label: 'Circle' }, { id: 'popOut', label: 'Pop' }, { id: 'spinOut', label: 'Spin Out' }, { id: 'blurOut', label: 'Blur' },
  { id: 'genieOut', label: 'Genie (Minimize)', dir: true },
];
export const EMPHASIS_EFFECTS: { id: string; label: string; amount?: { label: string; def: number; min: number; max: number; step: number } }[] = [
  { id: 'pulse', label: 'Pulse' }, { id: 'spin', label: 'Spin', amount: { label: 'Degrees', def: 360, min: -1440, max: 1440, step: 15 } },
  { id: 'growShrink', label: 'Grow / Shrink', amount: { label: 'Scale', def: 1.5, min: 0.1, max: 4, step: 0.05 } },
  { id: 'teeter', label: 'Teeter' }, { id: 'shake', label: 'Shake' }, { id: 'jiggle', label: 'Jiggle' }, { id: 'bounceEmph', label: 'Bounce' },
  { id: 'flash', label: 'Flash' }, { id: 'colorPulse', label: 'Brighten' },
  { id: 'transparency', label: 'Transparency', amount: { label: 'Opacity', def: 0.4, min: 0, max: 1, step: 0.05 } },
];

export const effectLabel = (a: Pick<Animation, 'kind' | 'effect'>) => {
  if (a.kind === 'motion') return 'Motion Path';
  const list = a.kind === 'entrance' ? ENTRANCE_EFFECTS : a.kind === 'exit' ? EXIT_EFFECTS : EMPHASIS_EFFECTS;
  return list.find((e) => e.id === a.effect)?.label ?? a.effect;
};

function offscreen(dir: Direction, el: SlideElement, W: number, H: number): [number, number] {
  const m = 40;
  switch (dir) {
    case 'left': return [-(el.x + el.w + m), 0];
    case 'right': return [W - el.x + m, 0];
    case 'up': return [0, -(el.y + el.h + m)];
    case 'down': return [0, H - el.y + m];
  }
}
const near = (dir: Direction, d = 60): [number, number] =>
  dir === 'left' ? [-d, 0] : dir === 'right' ? [d, 0] : dir === 'up' ? [0, -d] : [0, d];

const wipeFrom = (dir: Direction): string =>
  dir === 'left' ? 'inset(0 100% 0 0)' : dir === 'right' ? 'inset(0 0 0 100%)' : dir === 'up' ? 'inset(0 0 100% 0)' : 'inset(100% 0 0 0)';
const splitFrom = (dir: Direction): string => (dir === 'left' || dir === 'right' ? 'inset(0 50% 0 50%)' : 'inset(50% 0 50% 0)');

export interface EffectSpec { keyframes: Keyframe[]; easing: string; persist?: Partial<Persist> }

export function effectKeyframes(a: Animation, el: SlideElement, W: number, H: number, base: Persist): EffectSpec {
  const op = base.opacity ?? el.opacity ?? 1;
  const T = (x: number, y: number) => `${base.tx + x}px ${base.ty + y}px`;
  const S = (s: number) => `${base.scale * s}`;
  const R = (r: number) => `${base.rotate + r}deg`;
  const ease = CSS_EASINGS[a.easing || ''] || '';
  const dir = a.direction || 'down';
  const amt = a.amount;
  const k = (frames: Keyframe[], easing = 'cubic-bezier(0.2, 0, 0, 1)', persist?: Partial<Persist>): EffectSpec => ({ keyframes: frames, easing: ease || easing, persist });

  if (a.kind === 'entrance') {
    switch (a.effect) {
      case 'appear': return k([{ opacity: 0, offset: 0 }, { opacity: 0, offset: 0.999 }, { opacity: op }], 'linear');
      case 'fade': return k([{ opacity: 0 }, { opacity: op }], 'ease-in-out');
      case 'flyIn': { const [x, y] = offscreen(dir, el, W, H); return k([{ translate: T(x, y), opacity: op }, { translate: T(0, 0), opacity: op }], 'cubic-bezier(0.16, 1, 0.3, 1)'); }
      case 'floatIn': { const [x, y] = near(dir, 80); return k([{ translate: T(x, y), opacity: 0 }, { translate: T(0, 0), opacity: op }], 'cubic-bezier(0.2, 0.8, 0.2, 1)'); }
      case 'rise': return k([{ translate: T(0, 140), opacity: 0 }, { translate: T(0, -10), opacity: op, offset: 0.75 }, { translate: T(0, 0), opacity: op }], 'ease-out');
      case 'zoom': return k([{ scale: S(0.3), opacity: 0 }, { scale: S(1), opacity: op }], 'cubic-bezier(0.2, 0.9, 0.3, 1)');
      case 'growTurn': return k([{ scale: S(0.1), rotate: R(-90), opacity: 0 }, { scale: S(1), rotate: R(0), opacity: op }]);
      case 'wipe': return k([{ clipPath: wipeFrom(dir), opacity: op }, { clipPath: 'inset(0 0 0 0)', opacity: op }], 'ease-in-out');
      case 'split': return k([{ clipPath: splitFrom(dir), opacity: op }, { clipPath: 'inset(0 0 0 0)', opacity: op }], 'ease-in-out');
      case 'wheel': return k([{ clipPath: 'circle(0% at 50% 50%)', opacity: op }, { clipPath: 'circle(72% at 50% 50%)', opacity: op }], 'ease-in-out');
      case 'pop': return k([{ scale: S(0), opacity: 0 }, { scale: S(1.12), opacity: op, offset: 0.6 }, { scale: S(0.97), offset: 0.82 }, { scale: S(1), opacity: op }], 'ease-out');
      case 'bounce': { const y = -(el.y + el.h + 40); return k([{ translate: T(0, y), opacity: op }, { translate: T(0, 0), opacity: op }], CSS_EASINGS.bounce); }
      case 'drop': return k([{ translate: T(0, -160), scale: S(1.1), opacity: 0 }, { translate: T(0, 0), scale: S(1), opacity: op }], 'cubic-bezier(0.3, 1.4, 0.5, 1)');
      case 'spinIn': return k([{ rotate: R(-360), scale: S(0), opacity: 0 }, { rotate: R(0), scale: S(1), opacity: op }]);
      case 'blur': return k([{ filter: 'blur(24px)', opacity: 0, scale: S(1.08) }, { filter: 'blur(0px)', opacity: op, scale: S(1) }], 'ease-out');
      case 'genie': return k([{ scale: S(0.05), translate: T(0, 200), opacity: 0 }, { scale: S(1), translate: T(0, 0), opacity: op }], 'cubic-bezier(0.2, 0.8, 0.2, 1)');
      case 'typewriter': return k([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 'steps(24, end)');
    }
    return k([{ opacity: 0 }, { opacity: op }]);
  }
  if (a.kind === 'exit') {
    switch (a.effect) {
      case 'disappear': return k([{ opacity: op }, { opacity: op, offset: 0.999 }, { opacity: 0 }], 'linear');
      case 'fadeOut': return k([{ opacity: op }, { opacity: 0 }], 'ease-in-out');
      case 'flyOut': { const [x, y] = offscreen(dir, el, W, H); return k([{ translate: T(0, 0) }, { translate: T(x, y) }], 'cubic-bezier(0.7, 0, 0.84, 0)'); }
      case 'floatOut': { const [x, y] = near(dir, 80); return k([{ translate: T(0, 0), opacity: op }, { translate: T(x, y), opacity: 0 }], 'cubic-bezier(0.6, 0, 0.8, 0.2)'); }
      case 'sink': return k([{ translate: T(0, 0), opacity: op }, { translate: T(0, 140), opacity: 0 }], 'ease-in');
      case 'zoomOut': return k([{ scale: S(1), opacity: op }, { scale: S(0.3), opacity: 0 }], 'ease-in');
      case 'shrinkTurn': return k([{ scale: S(1), rotate: R(0), opacity: op }, { scale: S(0.1), rotate: R(90), opacity: 0 }], 'ease-in');
      case 'wipeOut': return k([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: wipeFrom(dir) }], 'ease-in-out');
      case 'splitOut': return k([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: splitFrom(dir) }], 'ease-in-out');
      case 'wheelOut': return k([{ clipPath: 'circle(72% at 50% 50%)' }, { clipPath: 'circle(0% at 50% 50%)' }], 'ease-in-out');
      case 'popOut': return k([{ scale: S(1), opacity: op }, { scale: S(1.1), opacity: op, offset: 0.3 }, { scale: S(0), opacity: 0 }], 'ease-in');
      case 'spinOut': return k([{ rotate: R(0), scale: S(1), opacity: op }, { rotate: R(360), scale: S(0), opacity: 0 }], 'ease-in');
      case 'genieOut': return k([{ scale: S(1), translate: T(0, 0), opacity: op }, { scale: S(0.05), translate: T(0, 200), opacity: 0 }], 'cubic-bezier(0.6, 0, 0.8, 0.2)');
      case 'blurOut': return k([{ filter: 'blur(0px)', opacity: op }, { filter: 'blur(24px)', opacity: 0 }], 'ease-in');
    }
    return k([{ opacity: op }, { opacity: 0 }]);
  }
  if (a.kind === 'motion' && a.path && a.path.length) {
    const pts = [{ x: 0, y: 0 }, ...a.path];
    const last = pts[pts.length - 1];
    return k(pts.map((p) => ({ translate: T(p.x, p.y) })), 'ease-in-out', { tx: base.tx + last.x, ty: base.ty + last.y });
  }
  // emphasis
  switch (a.effect) {
    case 'pulse': return k([{ scale: S(1) }, { scale: S(1.1) }, { scale: S(1) }], 'ease-in-out');
    case 'spin': { const d = amt ?? 360; return k([{ rotate: R(0) }, { rotate: R(d) }], 'ease-in-out', { rotate: base.rotate + d }); }
    case 'growShrink': { const s = amt ?? 1.5; return k([{ scale: S(1) }, { scale: S(s) }], 'ease-in-out', { scale: base.scale * s }); }
    case 'teeter': return k([0, 6, -6, 5, -4, 2, 0].map((r) => ({ rotate: R(r) })), 'ease-in-out');
    case 'jiggle': return k([0, 3, -3, 3, -3, 2, -2, 0].map((r) => ({ rotate: R(r) })), 'linear');
    case 'shake': return k([0, -18, 18, -14, 14, -8, 8, 0].map((x) => ({ translate: T(x, 0) })), 'ease-in-out');
    case 'bounceEmph': return k([{ translate: T(0, 0) }, { translate: T(0, -60), offset: 0.3 }, { translate: T(0, 0), offset: 0.55 }, { translate: T(0, -20), offset: 0.75 }, { translate: T(0, 0) }], 'ease-in-out');
    case 'flash': return k([{ opacity: op }, { opacity: 0 }, { opacity: op }, { opacity: 0 }, { opacity: op }], 'linear');
    case 'colorPulse': return k([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) saturate(1.3)' }, { filter: 'brightness(1)' }], 'ease-in-out');
    case 'transparency': { const o = amt ?? 0.4; return k([{ opacity: op }, { opacity: o }], 'ease-in-out', { opacity: o }); }
  }
  return k([{ scale: S(1) }, { scale: S(1.1) }, { scale: S(1) }]);
}

// ---------------- Timeline ----------------

export interface Step {
  /** True for the auto-played step at slide start (no click needed). */
  auto: boolean;
  items: { anim: Animation; start: number; duration: number }[];
  duration: number;
}

export function buildSteps(slide: Slide): Step[] {
  const ids = collectIds(slide.elements); // builds may target objects inside groups
  const anims = slide.animations.filter((a) => ids.has(a.elementId));
  const steps: Step[] = [];
  let cur: Step | null = null;
  let prevStart = 0, prevEnd = 0;
  anims.forEach((a, i) => {
    const repeat = Math.max(1, a.repeat || 1);
    const dur = (isTyping(a) ? typingDuration(a, findDeep(slide.elements, a.elementId)) : a.duration) * repeat;
    if (a.trigger === 'click' || !cur) {
      cur = { auto: a.trigger !== 'click' && i === 0, items: [], duration: 0 };
      steps.push(cur);
      prevStart = 0; prevEnd = 0;
      if (a.trigger === 'after') { prevStart = 0; prevEnd = 0; }
    }
    let start: number;
    if (a.trigger === 'with') start = prevStart + a.delay;
    else if (a.trigger === 'after') start = prevEnd + a.delay;
    else start = a.delay;
    cur.items.push({ anim: a, start, duration: dur });
    prevStart = start; prevEnd = start + dur;
    cur.duration = Math.max(cur.duration, start + dur);
  });
  return steps;
}

export interface BuildState { hidden: Set<string>; persist: Map<string, Persist> }

/** Element visibility/emphasis state after `done` steps have completed. */
export function stateAfter(slide: Slide, steps: Step[], done: number): BuildState {
  const hidden = new Set<string>();
  const first = new Map<string, Animation>();
  for (const s of steps) for (const { anim } of s.items) if ((anim.kind === 'entrance' || anim.kind === 'exit') && !first.has(anim.elementId)) first.set(anim.elementId, anim);
  first.forEach((a, id) => { if (a.kind === 'entrance') hidden.add(id); });
  const persist = new Map<string, Persist>();
  for (let i = 0; i < Math.min(done, steps.length); i++) {
    const sorted = [...steps[i].items].sort((x, y) => (x.start + x.duration) - (y.start + y.duration));
    for (const { anim } of sorted) {
      if (anim.kind === 'entrance') hidden.delete(anim.elementId);
      else if (anim.kind === 'exit') hidden.add(anim.elementId);
      else {
        const p = persist.get(anim.elementId) || { ...NO_PERSIST };
        const el = findDeep(slide.elements, anim.elementId);
        if (el) {
          const spec = effectKeyframes(anim, el, 0, 0, p);
          if (spec.persist) persist.set(anim.elementId, { ...p, ...spec.persist });
        }
      }
    }
  }
  return { hidden, persist };
}

export function applyPersist(node: HTMLElement, p: Persist | undefined) {
  const s = node.style as CSSStyleDeclaration & { translate: string; scale: string; rotate: string };
  if (!p) { s.translate = ''; s.scale = ''; s.rotate = ''; return; }
  s.translate = p.tx || p.ty ? `${p.tx}px ${p.ty}px` : '';
  s.scale = p.scale !== 1 ? String(p.scale) : '';
  s.rotate = p.rotate ? `${p.rotate}deg` : '';
  if (p.opacity != null) s.opacity = String(p.opacity);
}
