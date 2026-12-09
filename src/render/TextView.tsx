import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import type { TextBody, Theme } from '../model/types';
import { useFontEpoch } from './fontLoad';
import { resolveColor, resolveFont } from '../model/util';
import { useLiveHtml } from './live';

/** Where a tight box's text sits when the box is wider than it. */
export const alignSelf = (a: string) => (a === 'center' ? 'center' : a === 'right' ? 'flex-end' : 'flex-start');

export function textBoxStyle(body: TextBody, w: number, h: number, inset?: [number, number, number, number]): CSSProperties {
  const [it, ir, ib, il] = inset || [0, 0, 0, 0];
  const [pt, pr, pb, pl] = body.padding;
  return {
    position: 'absolute',
    left: il * w, top: it * h, width: w * (1 - il - ir), height: h * (1 - it - ib),
    paddingTop: pt, paddingRight: pr, paddingBottom: pb, paddingLeft: pl,
    display: 'flex', flexDirection: 'column',
    justifyContent: body.vAlign === 'middle' ? 'center' : body.vAlign === 'bottom' ? 'flex-end' : 'flex-start',
    boxSizing: 'border-box',
  };
}

export function textContentStyle(body: TextBody, theme: Theme): CSSProperties {
  const s = body.style;
  const deco = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ');
  return {
    fontFamily: resolveFont(s.fontFamily, theme),
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    fontStyle: s.italic ? 'italic' : 'normal',
    textDecoration: deco || 'none',
    color: resolveColor(s.color, theme),
    textAlign: s.align,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing ? `${s.letterSpacing / 100}em` : undefined,
    textTransform: s.textTransform !== 'none' ? s.textTransform : undefined,
    ['--pspace' as string]: `${s.paragraphSpacing}px`,
    columnCount: body.columns && body.columns > 1 ? body.columns : undefined,
    columnGap: body.columns && body.columns > 1 ? '1.2em' : undefined,
    // hug: lines only break where typed, and the box is sized to the text (Canvas measures it)
    width: body.autofit === 'hug' ? 'max-content' : '100%',
    flexShrink: 0,
    overflowWrap: body.autofit === 'hug' ? 'normal' : 'break-word',
    whiteSpace: body.autofit === 'hug' ? 'pre' : 'pre-wrap',
  };
}

/** "Shrink Text on Overflow": scale a text block down until it fits its box. Returns the scale. */
export function fitZoom(el: HTMLElement, body: TextBody, h: number, inset?: [number, number, number, number]): number {
  const [pt, , pb] = body.padding;
  const avail = h * (1 - (inset ? inset[0] + inset[2] : 0)) - pt - pb;
  // Measure at scale 1, then refine (reflow changes height non-linearly).
  // Measure the real rendered height (post-zoom) in slide units: getBoundingClientRect
  // includes ancestor transforms, so divide by the box's own scale factor.
  const box = el.parentElement!;
  const k = box.getBoundingClientRect().height / Math.max(1, box.offsetHeight) || 1;
  const fits = (z: number) => { el.style.zoom = String(z); return el.getBoundingClientRect().height / k <= avail + 0.5; };
  let s = 1;
  if (!fits(1)) {
    // Wrapping changes non-linearly with size → binary-search the largest scale that fits.
    let lo = 0.15, hi = 1;
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    s = Math.floor(lo * 1000) / 1000;
  }
  el.style.zoom = s === 1 ? '' : String(s); // keep in sync with what React renders
  return s;
}

interface Props {
  body: TextBody;
  theme: Theme;
  w: number;
  h: number;
  inset?: [number, number, number, number];
  contentRef?: Ref<HTMLDivElement>;
  textShadow?: string;
  /** Text that can change during the show (an answer field): keep its alignment whatever its length. */
  live?: boolean;
}

export const TextView = memo(function TextView({ body, theme, w, h, inset, contentRef, textShadow, live }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const shrink = body.autofit === 'shrink';
  const fontEpoch = useFontEpoch();
  const html = useLiveHtml(body.html);

  useLayoutEffect(() => {
    if (!shrink) { if (fit !== 1) setFit(1); return; }
    const el = ref.current;
    if (!el) return;
    const s = fitZoom(el, body, h, inset);
    if (Math.abs(s - fit) > 0.005) setFit(s);
  }, [shrink, html, body.style, body.padding, w, h, inset, shrink && fontEpoch]); // eslint-disable-line

  const style = textContentStyle(body, theme);
  if (fit !== 1) {
    (style as Record<string, unknown>).zoom = fit;
  }
  if (textShadow) style.textShadow = textShadow;

  const boxStyle = textBoxStyle(body, w, h, inset);
  const changing = live || html !== body.html;
  // A box sized tightly around its text while editing: a live value that comes out longer or
  // shorter than the preview stays centred (or right-aligned) instead of hanging off the left.
  if (changing && body.autofit === 'hug') boxStyle.alignItems = alignSelf(body.style.align);
  return (
    <div className="tb-box" style={boxStyle}>
      <div
        // a new value is a fresh node, so a typing or letter build still holding the old one can't put stale text back
        key={changing ? html : undefined}
        ref={(n) => {
          (ref as { current: HTMLDivElement | null }).current = n;
          if (typeof contentRef === 'function') contentRef(n);
          else if (contentRef) (contentRef as { current: HTMLDivElement | null }).current = n;
        }}
        className="tb"
        style={style}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
});
