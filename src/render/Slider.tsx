import { useContext, useEffect, useRef, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import type { ShapeElement, TextElement, Theme } from '../model/types';
import { live } from '../engine/live';
import { knobFrac, insetOf, sliderLayout, sliderOf, sliderText, valueAt, type SliderLayout, type SliderSpec } from '../engine/slider';
import { resolveColor, resolveFont, withAlpha, parseColor } from '../model/util';
import { LiveCtx, useLiveVersion } from './live';

// ============================================================================
// The slider of an answer field: its picture (the same everywhere: editor, thumbnails, show,
// audience window, Morph, PDF) and dragging it during the show.
//
// It never takes the keyboard: after a drag, → still moves the show on. Exact numbers are typed,
// like in any other number field.
// ============================================================================

// ---------- Picture ----------

export interface SliderLook { ink: string; track: string; fill: string; font: string; from: string; to: string; fromSize: number; toSize: number }

/** Colours and end labels. On a filled box the slider is in the text colour, which is sure to stand out there. */
export function sliderLook(el: TextElement | ShapeElement, theme: Theme, l: SliderLayout): SliderLook {
  const s = sliderOf(el.input)!, st = el.text!.style;
  const ink = resolveColor(st.color, theme);
  const plain = el.fill.type === 'none' && !(el.type === 'shape' && el.glass);
  const from = sliderText(s, s.from, el.input!.format), to = sliderText(s, s.to, el.input!.format);
  // long labels get smaller rather than running into each other
  const room = (l.right - l.left) * 0.47;
  const fit = (t: string) => Math.min(l.label, room / Math.max(1, t.length * 0.62));
  return {
    ink, track: withAlpha(ink, parseColor(ink)[3] * 0.24), fill: plain ? resolveColor('@accent1', theme) : ink,
    font: resolveFont(st.fontFamily, theme), from, to, fromSize: fit(from), toSize: fit(to),
  };
}

const svgStyle: CSSProperties = { position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' };

export function SliderTrack({ l, frac, track, fill }: { l: SliderLayout; frac: number; track: string; fill: string }) {
  const x = l.x0 + (l.x1 - l.x0) * frac;
  return (
    <>
      <line x1={l.x0} x2={l.x1} y1={l.y} y2={l.y} stroke={track} strokeWidth={l.t} strokeLinecap="round" />
      {frac > 0 && <line x1={l.x0} x2={x} y1={l.y} y2={l.y} stroke={fill} strokeWidth={l.t} strokeLinecap="round" />}
      {/* soft edge without a blur filter (cheap on slow computers) */}
      <circle cx={x} cy={l.y + l.r * 0.09} r={l.r * 1.07} fill="rgba(0,0,0,.12)" />
      <circle className="slider-knob" cx={x} cy={l.y} r={l.r} fill="#fff" stroke="rgba(0,0,0,.2)" strokeWidth={Math.max(1, l.r * 0.05)} />
    </>
  );
}

export function SliderLabels({ l, look, opacity }: { l: SliderLayout; look: SliderLook; opacity?: number }) {
  return (
    <g fill={look.ink} fontFamily={look.font} fontWeight={500} opacity={0.75 * (opacity ?? 1)}>
      <text x={l.left} y={l.ly} fontSize={look.fromSize}>{look.from}</text>
      <text x={l.right} y={l.ly} fontSize={look.toSize} textAnchor="end">{look.to}</text>
    </g>
  );
}

/** The slider as it stands now. */
export function FieldSlider({ el, theme }: { el: TextElement | ShapeElement; theme: Theme }) {
  const ctx = useContext(LiveCtx);
  useLiveVersion(!!ctx?.show);
  const s = sliderOf(el.input);
  if (!s || !el.text) return null;
  const l = sliderLayout(el.text, el.w, el.h, insetOf(el)), look = sliderLook(el, theme, l);
  return (
    <svg className="field-slider" width={el.w} height={el.h} style={svgStyle}>
      <SliderTrack l={l} frac={knobFrac(s, ctx?.raw(el.input!.varId))} track={look.track} fill={look.fill} />
      <SliderLabels l={l} look={look} />
    </svg>
  );
}

// ---------- Dragging ----------

let drag: { owner: object; pointer: number; offset: number; cancel: () => void } | null = null;
let dragEnded = -Infinity, dragCancelled = -Infinity, clickPending = false;

/** Being dragged, or just put back with Esc (which can also make the browser leave full screen). */
export const sliding = () => !!drag || performance.now() - dragCancelled < 1000;

if (typeof window !== 'undefined') {
  // The click that follows a drag belongs to the slider, wherever the pointer was let go: it
  // mustn't move the show on.
  window.addEventListener('click', (e) => {
    const mine = clickPending && performance.now() - dragEnded < 500;
    clickPending = false;
    if (mine) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener('pointerdown', () => { if (!drag) clickPending = false; }, true);
  // Registered once, before any slideshow's own keys: Esc puts the slider back instead of ending the show.
  window.addEventListener('keydown', (e) => {
    if (!drag) return;
    if (e.key === 'Escape') { drag.cancel(); dragCancelled = performance.now(); }
    else if (e.key !== 'Tab' && !/^[0-9.$€£¥₹]$/.test(e.key)) return; // moving on mid-drag is fine, typing into it isn't
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

/** Transparent strip over a slider that drags it. Its two marks sit at the ends of the knob's path,
 *  so it works at any size, angle or zoom. */
export function SliderStrip({ spec, varId, knob, x0, x1, className, style }: { spec: SliderSpec; varId: string; /** Knob radius as a part of the path's length. */ knob: number; x0: CSSProperties['left']; x1: CSSProperties['right']; className?: string; style?: CSSProperties }) {
  const a = useRef<HTMLSpanElement>(null), b = useRef<HTMLSpanElement>(null);
  const me = useRef({}).current;
  useEffect(() => () => { if (drag?.owner === me) drag = null; }, [me]);

  const along = (e: RPointerEvent) => {
    const p = a.current!.getBoundingClientRect(), q = b.current!.getBoundingClientRect();
    const dx = q.left - p.left, dy = q.top - p.top, len = dx * dx + dy * dy;
    return len ? ((e.clientX - p.left) * dx + (e.clientY - p.top) * dy) / len : 0;
  };
  const put = (frac: number) => live.set(varId, sliderText(spec, valueAt(spec, frac)));
  const end = (e: RPointerEvent) => {
    if (drag?.owner !== me || drag.pointer !== e.pointerId) return;
    drag = null;
    dragEnded = performance.now();
  };
  const mark: CSSProperties = { position: 'absolute', top: '50%', width: 0, height: 0 };
  return (
    <div className={'live-slider ' + (className || '')} style={style} aria-hidden
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || drag) return;
        // finish what's being typed first, so it can't overwrite the slider afterwards
        const f = document.activeElement;
        if (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) f.blur();
        const before = live.get(varId) ?? '';
        const at = along(e), now = knobFrac(spec, before);
        const node = e.currentTarget, pointer = e.pointerId;
        // taking hold of the knob off-centre doesn't move it
        drag = {
          owner: me, pointer, offset: Math.abs(at - now) <= knob ? now - at : 0,
          cancel: () => { live.set(varId, before); drag = null; dragEnded = Infinity; try { node.releasePointerCapture(pointer); } catch { /* already gone */ } },
        };
        clickPending = true;
        dragEnded = Infinity; // until it's let go
        try { node.setPointerCapture(pointer); } catch { /* not a real pointer */ }
        put(at + drag.offset);
      }}
      onPointerMove={(e) => { if (drag?.owner === me && drag.pointer === e.pointerId) put(along(e) + drag.offset); }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onContextMenu={(e) => { if (drag) { e.preventDefault(); e.stopPropagation(); } }}>
      <span ref={a} style={{ ...mark, left: x0 }} />
      <span ref={b} style={{ ...mark, right: x1 }} />
    </div>
  );
}
