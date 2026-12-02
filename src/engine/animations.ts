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
  { id: 'flipIn', label: 'Flip In (3D)', dir: true }, { id: 'unfold', label: 'Unfold (3D)' }, { id: 'focusIn', label: 'Focus In' },
  { id: 'glitchIn', label: 'Glitch' }, { id: 'lightSpeedIn', label: 'Light Speed', dir: true }, { id: 'rollIn', label: 'Roll In', dir: true },
  { id: 'backIn', label: 'Swoop In', dir: true }, { id: 'elastic', label: 'Elastic' }, { id: 'flickerIn', label: 'Neon Flicker' },
  { id: 'diamond', label: 'Diamond' }, { id: 'stretch', label: 'Stretch', dir: true },
  { id: 'lettersRise', label: 'Letters Rise' }, { id: 'lettersDrop', label: 'Letters Drop' }, { id: 'lettersBlur', label: 'Letters Focus' },
  { id: 'lettersAssemble', label: 'Letters Assemble' }, { id: 'wordsRise', label: 'Words Rise' },
  { id: 'walkIn', label: 'Walk In', dir: true }, { id: 'swimIn', label: 'Swim In', dir: true },
];
/** Effects that animate each letter (or word) of an object's text separately. */
export const LETTER_EFFECTS = new Set(['lettersRise', 'lettersDrop', 'lettersBlur', 'lettersAssemble', 'wordsRise', 'lettersOut', 'wordsOut']);
export const EXIT_EFFECTS: { id: string; label: string; dir?: boolean }[] = [
  { id: 'disappear', label: 'Disappear' }, { id: 'fadeOut', label: 'Fade Out' }, { id: 'flyOut', label: 'Fly Out', dir: true },
  { id: 'floatOut', label: 'Float Out', dir: true }, { id: 'sink', label: 'Sink Down' }, { id: 'zoomOut', label: 'Zoom Out' },
  { id: 'shrinkTurn', label: 'Shrink & Turn' }, { id: 'wipeOut', label: 'Wipe', dir: true }, { id: 'splitOut', label: 'Split', dir: true },
  { id: 'wheelOut', label: 'Circle' }, { id: 'popOut', label: 'Pop' }, { id: 'spinOut', label: 'Spin Out' }, { id: 'blurOut', label: 'Blur' },
  { id: 'genieOut', label: 'Genie (Minimize)', dir: true },
  { id: 'flipOut', label: 'Flip Out (3D)', dir: true }, { id: 'focusOut', label: 'Focus Out' }, { id: 'glitchOut', label: 'Glitch' },
  { id: 'lightSpeedOut', label: 'Light Speed', dir: true }, { id: 'rollOut', label: 'Roll Out', dir: true }, { id: 'backOut', label: 'Swoop Out', dir: true },
  { id: 'flickerOut', label: 'Neon Flicker' }, { id: 'hinge', label: 'Hinge & Fall' }, { id: 'collapse', label: 'Collapse' },
  { id: 'lettersOut', label: 'Letters Fall' }, { id: 'wordsOut', label: 'Words Scatter' },
  { id: 'walkOut', label: 'Walk Out', dir: true }, { id: 'swimOut', label: 'Swim Out', dir: true },
];
export const EMPHASIS_EFFECTS: { id: string; label: string; amount?: { label: string; def: number; min: number; max: number; step: number } }[] = [
  { id: 'pulse', label: 'Pulse' }, { id: 'spin', label: 'Spin', amount: { label: 'Degrees', def: 360, min: -1440, max: 1440, step: 15 } },
  { id: 'growShrink', label: 'Grow / Shrink', amount: { label: 'Scale', def: 1.5, min: 0.1, max: 4, step: 0.05 } },
  { id: 'teeter', label: 'Teeter' }, { id: 'shake', label: 'Shake' }, { id: 'jiggle', label: 'Jiggle' }, { id: 'bounceEmph', label: 'Bounce' },
  { id: 'flash', label: 'Flash' }, { id: 'colorPulse', label: 'Brighten' },
  { id: 'transparency', label: 'Transparency', amount: { label: 'Opacity', def: 0.4, min: 0, max: 1, step: 0.05 } },
  { id: 'heartbeat', label: 'Heartbeat' }, { id: 'rubberBand', label: 'Rubber Band' }, { id: 'tada', label: 'Tada' },
  { id: 'wobble', label: 'Wobble' }, { id: 'swing', label: 'Swing' }, { id: 'headShake', label: 'Head Shake' },
  { id: 'glow', label: 'Glow' }, { id: 'glitch', label: 'Glitch' }, { id: 'float', label: 'Float', amount: { label: 'Height', def: 18, min: 2, max: 400, step: 2 } },
  { id: 'breathe', label: 'Breathe' }, { id: 'flip3d', label: 'Flip (3D)' }, { id: 'blink', label: 'Blink' }, { id: 'hueShift', label: 'Color Cycle' },
  { id: 'waddle', label: 'Waddle (Walk in Place)' }, { id: 'swimInPlace', label: 'Swim in Place' },
];

/** Effects that travel with a walking or swimming gait (step / wave settings apply). */
export const GAIT_EFFECTS: Record<string, 'walk' | 'swim'> = {
  walkIn: 'walk', walkOut: 'walk', waddle: 'walk', swimIn: 'swim', swimOut: 'swim', swimInPlace: 'swim',
};
export const gaitOf = (a: Pick<Animation, 'kind' | 'effect' | 'gait'>): 'walk' | 'swim' | null =>
  a.kind === 'motion' ? a.gait ?? null : GAIT_EFFECTS[a.effect] ?? null;

/** Element's own rotation/flip (it lives in `transform`, so 3D effects must repeat it). */
export function ownTransform(el: Pick<SlideElement, 'rot' | 'flipH' | 'flipV'>): string {
  const p: string[] = [];
  if (el.rot) p.push(`rotate(${el.rot}deg)`);
  if (el.flipH || el.flipV) p.push(`scale(${el.flipH ? -1 : 1},${el.flipV ? -1 : 1})`);
  return p.join(' ');
}

const RGB_SPLIT = (px: number) => px === 0 ? 'none' : `drop-shadow(${px}px 0 0 rgba(255,0,90,.75)) drop-shadow(${-px}px 0 0 rgba(0,229,255,.75))`;
/** Hard-cut glitch frames: horizontal slices jump around with a red/cyan split. */
function glitchFrames(op: number, T: (x: number, y: number) => string, mode: 'in' | 'out' | 'emph'): Keyframe[] {
  const cut = { easing: 'steps(1, end)' };
  const slices: [number, string, number, number][] = [
    [0.08, 'inset(10% 0 62% 0)', -24, 7], [0.18, 'inset(48% 0 22% 0)', 18, 6], [0.28, 'inset(0 0 78% 0)', -10, 5],
    [0.4, 'inset(72% 0 4% 0)', 14, 7], [0.52, 'inset(0 0 0 0)', -6, 4], [0.64, 'inset(30% 0 42% 0)', 8, 5], [0.78, 'inset(0 0 0 0)', 3, 2],
  ];
  const f: Keyframe[] = [];
  const o = (t: number) => (mode === 'in' ? (t < 0.08 ? 0 : op) : mode === 'out' ? (t > 0.86 ? 0 : op) : op);
  f.push({ offset: 0, opacity: o(0), clipPath: 'inset(0 0 0 0)', translate: T(0, 0), filter: RGB_SPLIT(0), ...cut });
  // Building out plays the same cuts in reverse order (offsets stay ascending).
  const seq = mode === 'out' ? slices.map((sl, i) => [sl[0], ...slices[slices.length - 1 - i].slice(1)] as typeof sl) : slices;
  for (const [t, c, x, s] of seq) f.push({ offset: t, opacity: o(t), clipPath: c, translate: T(x, 0), filter: RGB_SPLIT(s), ...cut });
  f.push({ offset: 0.9, opacity: o(0.9), clipPath: 'inset(0 0 0 0)', translate: T(0, 0), filter: RGB_SPLIT(0), ...cut });
  f.push({ offset: 1, opacity: o(1), clipPath: 'inset(0 0 0 0)', translate: T(0, 0), filter: RGB_SPLIT(0) });
  return f;
}

function flickerFrames(op: number, out: boolean): Keyframe[] {
  const seq: [number, number][] = [[0, 0], [0.1, 1], [0.14, 0], [0.26, 1], [0.3, 0.25], [0.44, 1], [0.5, 0], [0.62, 1], [0.66, 0.5], [0.72, 1], [1, 1]];
  return seq.map(([t, v]) => ({ offset: out ? 1 - t : t, opacity: (out ? v : v) * op, easing: 'steps(1, end)' })).sort((a, b) => a.offset - b.offset);
}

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

/** 3D flip axis for a direction: the object turns in from that side. */
const dirAxis = (dir: Direction) => (dir === 'left' || dir === 'right'
  ? { fn: 'rotateY', sign: dir === 'left' ? -1 : 1 }
  : { fn: 'rotateX', sign: dir === 'up' ? 1 : -1 });

const wipeFrom = (dir: Direction): string =>
  dir === 'left' ? 'inset(0 100% 0 0)' : dir === 'right' ? 'inset(0 0 0 100%)' : dir === 'up' ? 'inset(0 0 100% 0)' : 'inset(100% 0 0 0)';
const splitFrom = (dir: Direction): string => (dir === 'left' || dir === 'right' ? 'inset(0 50% 0 50%)' : 'inset(50% 0 50% 0)');

// ---------------- Walk / swim gaits ----------------

type Pt = { x: number; y: number };
/** Arc-length sampler for a polyline. */
function polyline(pts: Pt[]) {
  const seg: number[] = [];
  let len = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(d); len += d; }
  const at = (s: number): Pt & { dx: number; dy: number } => {
    if (len < 1e-6) return { ...pts[0], dx: 1, dy: 0 };
    let d = Math.max(0, Math.min(1, s)) * len;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) {
        const t = seg[i] ? Math.min(1, d / seg[i]) : 0, a = pts[i], b = pts[i + 1];
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: (b.x - a.x) / (seg[i] || 1), dy: (b.y - a.y) / (seg[i] || 1) };
      }
      d -= seg[i];
    }
    return { ...pts[pts.length - 1], dx: 1, dy: 0 };
  };
  return { len, at };
}

/**
 * Keyframes for travelling along `pts` (relative to home) with a gait.
 * walk: steps that surge forward, each rocking onto the opposite bottom corner with a little hop;
 *       in place it sways side to side instead (a waddle).
 * swim: a travelling wave across the path, the body tilting with the wave's slope and flexing.
 * `ends`: where the motion is at rest ('both' for paths and in-place, 'end' for entrances, 'start' for exits).
 */
export function gaitFrames(gait: 'walk' | 'swim', pts: Pt[], el: Pick<SlideElement, 'w' | 'h'>, o: { size?: number; count?: number },
  f: { T: (x: number, y: number) => string; R: (r: number) => string; SS: (x: number, y: number) => string; op?: number }, ends: 'both' | 'end' | 'start'): Keyframe[] {
  const P = polyline(pts);
  const inPlace = P.len < 1;
  const out: Keyframe[] = [];
  const opa = f.op != null ? { opacity: f.op } : {};
  if (gait === 'walk') {
    const n = o.count && o.count > 0 ? Math.round(o.count) : inPlace ? 4 : Math.max(2, Math.round(P.len / Math.max(90, el.w * 0.55)));
    const hop = o.size && o.size > 0 ? o.size : Math.max(4, Math.min(40, el.h * 0.06));
    const tilt = Math.max(3, Math.min(9, 6 * (hop / Math.max(4, el.h * 0.06))));
    const sway = inPlace ? Math.max(6, el.w * 0.05) : 0;
    const per = 10, N = Math.min(400, n * per);
    for (let k = 0; k <= N; k++) {
      const u = k / N;
      const i = Math.min(n - 1, Math.floor(u * n)), fr = u * n - i;
      const s = (i + fr - Math.sin(2 * Math.PI * fr) / (2 * Math.PI)) / n; // surge mid-step, plant at the end
      const p = P.at(s);
      const side = i % 2 ? -1 : 1, lift = Math.sin(Math.PI * fr);
      const th = side * tilt * lift, r = (th * Math.PI) / 180;
      // rock about the bottom corner on the leading side: t = B - R·B
      const bx = side * el.w / 2, by = el.h / 2;
      const tx = bx - (bx * Math.cos(r) - by * Math.sin(r)), ty = by - (bx * Math.sin(r) + by * Math.cos(r));
      const x = p.x + tx + (inPlace ? side * sway * lift : 0), y = p.y + ty - hop * lift;
      out.push({ offset: u, translate: f.T(x, y), rotate: f.R(k === 0 || k === N ? 0 : th), easing: 'linear', ...opa });
    }
    return out;
  }
  // swim
  const waves = o.count && o.count > 0 ? o.count : inPlace ? 2 : Math.max(1.5, P.len / Math.max(220, el.w * 1.4));
  const nW = inPlace ? Math.max(1, Math.round(waves)) : waves;
  const A = o.size && o.size > 0 ? o.size : Math.max(8, Math.min(90, el.h * 0.22));
  const along = inPlace ? el.w * 2 : P.len;
  const N = Math.min(400, Math.ceil(nW * 18));
  const taper = 0.15;
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    const p = P.at(u);
    const env = inPlace ? 1 : Math.max(0, Math.min(1, ends === 'end' ? (1 - u) / taper : ends === 'start' ? u / taper : Math.min(u, 1 - u) / taper));
    const ph = 2 * Math.PI * nW * u;
    const off = A * Math.sin(ph) * env;
    const nx = -p.dy, ny = p.dx; // normal to the travel direction (in place: vertical waves)
    const slope = (A * 2 * Math.PI * nW * Math.cos(ph) * env) / Math.max(1, along);
    // nose follows the wave: travelling, the wave offset is along the path normal; in place it's upward
    const th = Math.max(-25, Math.min(25, (Math.atan(slope) * 180) / Math.PI * 0.8)) * (inPlace ? -1 : 1);
    const flex = 0.045 * Math.sin(2 * ph) * (inPlace ? 1 : Math.max(env, 0.3));
    const x = inPlace ? 0 : p.x + nx * off, y = inPlace ? -off : p.y + ny * off;
    const rest = k === 0 ? ends !== 'end' : k === N ? ends !== 'start' : false;
    out.push({ offset: u, translate: f.T(x, y), rotate: f.R(rest ? 0 : th), scale: f.SS(rest ? 1 : 1 + flex, rest ? 1 : 1 - flex), easing: 'linear', ...opa });
  }
  return out;
}

export interface EffectSpec { keyframes: Keyframe[]; easing: string; persist?: Partial<Persist> }

export function effectKeyframes(a: Animation, el: SlideElement, W: number, H: number, base: Persist, accent = '#4da3ff'): EffectSpec {
  const op = base.opacity ?? el.opacity ?? 1;
  const own = ownTransform(el);
  const TF = (pre: string) => `${pre} ${own}`.trim();
  const SS = (x: number, y: number) => `${base.scale * x} ${base.scale * y}`;
  const axis = dirAxis(a.direction || 'down');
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
      case 'walkIn': case 'swimIn': { const [x, y] = offscreen(dir, el, W, H); return k(gaitFrames(GAIT_EFFECTS[a.effect], [{ x, y }, { x: 0, y: 0 }], el, { size: a.gaitSize, count: a.gaitCount }, { T, R, SS, op }, 'end'), 'linear'); }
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
      case 'flipIn': return k([{ transform: TF(`perspective(1600px) ${axis.fn}(${axis.sign * 90}deg)`), opacity: 0 }, { opacity: op, offset: 0.25 }, { transform: TF(`perspective(1600px) ${axis.fn}(0deg)`), opacity: op }], 'cubic-bezier(0.2, 0.8, 0.25, 1)');
      case 'unfold': return k([{ transform: TF('perspective(1400px) rotateX(-95deg)'), transformOrigin: '50% 0%', opacity: 0 }, { opacity: op, offset: 0.2, transformOrigin: '50% 0%' }, { transform: TF('perspective(1400px) rotateX(0deg)'), transformOrigin: '50% 0%', opacity: op }], 'cubic-bezier(0.25, 1.3, 0.5, 1)');
      case 'focusIn': return k([{ scale: S(1.5), filter: 'blur(28px)', opacity: 0 }, { scale: S(1), filter: 'blur(0px)', opacity: op }], 'cubic-bezier(0.16, 1, 0.3, 1)');
      case 'glitchIn': return k(glitchFrames(op, T, 'in'), 'linear');
      case 'lightSpeedIn': { const sx = dir === 'right' ? 1 : -1; return k([{ translate: T(sx * 600, 0), transform: TF(`skewX(${sx * 30}deg)`), opacity: 0 }, { translate: T(0, 0), transform: TF(`skewX(${-sx * 14}deg)`), opacity: op, offset: 0.6 }, { transform: TF(`skewX(${sx * 5}deg)`), offset: 0.8 }, { translate: T(0, 0), transform: TF('skewX(0deg)'), opacity: op }], 'ease-out'); }
      case 'rollIn': { const [x, y] = near(dir, 520); const r = (dir === 'right' || dir === 'down' ? 1 : -1) * 140; return k([{ translate: T(x, y), rotate: R(r), opacity: 0 }, { translate: T(0, 0), rotate: R(0), opacity: op }], 'cubic-bezier(0.2, 0.8, 0.2, 1)'); }
      case 'backIn': { const [x, y] = offscreen(dir, el, W, H); return k([{ translate: T(x, y), scale: S(0.7), opacity: 0.7 }, { translate: T(0, 0), scale: S(0.7), opacity: op, offset: 0.7 }, { translate: T(0, 0), scale: S(1), opacity: op }], 'cubic-bezier(0.3, 0, 0.2, 1)'); }
      case 'elastic': return k([{ scale: S(0), opacity: 0 }, { opacity: op, offset: 0.15 }, { scale: S(1), opacity: op }], CSS_EASINGS.elastic);
      case 'flickerIn': return k(flickerFrames(op, false), 'linear');
      case 'diamond': return k([{ clipPath: 'polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)', opacity: op }, { clipPath: 'polygon(50% -50%, 150% 50%, 50% 150%, -50% 50%)', opacity: op }], 'ease-in-out');
      case 'stretch': { const h = dir === 'left' || dir === 'right'; return k([{ scale: h ? SS(0.02, 1) : SS(1, 0.02), opacity: op }, { scale: h ? SS(1.06, 1) : SS(1, 1.06), offset: 0.7, opacity: op }, { scale: SS(1, 1), opacity: op }], 'cubic-bezier(0.3, 0.9, 0.3, 1)'); }
    }
    return k([{ opacity: 0 }, { opacity: op }]);
  }
  if (a.kind === 'exit') {
    switch (a.effect) {
      case 'disappear': return k([{ opacity: op }, { opacity: op, offset: 0.999 }, { opacity: 0 }], 'linear');
      case 'fadeOut': return k([{ opacity: op }, { opacity: 0 }], 'ease-in-out');
      case 'flyOut': { const [x, y] = offscreen(dir, el, W, H); return k([{ translate: T(0, 0) }, { translate: T(x, y) }], 'cubic-bezier(0.7, 0, 0.84, 0)'); }
      case 'walkOut': case 'swimOut': { const [x, y] = offscreen(dir, el, W, H); return k(gaitFrames(GAIT_EFFECTS[a.effect], [{ x: 0, y: 0 }, { x, y }], el, { size: a.gaitSize, count: a.gaitCount }, { T, R, SS, op }, 'start'), 'linear'); }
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
      case 'flipOut': return k([{ transform: TF(`perspective(1600px) ${axis.fn}(0deg)`), opacity: op }, { opacity: op, offset: 0.75 }, { transform: TF(`perspective(1600px) ${axis.fn}(${-axis.sign * 90}deg)`), opacity: 0 }], 'cubic-bezier(0.6, 0, 0.8, 0.3)');
      case 'focusOut': return k([{ scale: S(1), filter: 'blur(0px)', opacity: op }, { scale: S(1.5), filter: 'blur(28px)', opacity: 0 }], 'cubic-bezier(0.7, 0, 0.84, 0)');
      case 'glitchOut': return k(glitchFrames(op, T, 'out'), 'linear');
      case 'lightSpeedOut': { const sx = dir === 'left' ? -1 : 1; return k([{ translate: T(0, 0), transform: TF('skewX(0deg)'), opacity: op }, { translate: T(sx * 600, 0), transform: TF(`skewX(${sx * 30}deg)`), opacity: 0 }], 'ease-in'); }
      case 'rollOut': { const [x, y] = near(dir, 520); const r = (dir === 'right' || dir === 'down' ? 1 : -1) * 140; return k([{ translate: T(0, 0), rotate: R(0), opacity: op }, { translate: T(x, y), rotate: R(r), opacity: 0 }], 'cubic-bezier(0.6, 0, 0.8, 0.3)'); }
      case 'backOut': { const [x, y] = offscreen(dir, el, W, H); return k([{ translate: T(0, 0), scale: S(1), opacity: op }, { translate: T(0, 0), scale: S(0.7), opacity: op, offset: 0.3 }, { translate: T(x, y), scale: S(0.7), opacity: 0.7 }], 'cubic-bezier(0.6, 0, 0.7, 0.2)'); }
      case 'flickerOut': return k(flickerFrames(op, true), 'linear');
      case 'hinge': { const o = { transformOrigin: '0% 0%' }; return k([{ ...o, rotate: R(0), translate: T(0, 0), opacity: op }, { ...o, rotate: R(80), offset: 0.2 }, { ...o, rotate: R(60), offset: 0.4 }, { ...o, rotate: R(80), offset: 0.6 }, { ...o, rotate: R(60), translate: T(0, 0), opacity: op, offset: 0.8 }, { ...o, rotate: R(70), translate: T(0, H), opacity: 0 }], 'ease-in-out'); }
      case 'collapse': return k([{ scale: SS(1, 1), opacity: op }, { scale: SS(1.04, 0.9), opacity: op, offset: 0.25 }, { scale: SS(1, 0.01), opacity: 0 }], 'cubic-bezier(0.6, 0, 0.8, 0.3)');
    }
    return k([{ opacity: op }, { opacity: 0 }]);
  }
  if (a.kind === 'motion' && a.path && a.path.length) {
    const pts = [{ x: 0, y: 0 }, ...a.path];
    const last = pts[pts.length - 1];
    const persist = { tx: base.tx + last.x, ty: base.ty + last.y };
    if (a.gait) return k(gaitFrames(a.gait, pts, el, { size: a.gaitSize, count: a.gaitCount }, { T, R, SS }, 'both'), 'linear', persist);
    return k(pts.map((p) => ({ translate: T(p.x, p.y) })), 'ease-in-out', persist);
  }
  // emphasis
  switch (a.effect) {
    case 'pulse': return k([{ scale: S(1) }, { scale: S(1.1) }, { scale: S(1) }], 'ease-in-out');
    case 'waddle': case 'swimInPlace': return k(gaitFrames(GAIT_EFFECTS[a.effect], [{ x: 0, y: 0 }], el, { size: a.gaitSize, count: a.gaitCount }, { T, R, SS }, 'both'), 'linear');
    case 'spin': { const d = amt ?? 360; return k([{ rotate: R(0) }, { rotate: R(d) }], 'ease-in-out', { rotate: base.rotate + d }); }
    case 'growShrink': { const s = amt ?? 1.5; return k([{ scale: S(1) }, { scale: S(s) }], 'ease-in-out', { scale: base.scale * s }); }
    case 'teeter': return k([0, 6, -6, 5, -4, 2, 0].map((r) => ({ rotate: R(r) })), 'ease-in-out');
    case 'jiggle': return k([0, 3, -3, 3, -3, 2, -2, 0].map((r) => ({ rotate: R(r) })), 'linear');
    case 'shake': return k([0, -18, 18, -14, 14, -8, 8, 0].map((x) => ({ translate: T(x, 0) })), 'ease-in-out');
    case 'bounceEmph': return k([{ translate: T(0, 0) }, { translate: T(0, -60), offset: 0.3 }, { translate: T(0, 0), offset: 0.55 }, { translate: T(0, -20), offset: 0.75 }, { translate: T(0, 0) }], 'ease-in-out');
    case 'flash': return k([{ opacity: op }, { opacity: 0 }, { opacity: op }, { opacity: 0 }, { opacity: op }], 'linear');
    case 'colorPulse': return k([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) saturate(1.3)' }, { filter: 'brightness(1)' }], 'ease-in-out');
    case 'transparency': { const o = amt ?? 0.4; return k([{ opacity: op }, { opacity: o }], 'ease-in-out', { opacity: o }); }
    case 'heartbeat': return k([[0, 1], [0.14, 1.16], [0.28, 1], [0.42, 1.16], [0.7, 1], [1, 1]].map(([o, v]) => ({ offset: o, scale: S(v) })), 'ease-in-out');
    case 'rubberBand': return k([[0, 1, 1], [0.3, 1.25, 0.75], [0.4, 0.75, 1.25], [0.5, 1.15, 0.85], [0.65, 0.95, 1.05], [0.75, 1.05, 0.95], [1, 1, 1]].map(([o, x, y]) => ({ offset: o, scale: SS(x, y) })), 'linear');
    case 'tada': return k([[0, 1, 0], [0.1, 0.9, -3], [0.2, 0.9, -3], [0.3, 1.1, 3], [0.4, 1.1, -3], [0.5, 1.1, 3], [0.6, 1.1, -3], [0.7, 1.1, 3], [0.8, 1.1, -3], [0.9, 1.1, 3], [1, 1, 0]].map(([o, sc, r]) => ({ offset: o, scale: S(sc), rotate: R(r) })), 'ease-in-out');
    case 'wobble': return k([[0, 0, 0], [0.15, -0.25, -5], [0.3, 0.2, 3], [0.45, -0.15, -3], [0.6, 0.1, 2], [0.75, -0.05, -1], [1, 0, 0]].map(([o, x, r]) => ({ offset: o, translate: T(x * el.w, 0), rotate: R(r) })), 'ease-in-out');
    case 'swing': return k([[0, 0], [0.2, 15], [0.4, -10], [0.6, 5], [0.8, -5], [1, 0]].map(([o, r]) => ({ offset: o, rotate: R(r), transformOrigin: '50% 0%' })), 'ease-in-out');
    case 'headShake': return k([[0, 0, 0], [0.065, -6, -9], [0.185, 5, 7], [0.315, -3, -5], [0.435, 2, 3], [0.5, 0, 0], [1, 0, 0]].map(([o, x, r]) => ({ offset: o, translate: T(x, 0), rotate: R(r) })), 'ease-in-out');
    case 'glow': { const g = (b: number) => `drop-shadow(0 0 ${b}px ${accent}) drop-shadow(0 0 ${b / 3}px ${accent})`; return k([{ filter: g(0) }, { filter: g(36) }, { filter: g(0) }], 'ease-in-out'); }
    case 'glitch': return k(glitchFrames(op, T, 'emph'), 'linear');
    case 'float': { const d = amt ?? 18; return k([{ translate: T(0, 0) }, { translate: T(0, -d) }, { translate: T(0, 0) }], 'ease-in-out'); }
    case 'breathe': return k([{ scale: S(1) }, { scale: S(1.05) }, { scale: S(1) }], 'ease-in-out');
    case 'flip3d': return k([{ transform: TF('perspective(1600px) rotateY(0deg)') }, { transform: TF('perspective(1600px) rotateY(360deg)') }], 'cubic-bezier(0.45, 0, 0.25, 1)');
    case 'blink': return k([{ opacity: op }, { opacity: 0, offset: 0.25 }, { opacity: op, offset: 0.5 }, { opacity: 0, offset: 0.75 }, { opacity: op }].map((f) => ({ ...f, easing: 'steps(1, end)' })), 'linear');
    case 'hueShift': return k([{ filter: 'hue-rotate(0deg)' }, { filter: 'hue-rotate(360deg)' }], 'linear');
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
