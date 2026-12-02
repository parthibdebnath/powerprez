import { memo, useContext, useId, useMemo, type ReactNode } from 'react';
import type { Glass, ShapeElement, SlideElement, Theme } from '../model/types';
import { resolveColor } from '../model/util';
import { ElementView, MirrorCtx, SlideCtx } from './ElementView';
import { SlideBackground, slideBackground } from './SlideView';
import { shadowFilter, dashArray } from './fill';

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

const contains = (e: SlideElement, id: string): boolean => e.id === id || (e.type === 'group' && e.children.some((c) => contains(c, id)));

/** Rim light, top highlight, depth shading and the shape's border, drawn over either kind of lens. */
export function Shine({ el, d, theme, evenodd, uid, children }: { el: ShapeElement; d: string; theme: Theme; evenodd: boolean; uid: string; children?: ReactNode }) {
  const g = el.glass!;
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

  // What lies beneath: the background and the top-level objects before this one.
  const under = useMemo(() => {
    if (!ctx || nested) return null;
    const i = ctx.slide.elements.findIndex((e) => contains(e, el.id));
    return (i < 0 ? ctx.slide.elements : ctx.slide.elements.slice(0, i)).filter((e) => !e.hidden && e.type !== 'media');
  }, [ctx, nested, el.id]);

  const fx = el.flipH ? -1 : 1, fy = el.flipV ? -1 : 1;
  const filterOn = !!(under && (mapUrl || frost > 0));
  const tint = resolveColor(g.tint || '#ffffff', theme);
  const tintAmount = settings(g).tintAmount + (under ? 0 : 0.18); // no view beneath (e.g. mid-Morph): look frosted

  return (
    <div style={{ position: 'absolute', inset: 0, filter: shadowFilter(el.shadow, theme) }}>
      <div className="glass-lens" style={{ position: 'absolute', inset: 0, clipPath: `path(${evenodd ? 'evenodd, ' : ''}"${d}")` }}>
        {under && ctx && (
          <div className={filterOn ? 'glass-filtered' : undefined} style={{ position: 'absolute', left: -M, top: -M, width: w + 2 * M, height: h + 2 * M, filter: filterOn ? `url(#gf${uid})` : undefined }}>
            <MirrorCtx.Provider value={true}>
              <div aria-hidden data-glass-mirror={m} style={{
                position: 'absolute', left: M - el.x, top: M - el.y, width: ctx.width, height: ctx.height,
                transformOrigin: `${el.x + w / 2}px ${el.y + h / 2}px`,
                transform: `${fx !== 1 || fy !== 1 ? `scale(${fx},${fy}) ` : ''}${el.rot ? `rotate(${-el.rot}deg) ` : ''}scale(${m})`,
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
  );
});
