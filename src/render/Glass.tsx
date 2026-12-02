import { memo, useContext, useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Glass, ShapeElement, SlideElement, Theme } from '../model/types';
import { resolveColor } from '../model/util';
import { ElementView, MirrorCtx, SlideCtx } from './ElementView';
import { SlideBackground, slideBackground } from './SlideView';
import { dashArray } from './fill';

// Liquid glass: a shape that acts as a lens over the slide.
//
// Built for slow school PCs without a GPU, so there's no live screen capture (backdrop-filter):
// - The lens holds a second, plain-DOM copy of whatever lies beneath it (background plus the
//   objects behind it), magnified around the lens centre and clipped to the shape's outline. It's
//   static content, so it costs nothing until something changes.
// - Refraction is one small SVG displacement filter over the lens area only. Its map comes from
//   two small pre-computed images (round and boxy lenses), stretched to fit.
// - Rim light, highlight and depth are gradients.
// - While presenting it stays live: the slideshow runs every animation on the copies too and
//   counter-moves the copy when the lens itself moves (src/engine/glassSync.ts), and Morph draws its
//   own magnified copy of the stage beneath the lens (GlassMorphItem in src/engine/MorphStage.tsx).
//   (backdrop-filter was tried: without a GPU, Chrome mis-draws it inside a scaled slide.)

export const GLASS_DEFAULT: Glass = { magnify: 1.6, refraction: 0.35, frost: 0, tint: '#ffffff', tintAmount: 0.06, rim: 0.65, depth: 0.3 };

export const GLASS_PRESETS: { id: string; label: string; glass: Glass }[] = [
  { id: 'magnifier', label: 'Magnifier', glass: { magnify: 2, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.04, rim: 0.75, depth: 0.35 } },
  { id: 'clear', label: 'Clear Glass', glass: { magnify: 1, refraction: 0.55, frost: 0, tint: '#ffffff', tintAmount: 0.05, rim: 0.6, depth: 0.25 } },
  { id: 'frosted', label: 'Frosted', glass: { magnify: 1, refraction: 0.15, frost: 12, tint: '#ffffff', tintAmount: 0.22, rim: 0.5, depth: 0.15 } },
  { id: 'bubble', label: 'Bubble', glass: { magnify: 1.25, refraction: 0.95, frost: 0, tint: '#bfe3ff', tintAmount: 0.08, rim: 0.95, depth: 0.45 } },
];

export const ROUND = new Set(['ellipse', 'donut']);
const mapCache = new Map<string, string>();

/** Displacement map: pushes sampling outward near the rim, more strongly the closer to the edge. */
export function displacementMap(round: boolean): string {
  const key = round ? 'round' : 'box';
  const hit = mapCache.get(key);
  if (hit) return hit;
  const N = 192; // generated once; smooth enough that the bend has no visible steps
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  if (!g) return '';
  const img = g.createImageData(N, N);
  const p = round ? 2 : 6; // superellipse exponent: circle vs. rounded box
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const nx = ((i + 0.5) / N) * 2 - 1, ny = ((j + 0.5) / N) * 2 - 1;
    const r = Math.pow(Math.pow(Math.abs(nx), p) + Math.pow(Math.abs(ny), p), 1 / p);
    // gradient direction of the superellipse (outward normal)
    let gx = Math.sign(nx) * Math.pow(Math.abs(nx), p - 1), gy = Math.sign(ny) * Math.pow(Math.abs(ny), p - 1);
    const gl = Math.hypot(gx, gy) || 1;
    gx /= gl; gy /= gl;
    const t = Math.min(1, Math.max(0, (r - 0.45) / 0.55));
    const f = Math.pow(t * t * (3 - 2 * t), 1.6);
    const o = (j * N + i) * 4;
    img.data[o] = Math.round(128 + 127 * gx * f);
    img.data[o + 1] = Math.round(128 + 127 * gy * f);
    img.data[o + 2] = 128;
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const url = c.toDataURL('image/png');
  mapCache.set(key, url);
  return url;
}

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
/** Axis-aligned bounds of an object (with its rotation). */
function boundsOf(e: SlideElement): Rect {
  if (!e.rot) return { x: e.x, y: e.y, w: e.w, h: e.h };
  const r = (e.rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  const w = e.w * c + e.h * s, h = e.w * s + e.h * c;
  return { x: e.x + e.w / 2 - w / 2, y: e.y + e.h / 2 - h / 2, w, h };
}
/** Slide area a lens can show: its own box shrunk by the magnification about its centre, plus what
 *  refraction and frost reach in from around the rim. */
function sourceArea(el: SlideElement, m: number, scale: number, frost: number): Rect {
  const rr = el.rot ? Math.hypot(el.w, el.h) / 2 : 0;
  const hw = (rr || el.w / 2) / m, hh = (rr || el.h / 2) / m;
  const pad = (scale / 2 + frost * 3) / m + 2;
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  return { x: cx - hw - pad, y: cy - hh - pad, w: 2 * (hw + pad), h: 2 * (hh + pad) };
}

const contains = (e: SlideElement, id: string): boolean => e.id === id || (e.type === 'group' && e.children.some((c) => contains(c, id)));

/** Rim light, top highlight, depth shading and the shape's border, drawn over either kind of lens. */
export function Shine({ el, glass, d, theme, evenodd, uid, children }: { el: ShapeElement; glass?: Glass | null; d: string; theme: Theme; evenodd: boolean; uid: string; children?: ReactNode }) {
  // `glass` is passed when it isn't the element's own (Morph between a glass and a plain shape)
  const g = glass ?? el.glass ?? GLASS_DEFAULT;
  const { w, h } = el;
  const rim = Math.max(0, Math.min(1, g.rim ?? 0)), depth = Math.max(0, Math.min(1, g.depth ?? 0));
  const rimW = Math.max(1.5, Math.min(w, h) * 0.014) * (0.6 + rim);
  const s = el.stroke;
  const rule = evenodd ? 'evenodd' : 'nonzero';
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}>
      <defs>
        {children}
        <radialGradient id={`gd${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset={0.55} stopColor="#000" stopOpacity={0} />
          <stop offset={1} stopColor="#000" stopOpacity={0.5 * depth} />
        </radialGradient>
        <linearGradient id={`gs${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset={0} stopColor="#fff" stopOpacity={0.34 * rim} />
          <stop offset={0.42} stopColor="#fff" stopOpacity={0} />
          <stop offset={0.78} stopColor="#fff" stopOpacity={0} />
          <stop offset={1} stopColor="#fff" stopOpacity={0.14 * rim} />
        </linearGradient>
        <linearGradient id={`gr${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset={0} stopColor="#fff" stopOpacity={0.95 * rim} />
          <stop offset={0.5} stopColor="#fff" stopOpacity={0.12 * rim} />
          <stop offset={1} stopColor="#fff" stopOpacity={0.7 * rim} />
        </linearGradient>
        <clipPath id={`gc${uid}`}><path d={d} clipRule={rule} /></clipPath>
      </defs>
      {depth > 0 && <path d={d} fill={`url(#gd${uid})`} fillRule={rule} />}
      {rim > 0 && <path d={d} fill={`url(#gs${uid})`} fillRule={rule} />}
      {rim > 0 && <path d={d} fill="none" stroke={`url(#gr${uid})`} strokeWidth={rimW * 2} clipPath={`url(#gc${uid})`} />}
      {s && s.width > 0 && (
        <path d={d} fill="none" stroke={resolveColor(s.color, theme)} strokeWidth={s.width} strokeDasharray={dashArray(s.dash, s.width)} strokeLinejoin="round" />
      )}
    </svg>
  );
}

const LAYER: CSSProperties = { position: 'absolute', inset: 0, willChange: 'transform', pointerEvents: 'none' };

const shadowCache = new Map<string, { url: string; pad: number }>();
/**
 * The lens's drop shadow (outside the shape only, so it never shows through the glass), drawn once
 * into an image. Redrawing an image is far cheaper than re-running a blur filter every time the view
 * through the lens changes. Matches CSS drop-shadow(x y blur/2 colour).
 */
function shadowImage(d: string, w: number, h: number, sh: NonNullable<SlideElement['shadow']>, color: string, evenodd: boolean) {
  const key = [d, w, h, sh.x, sh.y, sh.blur, color, evenodd].join('|');
  const hit = shadowCache.get(key);
  if (hit) return hit;
  const pad = Math.ceil(sh.blur * 1.6 + Math.abs(sh.x) + Math.abs(sh.y) + 4); // 3 standard deviations
  const c = document.createElement('canvas');
  c.width = Math.ceil(w + 2 * pad); c.height = Math.ceil(h + 2 * pad);
  const g = c.getContext('2d');
  if (!g) return { url: '', pad };
  const path = new Path2D(d);
  const rule: CanvasFillRule = evenodd ? 'evenodd' : 'nonzero';
  // the shape far off-canvas casts the shadow back onto it, so only the shadow is drawn
  const off = c.width + c.height + 100;
  g.save();
  // CSS drop-shadow's blur length is a standard deviation; canvas shadowBlur is twice one
  g.shadowColor = color; g.shadowBlur = sh.blur; g.shadowOffsetX = sh.x + off; g.shadowOffsetY = sh.y;
  g.translate(pad - off, pad);
  g.fill(path, rule);
  g.restore();
  g.globalCompositeOperation = 'destination-out';
  g.translate(pad, pad);
  g.fill(path, rule);
  const out = { url: c.toDataURL('image/png'), pad };
  if (shadowCache.size > 100) shadowCache.clear();
  shadowCache.set(key, out);
  return out;
}

export function GlassShadow({ el, d, theme, evenodd }: { el: SlideElement; d: string; theme: Theme; evenodd: boolean }) {
  const sh = el.shadow!;
  const color = resolveColor(sh.color, theme);
  const img = useMemo(() => (typeof document !== 'undefined' ? shadowImage(d, el.w, el.h, sh, color, evenodd) : null), [d, el.w, el.h, sh, color, evenodd]);
  if (!img?.url) return null;
  return <img alt="" src={img.url} draggable={false} style={{ position: 'absolute', left: -img.pad, top: -img.pad, width: el.w + 2 * img.pad, height: el.h + 2 * img.pad, pointerEvents: 'none' }} />;
}

export const settings = (g: Glass) => ({
  m: Math.max(1, Math.min(4, g.magnify || 1)),
  refr: Math.max(0, Math.min(1, g.refraction || 0)),
  frost: Math.max(0, Math.min(24, g.frost || 0)),
  tintAmount: Math.max(0, Math.min(1, g.tintAmount ?? 0)),
});

export const GlassView = memo(function GlassView({ el, d, theme, evenodd }: { el: ShapeElement; d: string; theme: Theme; evenodd: boolean }) {
  const g = el.glass!;
  const uid = useId().replace(/:/g, '');
  const ctx = useContext(SlideCtx);
  const nested = useContext(MirrorCtx);
  const { w, h } = el;
  const { m, refr, frost } = settings(g);
  const scale = refr * Math.min(w, h) * 0.32;
  const M = Math.ceil(scale / 2 + frost * 2 + 2); // room so edge sampling never reads empty space
  const round = ROUND.has(el.shape);
  const mapUrl = useMemo(() => (refr > 0 && typeof document !== 'undefined' ? displacementMap(round) : ''), [refr, round]);

  // What lies beneath: the background and the top-level objects before this one, but only those
  // the lens can actually show (anything else would only cost painting and keep re-filtering it).
  const visible = useMemo(() => sourceArea(el, m, scale, frost), [el, m, scale, frost]);
  const under = useMemo(() => {
    if (!ctx || nested) return null;
    const i = ctx.slide.elements.findIndex((e) => contains(e, el.id));
    const below = (i < 0 ? ctx.slide.elements : ctx.slide.elements.slice(0, i)).filter((e) => !e.hidden && e.type !== 'media');
    // While presenting, objects can move into view (builds, motion, a moving lens): keep everything
    // that animates, and everything if the lens itself animates.
    const animated = ctx.mode === 'present' ? new Set(ctx.slide.animations.map((a) => a.elementId)) : null;
    if (animated && [...animated].some((id) => contains(el, id))) return below;
    return below.filter((e) => overlaps(boundsOf(e), visible) || (animated && [...animated].some((id) => contains(e, id))));
  }, [ctx, nested, el.id, visible]);

  const fx = el.flipH ? -1 : 1, fy = el.flipV ? -1 : 1;
  const filterOn = !!(under && (mapUrl || frost > 0));
  const tint = resolveColor(g.tint || '#ffffff', theme);
  const tintAmount = settings(g).tintAmount + (under ? 0 : 0.18); // no view beneath (e.g. mid-Morph): look frosted

  return (
    // One layer of its own: edits and animation elsewhere on the slide never make the lens's filters
    // run again. (More layers cost more than they save when the CPU composites them.)
    <div style={LAYER}>
      {el.shadow && <GlassShadow el={el} d={d} theme={theme} evenodd={evenodd} />}
      <div style={{ position: 'absolute', inset: 0 }}>
        <div className="glass-lens" style={{ position: 'absolute', inset: 0, clipPath: `path(${evenodd ? 'evenodd, ' : ''}"${d}")` }}>
          {under && ctx && (
            <div className={filterOn ? 'glass-filtered' : undefined} style={{ position: 'absolute', left: -M, top: -M, width: w + 2 * M, height: h + 2 * M, filter: filterOn ? `url(#gf${uid})` : undefined }}>
              <MirrorCtx.Provider value={true}>
                <div aria-hidden data-glass-mirror={m} style={{
                  position: 'absolute', left: 0, top: 0, width: ctx.width, height: ctx.height,
                  transformOrigin: `${el.x + w / 2}px ${el.y + h / 2}px`,
                  // positioned by transform, not left/top: moving the lens needs no layout pass
                  transform: `translate(${M - el.x}px,${M - el.y}px) ${fx !== 1 || fy !== 1 ? `scale(${fx},${fy}) ` : ''}${el.rot ? `rotate(${-el.rot}deg) ` : ''}scale(${m})`,
                  pointerEvents: 'none',
                }}>
                  <SlideBackground fill={slideBackground(ctx.slide, theme)} theme={theme} />
                  {under.map((e) => <ElementView key={e.id} el={e} theme={theme} mode={ctx.mode} />)}
                </div>
              </MirrorCtx.Provider>
            </div>
          )}
          {tintAmount > 0 && <div style={{ position: 'absolute', inset: 0, background: tint, opacity: Math.min(1, tintAmount) }} />}
        </div>
      </div>
      <div style={{ position: 'absolute', inset: 0 }}>
        <Shine el={el} d={d} theme={theme} evenodd={evenodd} uid={uid}>
          {filterOn && (
            <filter id={`gf${uid}`} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x={0} y={0} width={w + 2 * M} height={h + 2 * M} colorInterpolationFilters="sRGB">
              {mapUrl ? (
                <>
                  <feImage href={mapUrl} x={M} y={M} width={w} height={h} preserveAspectRatio="none" result="map" />
                  <feDisplacementMap in="SourceGraphic" in2="map" scale={scale} xChannelSelector="R" yChannelSelector="G" result="bent" />
                  {frost > 0 && <feGaussianBlur in="bent" stdDeviation={frost / 2} />}
                </>
              ) : <feGaussianBlur in="SourceGraphic" stdDeviation={frost / 2} />}
            </filter>
          )}
        </Shine>
      </div>
    </div>
  );
});
