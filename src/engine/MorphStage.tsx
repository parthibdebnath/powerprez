import { createContext, Fragment, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Slide, SlideElement, Theme, MorphMode, ShapeElement, ImageElement, LineElement, ChartElement, TextBody, TextElement, Fill, Shadow } from '../model/types';
import { matchElements, textOf, textOverlap } from './match';
import {
  boxOf, lerpBox, boxTransform, paintOf, paintsCompatible, alignPaints, lerpPaint, strokeOf, lerpStroke,
  shadowOf, lerpShadow, shadowCssFilter, sampleShape, alignSamples, samplesPath, type BoxState, type PaintState,
} from './interp';
import { easing as getEasing } from './easing';
import { shapePath, textInset, EVENODD } from '../model/shapes';
import { ElementContent, HiddenCtx, GifCtx, MirrorCtx, usePlaybackUrl, cropStyle, imageFilterCss, LineView, SvgPaint, paintRef } from '../render/ElementView';
import { Shine, GlassShadow, displacementMap, settings as glassSettings, ROUND } from '../render/Glass';
import { ChartView } from '../render/ChartView';
import { TextView } from '../render/TextView';
import { SlideBackground, slideBackground, themeVars } from '../render/SlideView';
import { dashArray, linearEndpoints } from '../render/fill';
import { lerp, clamp, mixColor, resolveColor, parseColor, aabb, type Box } from '../model/util';
import { fieldBody, insetOf, knobFrac, sliderLayout, sliderOf, type SliderLayout } from './slider';
import { SliderLabels, SliderTrack, sliderLook } from '../render/Slider';
import { ownTextBlock } from '../render/ownText';
import { LiveCtx, shownElement, type LiveScope } from '../render/live';

// ============================================================================
// Morph transition.
//
// The stage renders one item per matched pair / unmatched element and then
// drives everything from a single rAF ticker with direct DOM writes, so the
// per-frame cost is a handful of style/attribute updates — no React renders,
// no layout of unrelated content. Time is wall-clock based: on a slow machine
// frames drop but the transition never runs long.
// ============================================================================

type FrameFn = (e: number, p: number) => void;
const FrameCtx = createContext<{ add(fn: FrameFn): () => void } | null>(null);
/** Build-hidden ids of the outgoing / incoming slide (for objects inside groups). */
interface Sides { from: Set<string> | null; to: Set<string> | null; fromGifs: Map<string, string> | null; toGifs: Map<string, string> | null }
const SidesCtx = createContext<Sides>({ from: null, to: null, fromGifs: null, toGifs: null });
/** Render as part of the outgoing / incoming slide: its build-hidden objects and GIF playback clocks. */
function Side({ side, children }: { side: 'from' | 'to'; children: ReactNode }) {
  const s = useContext(SidesCtx);
  return (
    <HiddenCtx.Provider value={s[side]}>
      <GifCtx.Provider value={side === 'from' ? s.fromGifs : s.toGifs}>{children}</GifCtx.Provider>
    </HiddenCtx.Provider>
  );
}

function useFrame(fn: FrameFn) {
  const ctx = useContext(FrameCtx)!;
  const ref = useRef(fn);
  ref.current = fn;
  useLayoutEffect(() => {
    const call: FrameFn = (e, p) => ref.current(e, p);
    return ctx.add(call);
  }, [ctx]);
}

const fadeOut = (p: number) => 1 - clamp(p / 0.7, 0, 1);
const fadeIn = (p: number) => clamp((p - 0.3) / 0.7, 0, 1);
const smooth = (x: number) => x * x * (3 - 2 * x);
const cross = (e: number) => smooth(clamp((e - 0.2) / 0.6, 0, 1)); // crossfade weight for B

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------------- Text helpers ----------------

function textBodyOf(e: SlideElement): { body: TextBody; inset: [number, number, number, number] } | null {
  if (e.type === 'text') return htmlToHasText(e.text.html) ? { body: fieldBody(e)!, inset: [0, 0, 0, 0] } : null;
  if (e.type === 'shape' && e.text && htmlToHasText(e.text.html)) return { body: fieldBody(e)!, inset: textInset(e.shape) };
  return null;
}
function htmlToHasText(html: string) { return /[^\s]/.test(html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ')); }

function anchorOf(b: TextBody): [number, number] {
  const ax = b.style.align === 'center' ? 0.5 : b.style.align === 'right' ? 1 : 0;
  const ay = b.vAlign === 'middle' ? 0.5 : b.vAlign === 'bottom' ? 1 : 0;
  return [ax, ay];
}

/** Geometry spec of the visible "body" of an element (shape outline / text box background). */
interface Geom { kind: ShapeElement['shape']; adj: number; fill: Fill; stroke: ShapeElement['stroke'] }
function geomOf(e: SlideElement): Geom | null {
  if (e.type === 'shape') return { kind: e.shape, adj: e.adj, fill: e.fill, stroke: e.stroke };
  if (e.type === 'text' && (e.fill.type !== 'none' || (e.stroke && e.stroke.width > 0))) return { kind: 'rect', adj: 0, fill: e.fill, stroke: e.stroke };
  return null;
}

// ============================================================================
// Token (words / characters) measurement
// ============================================================================

interface Token { text: string; x: number; y: number; w: number; h: number; css: string; color: string; elId: string; idx: number; key: string }

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new (Intl as unknown as { Segmenter: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string; index: number }> } }).Segmenter(undefined, { granularity: 'grapheme' }) : null;

function measureTokens(root: HTMLElement, elId: string, mode: MorphMode, W: number): Token[] | null {
  const host = root.querySelector(`[data-el="${CSS.escape(elId)}"]`);
  const tb = ownTextBlock(host);
  if (!tb) return null;
  const rr = root.getBoundingClientRect();
  const scale = rr.width / W;
  if (!scale) return null;
  const out: Token[] = [];
  const walker = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let n: Node | null;
  let idx = 0;
  const styleCache = new Map<Element, { css: string; color: string }>();
  while ((n = walker.nextNode())) {
    const s = n.textContent || '';
    if (!s.trim()) continue;
    const parent = n.parentElement!;
    let st = styleCache.get(parent);
    if (!st) {
      const cs = getComputedStyle(parent);
      // Shrink-to-fit zooms the whole text block; a paragraph inside it still reports zoom 1
      // and its unzoomed sizes, so multiply every zoom from here up to the block.
      let zoom = 1;
      for (let e: Element | null = parent; e; e = e === tb ? null : e.parentElement) zoom *= Number((getComputedStyle(e) as unknown as { zoom: string }).zoom) || 1;
      const ls = cs.letterSpacing === 'normal' ? 'normal' : `${parseFloat(cs.letterSpacing) * zoom}px`;
      st = {
        css: `font-family:${cs.fontFamily};font-size:${parseFloat(cs.fontSize) * zoom}px;font-weight:${cs.fontWeight};font-style:${cs.fontStyle};letter-spacing:${ls};text-transform:${cs.textTransform};text-decoration:${cs.textDecorationLine};text-shadow:${zoom === 1 ? cs.textShadow : cs.textShadow.replace(/(-?[\d.]+)px/g, (_, n) => `${parseFloat(n) * zoom}px`)};font-variation-settings:${cs.fontVariationSettings};font-feature-settings:${cs.fontFeatureSettings}`,
        color: cs.color,
      };
      styleCache.set(parent, st);
    }
    // Split into tokens
    const parts: { t: string; i: number }[] = [];
    if (mode === 'words') {
      const re = /\S+/g; let m: RegExpExecArray | null;
      while ((m = re.exec(s))) parts.push({ t: m[0], i: m.index });
    } else if (segmenter) {
      for (const g of segmenter.segment(s)) if (g.segment.trim()) parts.push({ t: g.segment, i: g.index });
    } else {
      for (let i = 0; i < s.length; i++) if (s[i].trim()) parts.push({ t: s[i], i });
    }
    for (const p of parts) {
      range.setStart(n, p.i);
      range.setEnd(n, p.i + p.t.length);
      const rects = range.getClientRects();
      if (!rects.length) continue;
      const r = rects[0];
      if (r.width === 0 && r.height === 0) continue;
      out.push({
        text: p.t, x: (r.left - rr.left) / scale, y: (r.top - rr.top) / scale, w: r.width / scale, h: r.height / scale,
        css: st.css, color: st.color, elId, idx: idx++, key: '',
      });
      if (out.length > 2500) return null;
    }
  }
  return out;
}

/** The same words, broken into lines at the same places. */
function sameLines(a: Token[], b: Token[]): boolean {
  const newLine = (t: Token[], i: number) => i > 0 && t[i].x <= t[i - 1].x;
  return a.length === b.length && a.every((t, i) => t.text === b[i].text && newLine(a, i) === newLine(b, i));
}

/** In-order token alignment: longest common run first, then recurse on both sides
 *  (Ratcliff/Obershelp). Keeps "wordone" together inside "newwordone", unlike a plain LCS
 *  that may grab a stray matching letter. */
function lcsPairs(a: Token[], b: Token[]): [number, number][] {
  const n = a.length, m = b.length;
  if (!n || !m || n * m > 300000) return [];
  const res: [number, number][] = [];
  const go = (a0: number, a1: number, b0: number, b1: number) => {
    if (a0 >= a1 || b0 >= b1) return;
    let best = 0, bi = 0, bj = 0;
    let prev = new Uint16Array(b1 - b0 + 1), cur = new Uint16Array(b1 - b0 + 1);
    for (let i = a0; i < a1; i++) {
      for (let j = b0; j < b1; j++) {
        const k = j - b0 + 1;
        cur[k] = a[i].text === b[j].text ? prev[k - 1] + 1 : 0;
        if (cur[k] > best) { best = cur[k]; bi = i - best + 1; bj = j - best + 1; }
      }
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
    if (!best) return;
    go(a0, bi, b0, bj);
    for (let t = 0; t < best; t++) res.push([bi + t, bj + t]);
    go(bi + best, a1, bj + best, b1);
  };
  go(0, n, 0, m);
  return res;
}

// ============================================================================
// Plan
// ============================================================================

type Item =
  | { kind: 'pair'; key: string; a: SlideElement; b: SlideElement; tokenText: boolean }
  | { kind: 'out'; key: string; a: SlideElement; tokenText: boolean }
  | { kind: 'in'; key: string; b: SlideElement; tokenText: boolean }
  | { kind: 'tokens'; key: string; list: TokenAnim[] };

interface TokenAnim { a: Token | null; b: Token | null; fromBox?: [BoxState, BoxState] | null }

function buildPlan(from: Slide, to: Slide, mode: MorphMode, W: number, fromRoot: HTMLElement | null, toRoot: HTMLElement | null, fromHidden?: Set<string> | null, toHidden?: Set<string> | null): Item[] {
  const A = from.elements.filter((e) => !e.hidden && !fromHidden?.has(e.id));
  const B = to.elements.filter((e) => !e.hidden && !toHidden?.has(e.id));
  const { pairs, outs, ins } = matchElements(A, B, mode === 'simple');

  const tokenMode = !!fromRoot && !!toRoot;
  const explicit = mode === 'words' || mode === 'characters';
  // Objects mode: an edited/extended text box ("Ideas" → "Ideas - and more") keeps its shared
  // words (or letters) in place and only the changed part fades, instead of cross-fading.
  const pairMode = (a: SlideElement, b: SlideElement): MorphMode | null => {
    const ta = textOf(a), tb = textOf(b);
    if (ta === tb) {
      // Same text: a plain move needs no tokens. If the size or the line breaks change, two
      // cross-faded copies can never line up, so each word travels and scales on its own instead.
      const ba = textBodyOf(a), bb = textBodyOf(b);
      const sameLayout = !!ba && !!bb && sameJson(ba.body, bb.body) && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5 && sameJson(ba.inset, bb.inset);
      return sameLayout ? null : explicit ? mode : 'words';
    }
    if (explicit) return mode;
    if (mode === 'simple') return null; // the old text fades into the new one as a whole
    if (textOverlap(ta, tb, 'words') >= 0.5) return 'words';
    if (textOverlap(ta, tb, 'characters') >= 0.6) return 'characters';
    return null;
  };
  const tokenEls = new Set<string>(); // "a:id" / "b:id" whose text is tokenized
  const tokensByB = new Map<string, TokenAnim[]>(); // z-anchor: B element id (or 'a:'+id for outs)
  if (tokenMode) {
    const aTok = new Map<string, Token[]>(), bTok = new Map<string, Token[]>();
    const elig = (e: SlideElement) => !!textBodyOf(e) && !e.rot && !e.flipH && !e.flipV;
    for (const [a, b] of pairs) {
      const pm = elig(a) && elig(b) ? pairMode(a, b) : null;
      if (pm) {
        const ta = measureTokens(fromRoot!, a.id, pm, W), tb = measureTokens(toRoot!, b.id, pm, W);
        // Simple: words may only carry the text when they move as one block (same line breaks)
        if (mode === 'simple' && !(ta && tb && sameLines(ta, tb))) continue;
        if (ta && tb) { aTok.set(a.id, ta); bTok.set(b.id, tb); tokenEls.add('a:' + a.id); tokenEls.add('b:' + b.id); }
      }
    }
    if (explicit) for (const a of outs) if (elig(a)) { const t = measureTokens(fromRoot!, a.id, mode, W); if (t) { aTok.set(a.id, t); tokenEls.add('a:' + a.id); } }
    if (explicit) for (const b of ins) if (elig(b)) { const t = measureTokens(toRoot!, b.id, mode, W); if (t) { bTok.set(b.id, t); tokenEls.add('b:' + b.id); } }

    const usedA = new Set<Token>(), usedB = new Set<Token>();
    const anims: TokenAnim[] = [];
    // 1) in-order LCS within matched pairs
    for (const [a, b] of pairs) {
      const ta = aTok.get(a.id), tb = bTok.get(b.id);
      if (!ta || !tb) continue;
      for (const [i, j] of lcsPairs(ta, tb)) { anims.push({ a: ta[i], b: tb[j] }); usedA.add(ta[i]); usedB.add(tb[j]); }
    }
    // 2) global nearest matching of identical tokens (letters fly between boxes)
    const allA = [...aTok.values()].flat().filter((t) => !usedA.has(t));
    const allB = [...bTok.values()].flat().filter((t) => !usedB.has(t));
    // exact text first, then case-insensitive (e.g. "Ideas" → "ideas" travels and cross-fades glyphs)
    for (const norm of !explicit ? [] : [(x: string) => x, (x: string) => x.toLocaleLowerCase().replace(/[.,;:!?…"“”'‘’)]+$/, '')]) {
      const byText = new Map<string, Token[]>();
      for (const t of allB) if (!usedB.has(t)) { const k = norm(t.text); (byText.get(k) || byText.set(k, []).get(k)!).push(t); }
      const cand: { a: Token; b: Token; d: number }[] = [];
      for (const a of allA) if (!usedA.has(a)) for (const b of byText.get(norm(a.text)) || []) cand.push({ a, b, d: Math.hypot(a.x - b.x, a.y - b.y) });
      if (cand.length > 200000) break;
      cand.sort((x, y) => x.d - y.d);
      for (const c of cand) if (!usedA.has(c.a) && !usedB.has(c.b)) { usedA.add(c.a); usedB.add(c.b); anims.push({ a: c.a, b: c.b }); }
    }
    const pairOfA = new Map(pairs.map(([a, b]) => [a.id, b])), pairOfB = new Map(pairs.map(([a, b]) => [b.id, a]));
    for (const t of allA) if (!usedA.has(t)) {
      const b = pairOfA.get(t.elId);
      const a = A.find((e) => e.id === t.elId)!;
      anims.push({ a: t, b: null, fromBox: b ? [boxOf(a), boxOf(b)] : null });
    }
    for (const t of allB) if (!usedB.has(t)) {
      const a = pairOfB.get(t.elId);
      const b = B.find((e) => e.id === t.elId)!;
      anims.push({ a: null, b: t, fromBox: a ? [boxOf(a), boxOf(b)] : null });
    }
    for (const an of anims) {
      const anchor = an.b ? an.b.elId : 'a:' + an.a!.elId;
      (tokensByB.get(anchor) || tokensByB.set(anchor, []).get(anchor)!).push(an);
    }
  }

  // Z-order: target order; outgoing elements slot in below the next matched element above them in A.
  const items: { z: number; it: Item }[] = [];
  const bIndex = new Map(B.map((b, i) => [b.id, i]));
  const pairByA = new Map(pairs.map(([a, b]) => [a.id, b]));
  for (const [a, b] of pairs) items.push({ z: bIndex.get(b.id)!, it: { kind: 'pair', key: 'p' + a.id + '>' + b.id, a, b, tokenText: tokenEls.has('a:' + a.id) } });
  for (const b of ins) items.push({ z: bIndex.get(b.id)!, it: { kind: 'in', key: 'i' + b.id, b, tokenText: tokenEls.has('b:' + b.id) } });
  A.forEach((a, i) => {
    if (pairByA.has(a.id)) return;
    let z = -1;
    for (let k = i + 1; k < A.length; k++) { const m = pairByA.get(A[k].id); if (m) { z = bIndex.get(m.id)! - 0.5; break; } }
    if (z === -1) z = B.length + 0.5;
    items.push({ z: z + i * 1e-4, it: { kind: 'out', key: 'o' + a.id, a, tokenText: tokenEls.has('a:' + a.id) } });
  });
  items.sort((x, y) => x.z - y.z);
  const out: Item[] = [];
  for (const { it } of items) {
    out.push(it);
    const anchor = it.kind === 'out' ? 'a:' + it.a.id : it.kind === 'pair' ? it.b.id : it.kind === 'in' ? it.b.id : '';
    const toks = tokensByB.get(anchor);
    if (toks?.length) out.push({ kind: 'tokens', key: 't' + anchor, list: toks });
  }
  return out;
}

// ============================================================================
// Item views
// ============================================================================

interface Ctx { theme: Theme }

/** Unmatched element: fade out / in in place. */
const FadeItem = memo(function FadeItem({ el, dir, theme, hideText }: { el: SlideElement; dir: 'in' | 'out'; theme: Theme; hideText: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFrame((_e, p) => {
    const o = dir === 'out' ? fadeOut(p) : fadeIn(p);
    if (ref.current) ref.current.style.opacity = String(smooth(o) * (el.opacity ?? 1));
  });
  return (
    <div ref={ref} className="mo-item" style={{ transform: boxTransform(boxOf(el)), width: el.w, height: el.h }}>
      <Side side={dir === 'out' ? 'from' : 'to'}><ElementContent el={el} theme={theme} mode="thumb" hideText={hideText} /></Side>
      {hideText && <MarkerLayer el={el} theme={theme} />}
    </div>
  );
});

/** List bullets for tokenized text (tokens carry only glyphs). */
function MarkerLayer({ el, theme }: { el: SlideElement; theme: Theme }) {
  const tb = textBodyOf(el);
  if (!tb || !/<li/i.test(tb.body.html)) return null;
  return (
    <div className="markers-only" style={{ position: 'absolute', inset: 0, ['--marker-color' as string]: resolveColor(tb.body.style.color, theme) }}>
      <TextView body={tb.body} theme={theme} w={el.w} h={el.h} inset={tb.inset} />
    </div>
  );
}

/** Morphing geometry: shape outline / text-box background. */
function GeomLayer({ a, b, ga, gb, theme, frameRef }: { a: SlideElement; b: SlideElement; ga: Geom | null; gb: Geom | null; theme: Theme; frameRef: { current: ((s: BoxState, e: number) => void) | null } }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pA = useRef<SVGPathElement>(null);
  const pB = useRef<SVGPathElement>(null);
  const gradRef = useRef<SVGLinearGradientElement & SVGRadialGradientElement>(null);
  const uid = useMemo(() => 'mg' + Math.random().toString(36).slice(2, 9), []);

  const plan = useMemo(() => {
    const G1 = ga || (gb && { ...gb, fill: { type: 'none' } as Fill, stroke: null });
    const G2 = gb || (ga && { ...ga, fill: { type: 'none' } as Fill, stroke: null });
    if (!G1 || !G2) return null;
    // geometry
    let geo: { type: 'same' } | { type: 'samples'; sa: [number, number][]; sb: [number, number][] } | { type: 'cross' };
    if (G1.kind === G2.kind) geo = { type: 'same' };
    else {
      const sa = sampleShape(G1.kind, a.w, a.h, G1.adj), sb = sampleShape(G2.kind, b.w, b.h, G2.adj);
      geo = sa && sb ? { type: 'samples', sa, sb: alignSamples(sa, sb) } : { type: 'cross' };
    }
    // paint
    const P1 = paintOf(G1.fill, theme), P2 = paintOf(G2.fill, theme);
    const paint = paintsCompatible(P1, P2) ? { type: 'lerp' as const, pair: alignPaints(P1!, P2!) } : { type: 'cross' as const };
    const s1 = strokeOf(G1.stroke, theme, G2.stroke), s2 = strokeOf(G2.stroke, theme, G1.stroke);
    const sh1 = shadowOf(a.shadow, theme, b.shadow), sh2 = shadowOf(b.shadow, theme, a.shadow);
    const shadowStatic = sameJson(sh1, sh2);
    return { G1, G2, geo, paint, s1, s2, sh1, sh2, shadowStatic, crossAll: geo.type === 'cross' || paint.type === 'cross' };
  }, [a, b, ga, gb, theme]);

  frameRef.current = (s, e) => {
    if (!plan) return;
    const svg = svgRef.current, p1 = pA.current;
    if (!svg || !p1) return;
    const w = Math.max(0.5, s.w), h = Math.max(0.5, s.h);
    svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const { G1, G2, geo, paint } = plan;
    const adj = lerp(G1.adj, G2.adj, e);
    let d1: string, d2: string | null = null;
    if (geo.type === 'same') d1 = shapePath(G1.kind, w, h, adj);
    else if (geo.type === 'samples') d1 = samplesPath(geo.sa, geo.sb, e, w, h);
    else { d1 = shapePath(G1.kind, w, h, G1.adj); d2 = shapePath(G2.kind, w, h, G2.adj); }
    p1.setAttribute('d', d1);
    const st = lerpStroke(plan.s1, plan.s2, e);
    const applyStroke = (p: SVGPathElement, strokeColor: string) => {
      p.setAttribute('stroke', st.width > 0 ? strokeColor : 'none');
      p.setAttribute('stroke-width', String(st.width));
      const da = dashArray(st.dash, st.width);
      if (da) p.setAttribute('stroke-dasharray', da); else p.removeAttribute('stroke-dasharray');
    };
    if (plan.crossAll) {
      const p2 = pB.current!;
      p2.setAttribute('d', d2 ?? d1);
      const wB = cross(e);
      p1.style.opacity = String(1 - wB);
      p2.style.opacity = String(wB);
      applyStroke(p1, plan.s1.color); applyStroke(p2, plan.s2.color);
    } else {
      applyStroke(p1, st.color);
      const pt = lerpPaint(paint.type === 'lerp' ? paint.pair[0] : (null as unknown as PaintState), paint.type === 'lerp' ? paint.pair[1] : (null as unknown as PaintState), e);
      if (pt.kind === 'solid' || pt.kind === 'none') p1.setAttribute('fill', pt.kind === 'none' ? 'none' : pt.color);
      else {
        const g = gradRef.current;
        if (g) {
          if (pt.kind === 'linear') {
            const ep = linearEndpoints(pt.angle, w, h);
            g.setAttribute('x1', String(ep.x1)); g.setAttribute('y1', String(ep.y1));
            g.setAttribute('x2', String(ep.x2)); g.setAttribute('y2', String(ep.y2));
          }
          const stops = g.children;
          for (let i = 0; i < stops.length; i++) {
            stops[i].setAttribute('offset', String(pt.stops[i].offset));
            stops[i].setAttribute('stop-color', pt.stops[i].color);
          }
        }
        p1.setAttribute('fill', `url(#${uid})`);
      }
    }
    if (!plan.shadowStatic) svg.style.filter = shadowCssFilter(lerpShadow(plan.sh1, plan.sh2, e));
  };

  if (!plan) return null;
  const evenodd = EVENODD.has(plan.G1.kind) || EVENODD.has(plan.G2.kind) ? 'evenodd' : 'nonzero';
  const gradKind = plan.paint.type === 'lerp' ? plan.paint.pair[0].kind : 'solid';
  return (
    <svg ref={svgRef} className="mo-geom" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', filter: plan.shadowStatic ? shadowCssFilter(plan.sh1) : undefined }}>
      <defs>
        {plan.crossAll && <><SvgPaint id={uid + 'a'} fill={plan.G1.fill} theme={theme} w={a.w} h={a.h} /><SvgPaint id={uid + 'b'} fill={plan.G2.fill} theme={theme} w={b.w} h={b.h} /></>}
        {!plan.crossAll && gradKind === 'linear' && <linearGradient ref={gradRef} id={uid} gradientUnits="userSpaceOnUse">{(plan.paint as { pair: PaintState[] }).pair[0].stops.map((_, i) => <stop key={i} />)}</linearGradient>}
        {!plan.crossAll && gradKind === 'radial' && <radialGradient ref={gradRef} id={uid} cx="0.5" cy="0.5" r="0.7071">{(plan.paint as { pair: PaintState[] }).pair[0].stops.map((_, i) => <stop key={i} />)}</radialGradient>}
      </defs>
      <path ref={pA} fillRule={evenodd} strokeLinejoin="round" fill={plan.crossAll ? paintRef(plan.G1.fill, theme, uid + 'a') : undefined} />
      {plan.crossAll && <path ref={pB} fillRule={evenodd} strokeLinejoin="round" fill={paintRef(plan.G2.fill, theme, uid + 'b')} />}
    </svg>
  );
}

/** Two-layer anchored text morph (objects mode). */
function TextLayers({ a, b, theme, frameRef }: { a: SlideElement; b: SlideElement; theme: Theme; frameRef: { current: ((s: BoxState, e: number) => void) | null } }) {
  const ta = textBodyOf(a), tb = textBodyOf(b);
  const lA = useRef<HTMLDivElement>(null), lB = useRef<HTMLDivElement>(null);
  const single = !!ta && !!tb && sameJson(ta.body, tb.body) && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5 && sameJson(ta.inset, tb.inset);
  const fsA = ta?.body.style.fontSize || tb?.body.style.fontSize || 1;
  const fsB = tb?.body.style.fontSize || fsA;
  const k = fsB / fsA;
  const ancA = ta ? anchorOf(ta.body) : [0, 0], ancB = tb ? anchorOf(tb.body) : ancA;

  frameRef.current = (s, e) => {
    const rotOnly = `translate(${s.x}px,${s.y}px)` + (s.rot ? ` translate(${s.w / 2}px,${s.h / 2}px) rotate(${s.rot}deg) translate(${-s.w / 2}px,${-s.h / 2}px)` : '');
    const place = (node: HTMLDivElement | null, el: SlideElement, anc: number[], sc: number) => {
      if (!node) return;
      const tx = anc[0] * s.w - sc * anc[0] * el.w, ty = anc[1] * s.h - sc * anc[1] * el.h;
      node.style.transform = `${rotOnly} translate(${tx}px,${ty}px) scale(${sc})`;
    };
    const wB = single ? 0 : !ta ? 1 : !tb ? 0 : cross(e);
    if (ta) { place(lA.current, a, ancA, lerp(1, k, e)); if (lA.current) lA.current.style.opacity = String(1 - wB); }
    if (tb && !single) { place(lB.current, b, ancB, lerp(1 / k, 1, e)); if (lB.current) lB.current.style.opacity = String(wB); }
  };
  return (
    <>
      {ta && <div ref={lA} className="mo-layer" style={{ width: a.w, height: a.h }}><TextView body={ta.body} theme={theme} w={a.w} h={a.h} inset={ta.inset} /></div>}
      {tb && !single && <div ref={lB} className="mo-layer" style={{ width: b.w, height: b.h }}><TextView body={tb.body} theme={theme} w={b.w} h={b.h} inset={tb.inset} /></div>}
    </>
  );
}

/** Same-picture morph: interpolate box, crop, corner radius and filters. */
function ImageLerp({ a, b, frameRef }: { a: ImageElement; b: ImageElement; frameRef: { current: ((s: BoxState, e: number) => void) | null } }) {
  const url = usePlaybackUrl(a.assetId); // incoming slide's clock (shared with the settled slide)
  const clipRef = useRef<HTMLDivElement>(null), imgRef = useRef<HTMLImageElement>(null);
  const fa = a.filters, fb = b.filters;
  frameRef.current = (s, e) => {
    const c = clipRef.current, im = imgRef.current;
    if (!c) return;
    c.style.width = s.w + 'px'; c.style.height = s.h + 'px';
    c.style.borderRadius = lerp(a.radius, b.radius, e) + 'px';
    if (a.mask && a.mask === b.mask) c.style.clipPath = `path("${shapePath(a.mask, s.w, s.h, 0.15)}")`;
    if (im) {
      const crop = { l: lerp(a.crop.l, b.crop.l, e), t: lerp(a.crop.t, b.crop.t, e), r: lerp(a.crop.r, b.crop.r, e), b: lerp(a.crop.b, b.crop.b, e) };
      const cs = cropStyle({ crop, w: s.w, h: s.h });
      im.style.left = cs.left + 'px'; im.style.top = cs.top + 'px'; im.style.width = cs.width + 'px'; im.style.height = cs.height + 'px';
      if (fa || fb) {
        const z = { brightness: 1, contrast: 1, saturate: 1, grayscale: 0, sepia: 0, blur: 0 };
        const A = fa || z, B = fb || z;
        im.style.filter = imageFilterCss({ filters: { brightness: lerp(A.brightness, B.brightness, e), contrast: lerp(A.contrast, B.contrast, e), saturate: lerp(A.saturate, B.saturate, e), grayscale: lerp(A.grayscale, B.grayscale, e), sepia: lerp(A.sepia, B.sepia, e), blur: lerp(A.blur, B.blur, e) } } as ImageElement) || 'none';
      }
    }
    if (a.stroke || b.stroke) {
      const t2 = 'transparent';
      const sa = a.stroke, sb = b.stroke;
      const w = lerp(sa?.width || 0, sb?.width || 0, e);
      c.style.outline = `${w}px solid ${mixColor(sa ? sa.color : t2, sb ? sb.color : t2, e)}`;
      c.style.outlineOffset = `-${w / 2}px`;
    }
  };
  return (
    <div ref={clipRef} style={{ position: 'absolute', left: 0, top: 0, overflow: 'hidden', clipPath: a.mask && a.mask !== b.mask ? undefined : undefined }}>
      {url && <img key={url} ref={imgRef} src={url} alt="" draggable={false} style={{ position: 'absolute', maxWidth: 'none', filter: imageFilterCss(a) }} />}
    </div>
  );
}

/** Generic: render A and B at their own size, stretch each to the current box, cross-fade. */
function GenericLayers({ a, b, theme, frameRef, single }: { a: SlideElement; b: SlideElement; theme: Theme; single: boolean; frameRef: { current: ((s: BoxState, e: number) => void) | null } }) {
  const lA = useRef<HTMLDivElement>(null), lB = useRef<HTMLDivElement>(null);
  frameRef.current = (s, e) => {
    const sx = s.w / Math.max(0.5, a.w), sy = s.h / Math.max(0.5, a.h);
    if (lA.current) lA.current.style.transform = `scale(${sx},${sy})`;
    if (!single) {
      const wB = cross(e);
      if (lA.current) lA.current.style.opacity = String(1 - wB);
      if (lB.current) { lB.current.style.transform = `scale(${s.w / Math.max(0.5, b.w)},${s.h / Math.max(0.5, b.h)})`; lB.current.style.opacity = String(wB); }
    }
  };
  const strip = (e: SlideElement) => ({ ...e, rot: 0, flipH: false, flipV: false, opacity: 1 } as SlideElement);
  return (
    <>
      <div ref={lA} className="mo-layer" style={{ width: a.w, height: a.h, transformOrigin: '0 0' }}><Side side="from"><ElementContent el={strip(a)} theme={theme} mode="thumb" /></Side></div>
      {!single && <div ref={lB} className="mo-layer" style={{ width: b.w, height: b.h, transformOrigin: '0 0' }}><Side side="to"><ElementContent el={strip(b)} theme={theme} mode="thumb" /></Side></div>}
    </>
  );
}

/** Lines and charts: re-render an interpolated element each frame (cheap SVG). */
function ReactiveLerp({ a, b, theme, frameRef }: { a: LineElement | ChartElement; b: LineElement | ChartElement; theme: Theme; frameRef: { current: ((s: BoxState, e: number) => void) | null } }) {
  const [el, setEl] = useState<LineElement | ChartElement>(a);
  const last = useRef(-1);
  frameRef.current = (s, e) => {
    if (Math.abs(e - last.current) < 0.004) return;
    last.current = e;
    if (a.type === 'line' && b.type === 'line') {
      setEl({
        ...a, w: s.w, h: s.h, x1: lerp(a.x1, b.x1, e), y1: lerp(a.y1, b.y1, e), x2: lerp(a.x2, b.x2, e), y2: lerp(a.y2, b.y2, e),
        curve: lerp(a.curve, b.curve, e), startArrow: e < 0.5 ? a.startArrow : b.startArrow, endArrow: e < 0.5 ? a.endArrow : b.endArrow,
        stroke: { color: mixColor(resolveColor(a.stroke.color, theme), resolveColor(b.stroke.color, theme), e), width: lerp(a.stroke.width, b.stroke.width, e), dash: e < 0.5 ? a.stroke.dash : b.stroke.dash },
        rot: 0, flipH: false, flipV: false, shadow: lerpShadowEl(a.shadow, b.shadow, e, theme),
      });
    } else if (a.type === 'chart' && b.type === 'chart') {
      setEl({
        ...b, w: s.w, h: s.h, rot: 0, shadow: lerpShadowEl(a.shadow, b.shadow, e, theme),
        series: b.series.map((sb, i) => ({ ...sb, values: sb.values.map((v, j) => lerp(a.series[i]?.values[j] ?? 0, v, e)) })),
        options: { ...b.options, fontSize: lerp(a.options.fontSize, b.options.fontSize, e) },
      });
    }
  };
  return el.type === 'line' ? <LineView el={el} theme={theme} /> : <ChartView el={el as ChartElement} theme={theme} />;
}

function chartsCompatible(a: ChartElement, b: ChartElement) {
  return a.chartType === b.chartType && a.categories.length === b.categories.length && a.series.length === b.series.length;
}

/** Shadow halfway between two elements' shadows; a missing side is the other's, fully transparent. */
function lerpShadowEl(a: Shadow | null | undefined, b: Shadow | null | undefined, e: number, theme: Theme): Shadow | null {
  const sh = lerpShadow(shadowOf(a, theme, b), shadowOf(b, theme, a), e);
  return sh && parseColor(sh.color)[3] > 0.003 ? sh : null;
}

const textish = (e: SlideElement) => e.type === 'shape' || e.type === 'text';

/** A matched pair. */
const PairItem = memo(function PairItem({ a, b, theme, tokenText }: { a: SlideElement; b: SlideElement; tokenText: boolean } & Ctx) {
  const ref = useRef<HTMLDivElement>(null);
  const geomFrame = useRef<((s: BoxState, e: number) => void) | null>(null);
  const contentFrame = useRef<((s: BoxState, e: number) => void) | null>(null);
  const markerA = useRef<HTMLDivElement>(null), markerB = useRef<HTMLDivElement>(null);
  const bA = useMemo(() => boxOf(a), [a]), bB = useMemo(() => boxOf(b), [b]);

  const ga = geomOf(a), gb = geomOf(b);
  let content: 'text' | 'image' | 'reactive' | 'generic' | 'none' = 'none';
  if (textish(a) && textish(b)) content = tokenText ? 'none' : 'text';
  else if (a.type === 'image' && b.type === 'image' && a.assetId === b.assetId && (a.mask || null) === (b.mask || null)) content = 'image';
  else if ((a.type === 'line' && b.type === 'line') || (a.type === 'chart' && b.type === 'chart' && chartsCompatible(a, b))) content = 'reactive';
  else content = 'generic';
  const genericSingle = content === 'generic' && sameJson({ ...a, x: 0, y: 0, w: 0, h: 0, rot: 0, id: 0, name: 0, opacity: 0 }, { ...b, x: 0, y: 0, w: 0, h: 0, rot: 0, id: 0, name: 0, opacity: 0 });
  const geomOn = textish(a) && textish(b) && (ga || gb);
  // Shadows the content layers don't draw themselves: glyph shadows of fill-less text, and images.
  // Interpolated (fading in/out when only one side has one) instead of popping.
  const shPlan = useMemo(() => {
    const mode = content === 'image' ? 'filter' : content === 'text' && !geomOn ? 'text' : null;
    if (!mode || (!a.shadow && !b.shadow)) return null;
    const s1 = shadowOf(a.shadow, theme, b.shadow), s2 = shadowOf(b.shadow, theme, a.shadow);
    return { mode, s1, s2 };
  }, [a, b, theme, content, geomOn]);

  useFrame((e) => {
    const s = lerpBox(bA, bB, e);
    const node = ref.current;
    if (!node) return;
    // Text content must not mirror; geometry handles flip via the container.
    node.style.opacity = String(s.opacity);
    if (geomOn) {
      node.style.transform = 'none';
      const g = node.firstElementChild as HTMLElement | null;
      if (g && geomFrame.current) { g.style.transform = boxTransform(s); geomFrame.current(s, e); }
      if (contentFrame.current) contentFrame.current(s, e);
    } else if (content === 'text') {
      node.style.transform = 'none';
      contentFrame.current?.(s, e);
    } else {
      node.style.transform = boxTransform(s);
      node.style.width = s.w + 'px'; node.style.height = s.h + 'px';
      contentFrame.current?.(s, e);
    }
    if (shPlan) {
      const sh = lerpShadow(shPlan.s1, shPlan.s2, e);
      if (shPlan.mode === 'filter') node.style.filter = shadowCssFilter(sh);
      else node.style.textShadow = sh && parseColor(sh.color)[3] > 0.003 ? `${sh.x}px ${sh.y}px ${sh.blur / 2}px ${sh.color}` : 'none';
    }
    if (tokenText) {
      const rotOnly = `translate(${s.x}px,${s.y}px)`;
      const wB = cross(e);
      if (markerA.current) { markerA.current.style.transform = rotOnly; markerA.current.style.opacity = String(1 - wB); }
      if (markerB.current) { markerB.current.style.transform = rotOnly; markerB.current.style.opacity = String(wB); }
    }
  });

  return (
    <div ref={ref} className="mo-item">
      {geomOn && <div className="mo-layer"><GeomLayer a={a} b={b} ga={ga} gb={gb} theme={theme} frameRef={geomFrame} /></div>}
      {content === 'text' && <TextLayers a={a} b={b} theme={theme} frameRef={contentFrame} />}
      {content === 'image' && <Side side="to"><ImageLerp a={a as ImageElement} b={b as ImageElement} frameRef={contentFrame} /></Side>}
      {content === 'reactive' && <ReactiveLerp a={a as LineElement} b={b as LineElement} theme={theme} frameRef={contentFrame} />}
      {content === 'generic' && <GenericLayers a={a} b={b} theme={theme} single={genericSingle} frameRef={contentFrame} />}
      {tokenText && <div ref={markerA} className="mo-layer" style={{ width: a.w, height: a.h }}><MarkerLayer el={a} theme={theme} /></div>}
      {tokenText && <div ref={markerB} className="mo-layer" style={{ width: b.w, height: b.h }}><MarkerLayer el={b} theme={theme} /></div>}
    </div>
  );
});

// ---------------- Sliders of answer fields ----------------

type SliderEl = TextElement | ShapeElement;
const hasSlider = (e: SlideElement | null): e is SliderEl => !!e && (e.type === 'text' || e.type === 'shape') && !!e.text && !!sliderOf(e.input);

/** The slider of a matched pair (or of a lone glass shape): moves, resizes and slides its knob along
 *  with its box; one that only one side has fades. */
const SliderMorph = memo(function SliderMorph({ a, b, theme }: { a: SlideElement | null; b: SlideElement | null; theme: Theme }) {
  const live = useContext(LiveCtx);
  const ref = useRef<HTMLDivElement>(null);
  const [e, setE] = useState(0);
  const A = (a ?? b)!, B = (b ?? a)!;
  const bA = useMemo(() => boxOf(A), [A]), bB = useMemo(() => boxOf(B), [B]);
  const sA = hasSlider(a) ? a : null, sB = hasSlider(b) ? b : null;
  const plan = useMemo(() => {
    const side = (el: SliderEl) => ({ look: sliderLook(el, theme, sliderLayout(el.text!, el.w, el.h, insetOf(el))), frac: knobFrac(sliderOf(el.input)!, live?.raw(el.input!.varId)) });
    const from = (sA ?? sB)!, to = (sB ?? sA)!;
    const at = (el: SliderEl, box: SlideElement) => sliderLayout(el.text!, box.w, box.h, insetOf(el));
    const pA = side(from), pB = side(to);
    return { pA, pB, lA: at(from, A), lB: at(to, B), same: sameJson(pA.look, pB.look) };
  }, [A, B, sA, sB, theme, live]);
  useFrame((k, p) => {
    const n = ref.current;
    if (!n) return;
    const s = lerpBox(bA, bB, k);
    n.style.transform = boxTransform({ ...s, sx: Math.abs(s.sx), sy: Math.abs(s.sy) }); // narrows with a box that flips, never mirrored
    n.style.width = s.w + 'px'; n.style.height = s.h + 'px';
    const seen = !a ? smooth(fadeIn(p)) : !b ? smooth(fadeOut(p)) : !sA ? cross(k) : !sB ? 1 - cross(k) : 1;
    n.style.opacity = String(s.opacity * seen);
    setE(k);
  });
  const { pA, pB, lA, lB, same } = plan;
  const l = {} as SliderLayout;
  for (const k of Object.keys(lA) as (keyof SliderLayout)[]) l[k] = lerp(lA[k], lB[k], e);
  const size = (x: typeof pA.look) => ({ ...x, fromSize: lerp(pA.look.fromSize, pB.look.fromSize, e), toSize: lerp(pA.look.toSize, pB.look.toSize, e) });
  return (
    <div ref={ref} className="mo-item mo-slider">
      <svg width="100%" height="100%" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <SliderTrack l={l} frac={lerp(pA.frac, pB.frac, e)} track={mixColor(pA.look.track, pB.look.track, e)} fill={mixColor(pA.look.fill, pB.look.fill, e)} />
        <SliderLabels l={l} look={size(pA.look)} opacity={same ? 1 : 1 - cross(e)} />
        {!same && <SliderLabels l={l} look={size(pB.look)} opacity={cross(e)} />}
      </svg>
    </div>
  );
});

// ---------------- Liquid glass through a Morph ----------------

const isGlass = (e: SlideElement | null | undefined): e is ShapeElement => !!e && e.type === 'shape' && !!e.glass;

/**
 * A glass lens during Morph. It holds its own magnified copy of the stage items beneath it,
 * driven by the same frame clock, so the view through the lens morphs along with the slide while
 * the lens itself moves, resizes and changes its settings.
 */
const GlassMorphItem = memo(function GlassMorphItem({ a, b, theme, width, height, below }: { a: ShapeElement | null; b: ShapeElement | null; theme: Theme; width: number; height: number; below: ReactNode }) {
  const A = (a ?? b)!, B = (b ?? a)!;
  const gA = A.glass ?? B.glass!, gB = B.glass ?? A.glass!; // a side without glass borrows the other's settings
  const sA = glassSettings(gA), sB = glassSettings(gB);
  const bA = useMemo(() => boxOf(A), [A]), bB = useMemo(() => boxOf(B), [B]);
  const uid = useMemo(() => 'gm' + Math.random().toString(36).slice(2, 9), []);
  const refrMax = Math.max(sA.refr, sB.refr), frostMax = Math.max(sA.frost, sB.frost);
  const mapUrl = useMemo(() => (refrMax > 0 ? displacementMap(ROUND.has(B.shape)) : ''), [refrMax, B.shape]);
  const filterOn = !!mapUrl || frostMax > 0;
  const evenodd = EVENODD.has(B.shape);
  const tintA = resolveColor(gA.tint || '#ffffff', theme), tintB = resolveColor(gB.tint || '#ffffff', theme);
  const outer = useRef<HTMLDivElement>(null), clip = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null), tint = useRef<HTMLDivElement>(null), shine = useRef<HTMLDivElement>(null), shadowBox = useRef<HTMLDivElement>(null);
  const fil = useRef<SVGFilterElement>(null), img = useRef<SVGFEImageElement>(null), disp = useRef<SVGFEDisplacementMapElement>(null), blur = useRef<SVGFEGaussianBlurElement>(null);

  // Only touch what changed since the last frame: a lens that stays put while the slide morphs
  // beneath it then costs just the redraw of its view (no new clip path, filter or layout).
  const last = useRef(new Map<string, string>());
  const put = (key: string, val: string, apply: (v: string) => void) => { if (last.current.get(key) !== val) { last.current.set(key, val); apply(val); } };
  useFrame((e, p) => {
    const s = a && b ? lerpBox(bA, bB, e) : bA;
    const o = outer.current, cl = clip.current, wr = wrap.current, inn = inner.current;
    if (!o || !cl || !wr || !inn) return;
    const m = lerp(sA.m, sB.m, e), refr = lerp(sA.refr, sB.refr, e), frost = lerp(sA.frost, sB.frost, e);
    put('tf', boxTransform(s), (v) => { o.style.transform = v; });
    put('size', `${s.w}|${s.h}`, () => { o.style.width = s.w + 'px'; o.style.height = s.h + 'px'; });
    put('op', String(a && b ? s.opacity : smooth(a ? fadeOut(p) : fadeIn(p)) * (A.opacity ?? 1)), (v) => { o.style.opacity = v; });
    const adj = lerp(A.adj, B.adj, e);
    put('clip', `${s.w}|${s.h}|${adj}`, () => { cl.style.clipPath = `path(${evenodd ? 'evenodd, ' : ''}"${shapePath(B.shape, s.w, s.h, adj)}")`; });
    const scale = refr * Math.min(s.w, s.h) * 0.32;
    const M = Math.ceil(scale / 2 + frost * 2 + 2);
    put('wrap', `${M}|${s.w}|${s.h}`, () => Object.assign(wr.style, { left: -M + 'px', top: -M + 'px', width: s.w + 2 * M + 'px', height: s.h + 2 * M + 'px' }));
    // the view: positioned by transform (no layout), magnified about the lens centre
    const flip = s.sx !== 1 || s.sy !== 1 ? `scale(${Math.sign(s.sx) || 1},${Math.sign(s.sy) || 1}) ` : '';
    put('origin', `${s.x + s.w / 2}px ${s.y + s.h / 2}px`, (v) => { inn.style.transformOrigin = v; });
    put('view', `translate(${M - s.x}px,${M - s.y}px) ${flip}${s.rot ? `rotate(${-s.rot}deg) ` : ''}scale(${m})`, (v) => { inn.style.transform = v; });
    put('filter', `${s.w}|${s.h}|${M}|${scale}|${frost}`, () => {
      fil.current?.setAttribute('width', String(s.w + 2 * M)); fil.current?.setAttribute('height', String(s.h + 2 * M));
      if (img.current) { img.current.setAttribute('x', String(M)); img.current.setAttribute('y', String(M)); img.current.setAttribute('width', String(s.w)); img.current.setAttribute('height', String(s.h)); }
      disp.current?.setAttribute('scale', String(scale));
      blur.current?.setAttribute('stdDeviation', String(frost / 2));
    });
    if (tint.current) {
      const t = tint.current;
      put('tintO', String(lerp(sA.tintAmount, sB.tintAmount, e)), (v) => { t.style.opacity = v; });
      put('tintC', tintA === tintB ? tintB : mixColor(tintA, tintB, e), (v) => { t.style.background = v; });
    }
    put('shine', `scale(${s.w / B.w},${s.h / B.h})`, (v) => { if (shine.current) shine.current.style.transform = v; if (shadowBox.current) shadowBox.current.style.transform = v; });
  });

  return (
    <div ref={outer} className="mo-item" style={{ width: B.w, height: B.h }}>
      {/* shadow from the cached image, scaled with the lens (no blur filter re-run every frame) */}
      {(B.shadow ?? A.shadow) && (
        <div ref={shadowBox} style={{ position: 'absolute', left: 0, top: 0, width: B.w, height: B.h, transformOrigin: '0 0' }}>
          <GlassShadow el={B.shadow ? B : { ...B, shadow: A.shadow }} d={shapePath(B.shape, B.w, B.h, B.adj)} theme={theme} evenodd={evenodd} />
        </div>
      )}
      <div ref={clip} style={{ position: 'absolute', inset: 0 }}>
        <div ref={wrap} style={{ position: 'absolute', filter: filterOn ? `url(#${uid})` : undefined }}>
          <MirrorCtx.Provider value={true}>
            <div ref={inner} aria-hidden style={{ position: 'absolute', left: 0, top: 0, width, height }}>{below}</div>
          </MirrorCtx.Provider>
        </div>
        <div ref={tint} style={{ position: 'absolute', inset: 0, background: tintB }} />
      </div>
      <div ref={shine} style={{ position: 'absolute', left: 0, top: 0, width: B.w, height: B.h, transformOrigin: '0 0' }}>
        <Shine el={B} glass={gB} d={shapePath(B.shape, B.w, B.h, B.adj)} theme={theme} evenodd={evenodd} uid={uid + 's'} />
      </div>
      {filterOn && (
        <svg width={0} height={0} style={{ position: 'absolute' }}>
          <filter ref={fil} id={uid} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x={0} y={0} width={B.w} height={B.h} colorInterpolationFilters="sRGB">
            {mapUrl ? (
              <>
                <feImage ref={img} href={mapUrl} preserveAspectRatio="none" result="map" />
                <feDisplacementMap ref={disp} in="SourceGraphic" in2="map" scale={0} xChannelSelector="R" yChannelSelector="G" result="bent" />
                {frostMax > 0 && <feGaussianBlur ref={blur} in="bent" stdDeviation={0} />}
              </>
            ) : <feGaussianBlur ref={blur} in="SourceGraphic" stdDeviation={0} />}
          </filter>
        </svg>
      )}
    </div>
  );
});

/** The text of a glass shape (the lens itself draws none), unless its words travel on their own. */
const LensText = memo(function LensText({ a, b, theme }: { a: ShapeElement | null; b: ShapeElement | null; theme: Theme }) {
  const ref = useRef<HTMLDivElement>(null);
  const textFrame = useRef<((s: BoxState, e: number) => void) | null>(null);
  const A = (a ?? b)!, B = (b ?? a)!;
  const bA = useMemo(() => boxOf(A), [A]), bB = useMemo(() => boxOf(B), [B]);
  useFrame((e, p) => {
    const s = lerpBox(bA, bB, e);
    if (ref.current) ref.current.style.opacity = String(s.opacity * (!a ? smooth(fadeIn(p)) : !b ? smooth(fadeOut(p)) : 1));
    textFrame.current?.(s, e);
  });
  return <div ref={ref} className="mo-item"><TextLayers a={A} b={B} theme={theme} frameRef={textFrame} /></div>;
});

/** Axis-aligned area a stage item covers during the transition (for "is it under the lens?"). */
function itemArea(it: Item): Box | null {
  const box = (e: SlideElement) => aabb({ x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot || 0 });
  const union = (r: Box[]) => {
    if (!r.length) return null;
    const x0 = Math.min(...r.map((q) => q.x)), y0 = Math.min(...r.map((q) => q.y));
    return { x: x0, y: y0, w: Math.max(...r.map((q) => q.x + q.w)) - x0, h: Math.max(...r.map((q) => q.y + q.h)) - y0 };
  };
  switch (it.kind) {
    case 'pair': return union([box(it.a), box(it.b)]);
    case 'in': return box(it.b);
    case 'out': return box(it.a);
    case 'tokens': return union(it.list.flatMap((t) => [t.a, t.b].filter(Boolean).map((k) => ({ x: k!.x, y: k!.y, w: k!.w, h: k!.h }))));
  }
}
const overlaps = (p: Box, q: Box) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

// letter-spacing is in em, so it scales with the glyphs and doesn't need a second copy either
const noSize = (css: string) => css.replace(/font-size:[^;]*;?/, '').replace(/letter-spacing:[^;]*;?/, '');
const fontPx = (css: string) => { const m = /font-size:([\d.]+)px/.exec(css); return m ? parseFloat(m[1]) : 0; };

/** Floating glyph / word clones. */
const TokenItem = memo(function TokenItem({ list }: { list: TokenAnim[] }) {
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const refsB = useRef<(HTMLSpanElement | null)[]>([]);
  const meta = useMemo(() => list.map((t) => {
    // Same glyphs at another size: one span, scaled. Anything else cross-fades two spans.
    const sizeOnly = !!(t.a && t.b && t.a.text === t.b.text && noSize(t.a.css) === noSize(t.b.css));
    const twoStyles = !!(t.a && t.b && !sizeOnly && (t.a.css !== t.b.css || t.a.text !== t.b.text));
    const fa = t.a && fontPx(t.a.css), fb = t.b && fontPx(t.b.css);
    return { twoStyles, colorLerp: !!(t.a && t.b && !twoStyles && t.a.color !== t.b.color), k: sizeOnly && fa && fb ? fb / fa : null, fb };
  }), [list]);
  /** End frame: lay each glyph out like ordinary text (no transform, no layer) at its final size, so it is
   *  drawn with the same pixel snapping as the slide's own text. Glyphs on their own GPU layer can land
   *  a pixel off, which made thin glyphs like dashes visibly hop at the handover. */
  const settle = (n: HTMLSpanElement, tok: Token, fontSize?: number) => {
    n.dataset.settled = '1';
    n.style.transform = 'none';
    n.style.willChange = 'auto';
    n.style.left = tok.x + 'px';
    n.style.top = tok.y + 'px';
    if (fontSize) n.style.fontSize = fontSize + 'px';
    n.style.color = tok.color;
    n.style.opacity = '1';
  };
  useFrame((e, p) => {
    if (p >= 1) {
      for (let i = 0; i < list.length; i++) {
        const t = list[i], n = refs.current[i];
        if (!n) continue;
        if (!t.b) { n.style.opacity = '0'; continue; }
        if (t.a && meta[i].twoStyles) { n.style.opacity = '0'; const nb = refsB.current[i]; if (nb) settle(nb, t.b); continue; }
        settle(n, t.b, t.a && meta[i].k != null && meta[i].k !== 1 ? meta[i].fb || undefined : undefined);
      }
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const t = list[i], n = refs.current[i];
      if (!n) continue;
      // Scrubbed back from the end frame (preview): undo the settled layout.
      for (const m of [n, refsB.current[i]]) {
        if (!m?.dataset.settled) continue;
        delete m.dataset.settled;
        m.style.left = m.style.top = m.style.willChange = m.style.fontSize = '';
        m.style.color = (m === n ? (t.a || t.b)! : t.b!).color;
      }
      if (t.a && t.b) {
        const x = lerp(t.a.x, t.b.x, e), y = lerp(t.a.y, t.b.y, e);
        const k = meta[i].k ?? t.b.h / Math.max(0.01, t.a.h);
        const sA = lerp(1, k, e);
        n.style.transform = `translate(${x}px,${y}px) scale(${sA})`;
        if (meta[i].colorLerp) n.style.color = mixColor(t.a.color, t.b.color, e);
        if (meta[i].twoStyles) {
          const nb = refsB.current[i];
          const wB = cross(e);
          n.style.opacity = String(1 - wB);
          if (nb) { nb.style.transform = `translate(${x}px,${y}px) scale(${lerp(1 / k, 1, e)})`; nb.style.opacity = String(wB); }
        }
      } else {
        const tok = (t.a || t.b)!;
        let dx = 0, dy = 0;
        if (t.fromBox) {
          const [A, B] = t.fromBox;
          const s = lerpBox(A, B, e);
          // A-token: rides from A box position; B-token: rides toward B box position
          if (t.a) { dx = s.x - A.x; dy = s.y - A.y; } else { dx = s.x - B.x; dy = s.y - B.y; }
        }
        n.style.transform = `translate(${tok.x + dx}px,${tok.y + dy}px)`;
        n.style.opacity = String(smooth(t.a ? fadeOut(p) : fadeIn(p)));
      }
    }
  });
  return (
    <>
      {list.map((t, i) => {
        const tok = (t.a || t.b)!;
        return (
          <span key={i}>
            <span ref={(n) => { refs.current[i] = n; }} className="mo-tok" style={{ ...cssText(tok.css, tok.color), lineHeight: tok.h + 'px' }}>{tok.text}</span>
            {meta[i].twoStyles && <span ref={(n) => { refsB.current[i] = n; }} className="mo-tok" style={{ ...cssText(t.b!.css, t.b!.color), lineHeight: t.b!.h + 'px' }}>{t.b!.text}</span>}
          </span>
        );
      })}
    </>
  );
});

const cssCache = new Map<string, Record<string, string>>();
function cssText(css: string, color: string): Record<string, string> {
  let o = cssCache.get(css);
  if (!o) {
    o = {};
    for (const decl of css.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      const k = decl.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      o[k] = decl.slice(i + 1).trim();
    }
    cssCache.set(css, o);
  }
  return { ...o, color };
}

/** Slide background: lerp when both solid, otherwise cross-fade. */
function BgItem({ from, to, theme }: { from: Slide; to: Slide; theme: Theme }) {
  const fa = slideBackground(from, theme), fb = slideBackground(to, theme);
  const same = sameJson(fa, fb);
  const solid = fa.type === 'solid' && fb.type === 'solid';
  const ref = useRef<HTMLDivElement>(null);
  const ca = fa.type === 'solid' ? resolveColor(fa.color, theme) : '', cb = fb.type === 'solid' ? resolveColor(fb.color, theme) : '';
  useFrame((e) => {
    const n = ref.current;
    if (!n || same) return;
    if (solid) n.style.background = mixColor(ca, cb, e);
    else n.style.opacity = String(e);
  });
  if (same) return <SlideBackground fill={fa} theme={theme} />;
  if (solid) return <div ref={ref} style={{ position: 'absolute', inset: 0, background: ca }} />;
  return (
    <>
      <SlideBackground fill={fa} theme={theme} />
      <div ref={ref} style={{ position: 'absolute', inset: 0, opacity: 0 }}><SlideBackground fill={fb} theme={theme} /></div>
    </>
  );
}

// ============================================================================
// Stage
// ============================================================================

export interface MorphStageProps {
  from: Slide;
  to: Slide;
  theme: Theme;
  width: number;
  height: number;
  duration: number;
  easingName?: string;
  mode: MorphMode;
  /** Slide DOM roots used to measure text for Words/Characters (element or lazy getter). */
  fromRoot?: HTMLElement | null | (() => HTMLElement | null);
  toRoot?: HTMLElement | null | (() => HTMLElement | null);
  fromHidden?: Set<string> | null;
  toHidden?: Set<string> | null;
  /** Called when finished, with the time (performance.now clock) the morph's timeline ended. */
  onDone: (endedAt?: number) => void;
  /** Clock start (performance.now clock) when it should run on from an earlier moment, so a
   *  hand-off that took a frame or two catches up instead of pausing. Default: when it starts. */
  startAt?: number;
  /** For tests / scrubbing: fixed progress (0..1), disables the clock. */
  fixedProgress?: number;
  /** false = pre-built and parked at frame 0 (armed); the clock starts when it turns true. */
  running?: boolean;
  /** GIF playback URLs of the outgoing / incoming slide (continuous animation through the morph). */
  fromGifs?: Map<string, string> | null;
  toGifs?: Map<string, string> | null;
}

/** Most a chained transition will jump ahead to catch up with its timeline. */
export const CATCH_UP_MS = 150;

const resolveRoot = (r: MorphStageProps['fromRoot']) => (typeof r === 'function' ? r() : r ?? null);

/** A slide with its filled-in answer fields showing their answers. */
function withAnswers(s: Slide, live: LiveScope | null): Slide {
  if (!live?.show || !live.inputs.size) return s;
  let changed = false;
  const map = (els: SlideElement[]): SlideElement[] => {
    const out = els.map((e) => {
      if (e.type === 'group') { const c = map(e.children); return c === e.children ? e : { ...e, children: c }; }
      return shownElement(e, live);
    });
    if (out.every((x, i) => x === els[i])) return els;
    changed = true;
    return out;
  };
  const els = map(s.elements);
  return changed ? { ...s, elements: els } : s;
}

export function MorphStage(props: MorphStageProps) {
  const live = useContext(LiveCtx);
  const from = useMemo(() => withAnswers(props.from, live), [props.from, live]);
  const to = useMemo(() => withAnswers(props.to, live), [props.to, live]);
  // the copies drawn here are only pictures: answer fields can't be typed into
  const liveCopy = useMemo(() => (live ? { ...live, canEdit: false } : null), [live]);
  const { theme, width, height, duration, mode, onDone } = props;
  const fns = useRef(new Set<FrameFn>());
  const [plan, setPlan] = useState<Item[] | null>(null);
  const ctx = useMemo(() => ({ add(fn: FrameFn) { fns.current.add(fn); return () => { fns.current.delete(fn); }; } }), []);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const sides = useMemo(() => ({ from: props.fromHidden ?? null, to: props.toHidden ?? null, fromGifs: props.fromGifs ?? null, toGifs: props.toGifs ?? null }), [props.fromHidden, props.toHidden, props.fromGifs, props.toGifs]);

  // Measure + plan before first paint.
  useLayoutEffect(() => {
    setPlan(buildPlan(from, to, mode, width, resolveRoot(props.fromRoot), resolveRoot(props.toRoot), props.fromHidden, props.toHidden));
  }, [from, to, mode]); // eslint-disable-line

  useLayoutEffect(() => {
    if (!plan) return;
    const ease = getEasing(props.easingName);
    if (props.fixedProgress != null) {
      const p = props.fixedProgress;
      const apply = () => fns.current.forEach((f) => f(ease(p), p));
      apply();
      const r = requestAnimationFrame(apply); // after StrictMode effect replays (dev)
      return () => cancelAnimationFrame(r);
    }
    let raf = 0;
    const now0 = performance.now();
    const start = props.startAt != null ? Math.min(now0, Math.max(props.startAt, now0 - CATCH_UP_MS)) : now0;
    // Paint the first frame synchronously so the first browser paint is already correct (frame 0,
    // or further on when it's catching up with a chain it continues).
    const p0 = props.running === false || duration <= 0 ? 0 : Math.min(0.999, (now0 - start) / duration);
    fns.current.forEach((f) => f(ease(p0), p0));
    if (props.running === false) return;
    if (duration <= 0) { doneRef.current(start); return; }
    let finished = false;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const e = ease(p);
      fns.current.forEach((f) => f(e, p));
      // Let the exact end frame paint before handing over to the slide, so nothing moves at the switch.
      if (p >= 1) { raf = requestAnimationFrame(() => { finished = true; doneRef.current(start + duration); }); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { if (!finished) cancelAnimationFrame(raf); };
  }, [plan, duration, props.fixedProgress, props.running]); // eslint-disable-line

  let content: ReactNode = null;
  if (plan) {
    const plain = (it: Item, key: string) => {
      switch (it.kind) {
        case 'pair': {
          const pair = <PairItem key={key} a={it.a} b={it.b} theme={theme} tokenText={it.tokenText} />;
          // (objects of two different kinds are drawn whole by PairItem, sliders included)
          return textish(it.a) && textish(it.b) && (hasSlider(it.a) || hasSlider(it.b)) ? <Fragment key={key}>{pair}<SliderMorph a={it.a} b={it.b} theme={theme} /></Fragment> : pair;
        }
        case 'out': return <FadeItem key={key} el={it.a} dir="out" theme={theme} hideText={it.tokenText} />;
        case 'in': return <FadeItem key={key} el={it.b} dir="in" theme={theme} hideText={it.tokenText} />;
        case 'tokens': return <TokenItem key={key} list={it.list} />;
      }
    };
    content = plan.map((it, i) => {
      const ga = it.kind === 'pair' || it.kind === 'out' ? it.a : null, gb = it.kind === 'pair' || it.kind === 'in' ? it.b : null;
      const glassA = isGlass(ga) ? ga : null, glassB = isGlass(gb) ? gb : null;
      if (!glassA && !glassB) return plain(it, it.key);
      // Glass lens: its own copy of the background and of the items beneath it that it can cover.
      const lensArea = itemArea(it)!;
      const below = [<BgItem key="bg" from={from} to={to} theme={theme} />];
      for (let k = 0; k < i; k++) { const r = itemArea(plan[k]); if (r && overlaps(r, lensArea)) below.push(plain(plan[k], 'g' + plan[k].key)!); }
      // (a pair where only one side is glass still morphs its box; the glass settings come from the glass side)
      const sa = ga?.type === 'shape' ? ga : null, sb = gb?.type === 'shape' ? gb : null;
      if ((ga && !sa) || (gb && !sb)) return plain(it, it.key);
      const lens = <GlassMorphItem key={it.key} a={sa} b={sb} theme={theme} width={width} height={height} below={below} />;
      const words = it.kind !== 'tokens' && !it.tokenText && ((sa && textBodyOf(sa)) || (sb && textBodyOf(sb)));
      const slides = hasSlider(sa) || hasSlider(sb);
      return words || slides ? <Fragment key={it.key}>{lens}{words && <LensText a={sa} b={sb} theme={theme} />}{slides && <SliderMorph a={sa} b={sb} theme={theme} />}</Fragment> : lens;
    });
  }

  return (
    <LiveCtx.Provider value={liveCopy}>
    <SidesCtx.Provider value={sides}>
    <FrameCtx.Provider value={ctx}>
      <div className="slide morph-stage" style={{ position: 'absolute', left: 0, top: 0, width, height, ...themeVars(theme) }}>
        <BgItem from={from} to={to} theme={theme} />
        {content}
      </div>
    </FrameCtx.Provider>
    </SidesCtx.Provider>
    </LiveCtx.Provider>
  );
}
