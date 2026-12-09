import { scaleOf } from '../model/groupGeom';
import { Component, createContext, memo, useContext, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { isAnimated, stillUrl } from './animatedImages';
import type {
  Slide, SlideElement, Theme, ShapeElement, TextElement, ImageElement, LineElement, TableElement, MediaElement, GroupElement, Fill, ArrowHead,
} from '../model/types';
import { shapePath, EVENODD, textInset } from '../model/shapes';
import { resolveColor, resolveFont } from '../model/util';
import { fillCss, linearEndpoints, dashArray, shadowFilter, shadowBox, shadowText, strokeCss } from './fill';
import { TextView } from './TextView';
import { ChartView } from './ChartView';
import { useAssetUrl } from './useAsset';
import { GlassView } from './Glass';
import { LiveCtx, useLiveHtml, useShownElement } from './live';
import { AnswerField } from './AnswerField';
import { FieldSlider } from './Slider';
import { fieldBody, sliderOf } from '../engine/slider';

export type RenderMode = 'edit' | 'thumb' | 'present';

/** Element ids hidden by pending builds — reaches children inside groups too. */
export const HiddenCtx = createContext<Set<string> | null>(null);
/** Render animated images (GIFs) as a still first frame — set by slide thumbnails. */
export const StillCtx = createContext(false);
/** Slideshow playback URLs for animated images (assetId → URL with its own animation clock). */
export const GifCtx = createContext<Map<string, string> | null>(null);

/** Asset URL for display: the slideshow's playback URL for GIFs when one is provided. */
export function usePlaybackUrl(assetId: string | null | undefined): string | null {
  const url = useAssetUrl(assetId);
  const gifs = useContext(GifCtx);
  return (assetId && gifs?.get(assetId)) || url;
}
/** The slide being rendered (liquid glass shows what lies beneath it). */
export const SlideCtx = createContext<{ slide: Slide; width: number; height: number; mode: RenderMode } | null>(null);
/** Inside a glass lens's copy of the slide: no ids (hit-testing and builds must find the real objects) and no nested lenses. */
export const MirrorCtx = createContext(false);
/** Element whose text is being edited in an overlay (its own text is hidden). */
export const EditingTextCtx = createContext<string | null>(null);

export interface ElementViewProps {
  el: SlideElement;
  theme: Theme;
  mode: RenderMode;
  /** Hide the text of this element (it is being edited in an overlay). */
  hideText?: boolean;
}

export function elementTransform(el: Pick<SlideElement, 'rot' | 'flipH' | 'flipV'>): string | undefined {
  const parts: string[] = [];
  if (el.rot) parts.push(`rotate(${el.rot}deg)`);
  if (el.flipH || el.flipV) parts.push(`scale(${el.flipH ? -1 : 1},${el.flipV ? -1 : 1})`);
  return parts.length ? parts.join(' ') : undefined;
}

export function elementBoxStyle(el: SlideElement): CSSProperties {
  return {
    position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h,
    transform: elementTransform(el), opacity: el.opacity < 1 ? el.opacity : undefined,
  };
}

// ---------------- SVG paint (fill → defs + paint ref) ----------------

export function SvgPaint({ id, fill, theme, w, h }: { id: string; fill: Fill; theme: Theme; w: number; h: number }): ReactNode {
  if (fill.type === 'gradient') {
    const stops = [...fill.stops].sort((a, b) => a.offset - b.offset).map((s, i) => <stop key={i} offset={s.offset} stopColor={resolveColor(s.color, theme)} />);
    if (fill.kind === 'radial') return <radialGradient id={id} cx="0.5" cy="0.5" r="0.7071">{stops}</radialGradient>;
    const e = linearEndpoints(fill.angle, w, h);
    return <linearGradient id={id} gradientUnits="userSpaceOnUse" {...e}>{stops}</linearGradient>;
  }
  if (fill.type === 'image') return <ImagePattern id={id} fill={fill} w={w} h={h} />;
  return null;
}

function ImagePattern({ id, fill, w, h }: { id: string; fill: Extract<Fill, { type: 'image' }>; w: number; h: number }) {
  const url = useAssetUrl(fill.assetId);
  const par = fill.fit === 'cover' ? 'xMidYMid slice' : fill.fit === 'contain' ? 'xMidYMid meet' : 'none';
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={w} height={h}>
      {url && <image href={url} width={w} height={h} preserveAspectRatio={par} opacity={fill.opacity ?? 1} />}
    </pattern>
  );
}

export function paintRef(fill: Fill, theme: Theme, id: string): string {
  if (fill.type === 'none') return 'none';
  if (fill.type === 'solid') return resolveColor(fill.color, theme);
  return `url(#${id})`;
}

// ---------------- Shapes ----------------

const ShapeView = memo(function ShapeView({ el, theme, hideText }: { el: ShapeElement; theme: Theme; hideText?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const d = shapePath(el.shape, el.w, el.h, el.adj);
  const s = el.stroke;
  if (el.glass) return (
    <>
      <GlassView el={el} d={d} theme={theme} evenodd={EVENODD.has(el.shape)} />
      {el.text && !hideText && <FlipFix el={el}><TextView body={fieldBody(el)!} theme={theme} w={el.w} h={el.h} inset={textInset(el.shape)} live={!!el.input} /></FlipFix>}
      {el.text && sliderOf(el.input) && <FlipFix el={el}><FieldSlider el={el} theme={theme} /></FlipFix>}
    </>
  );
  return (
    <>
      <svg className="shape-svg" width={el.w} height={el.h} viewBox={`0 0 ${el.w} ${el.h}`} style={{ position: 'absolute', inset: 0, overflow: 'visible', filter: shadowFilter(el.shadow, theme) }}>
        <defs><SvgPaint id={'f' + uid} fill={el.fill} theme={theme} w={el.w} h={el.h} /></defs>
        <path
          d={d}
          fill={paintRef(el.fill, theme, 'f' + uid)}
          fillRule={EVENODD.has(el.shape) ? 'evenodd' : 'nonzero'}
          stroke={s && s.width > 0 ? resolveColor(s.color, theme) : 'none'}
          strokeWidth={s?.width || 0}
          strokeDasharray={s ? dashArray(s.dash, s.width) : undefined}
          strokeLinecap={s?.dash === 'dot' || s?.dash === 'dashdot' ? 'round' : 'butt'}
          strokeLinejoin="round"
        />
      </svg>
      {el.text && !hideText && <FlipFix el={el}><TextView body={fieldBody(el)!} theme={theme} w={el.w} h={el.h} inset={textInset(el.shape)} live={!!el.input} /></FlipFix>}
      {el.text && sliderOf(el.input) && <FlipFix el={el}><FieldSlider el={el} theme={theme} /></FlipFix>}
    </>
  );
});

/** Text should not be mirrored when a shape is flipped. */
export function FlipFix({ el, children }: { el: Pick<SlideElement, 'flipH' | 'flipV'>; children: ReactNode }) {
  if (!el.flipH && !el.flipV) return <>{children}</>;
  return <div style={{ position: 'absolute', inset: 0, transform: `scale(${el.flipH ? -1 : 1},${el.flipV ? -1 : 1})` }}>{children}</div>;
}

const TextBoxView = memo(function TextBoxView({ el, theme, hideText }: { el: TextElement; theme: Theme; hideText?: boolean }) {
  const hasBg = el.fill.type !== 'none' || !!el.stroke;
  return (
    <>
      {hasBg && <div style={{ position: 'absolute', inset: 0, ...fillCss(el.fill, theme), ...strokeCss(el.stroke, theme), boxShadow: shadowBox(el.shadow, theme) }} />}
      {!hideText && <FlipFix el={el}><TextView body={fieldBody(el)!} theme={theme} w={el.w} h={el.h} textShadow={!hasBg ? shadowText(el.shadow, theme) : undefined} live={!!el.input} /></FlipFix>}
      {sliderOf(el.input) && <FlipFix el={el}><FieldSlider el={el} theme={theme} /></FlipFix>}
    </>
  );
});

export function imageFilterCss(el: ImageElement): string | undefined {
  const f = el.filters;
  if (!f) return undefined;
  const parts: string[] = [];
  if (f.brightness !== 1) parts.push(`brightness(${f.brightness})`);
  if (f.contrast !== 1) parts.push(`contrast(${f.contrast})`);
  if (f.saturate !== 1) parts.push(`saturate(${f.saturate})`);
  if (f.grayscale) parts.push(`grayscale(${f.grayscale})`);
  if (f.sepia) parts.push(`sepia(${f.sepia})`);
  if (f.blur) parts.push(`blur(${f.blur}px)`);
  return parts.join(' ') || undefined;
}

export function cropStyle(el: Pick<ImageElement, 'crop' | 'w' | 'h'>): CSSProperties {
  const { l, t, r, b } = el.crop;
  const fw = el.w / Math.max(0.01, 1 - l - r), fh = el.h / Math.max(0.01, 1 - t - b);
  return { position: 'absolute', left: -l * fw, top: -t * fh, width: fw, height: fh, maxWidth: 'none' };
}

/** Source for an image: GIF stills in thumbnails, shared playback URLs in the slideshow. */
function useImageSrc(assetId: string): string | null {
  const url = usePlaybackUrl(assetId);
  const still = useContext(StillCtx);
  const animated = still && !!url && isAnimated(assetId);
  const [stillSrc, setStill] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (animated) stillUrl(assetId).then((u) => { if (alive) setStill(u); });
    else setStill(null);
    return () => { alive = false; };
  }, [animated, assetId]);
  return (animated && stillSrc) || url;
}

const ImageView = memo(function ImageView({ el, theme, mode }: { el: ImageElement; theme: Theme; mode: RenderMode }) {
  const url = useImageSrc(el.assetId);
  const clip = el.mask ? `path("${shapePath(el.mask, el.w, el.h, 0.15)}")` : undefined;
  const wrap: CSSProperties = {
    position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: el.mask ? undefined : el.radius,
    clipPath: clip, ...strokeCss(el.mask ? null : el.stroke, theme),
  };
  const outer: CSSProperties = {
    position: 'absolute', inset: 0,
    filter: el.shadow ? (el.mask || el.radius ? shadowFilter(el.shadow, theme) : undefined) : undefined,
    boxShadow: el.shadow && !el.mask && !el.radius ? shadowBox(el.shadow, theme) : undefined,
    borderRadius: el.radius,
  };
  return (
    <div style={outer}>
      <div style={wrap}>
        {url
          ? <img key={url} src={url} alt={el.alt || ''} draggable={false} decoding="async" loading={mode === 'thumb' ? 'lazy' : 'eager'} style={{ ...cropStyle(el), filter: imageFilterCss(el), objectFit: 'fill', userSelect: 'none' }} />
          : <div className="img-missing" />}
      </div>
    </div>
  );
});

// ---------------- Lines ----------------

function arrowHead(kind: ArrowHead, tip: [number, number], from: [number, number], sw: number, color: string, key: string): ReactNode {
  if (kind === 'none') return null;
  const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const L = Math.max(10, sw * 3.2), W = Math.max(8, sw * 2.4);
  const rot = (x: number, y: number) => [tip[0] + x * Math.cos(ang) - y * Math.sin(ang), tip[1] + x * Math.sin(ang) + y * Math.cos(ang)];
  const p = (pts: number[][]) => 'M' + pts.map((q) => q.join(' ')).join('L') + 'Z';
  switch (kind) {
    case 'arrow': return <path key={key} d={p([rot(0, 0), rot(-L, -W / 1.6), rot(-L, W / 1.6)])} fill={color} />;
    case 'open': return <path key={key} d={'M' + [rot(-L, -W / 1.6), rot(0, 0), rot(-L, W / 1.6)].map((q) => q.join(' ')).join('L')} fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />;
    case 'circle': { const c = rot(-W / 2.2, 0); return <circle key={key} cx={c[0]} cy={c[1]} r={W / 2.2} fill={color} />; }
    case 'square': return <path key={key} d={p([rot(0, -W / 2.4), rot(-W / 1.2, -W / 2.4), rot(-W / 1.2, W / 2.4), rot(0, W / 2.4)])} fill={color} />;
    case 'diamond': return <path key={key} d={p([rot(0, 0), rot(-W / 2, -W / 2), rot(-W, 0), rot(-W / 2, W / 2)])} fill={color} />;
  }
}

/** Trim the line so a filled arrowhead tip lands exactly on the endpoint. */
const trimFor = (k: ArrowHead, sw: number) => (k === 'arrow' ? Math.max(10, sw * 3.2) * 0.8 : k === 'square' || k === 'circle' || k === 'diamond' ? Math.max(8, sw * 2.4) * 0.5 : 0);

export function linePoints(el: LineElement) {
  const a: [number, number] = [el.x1 * el.w, el.y1 * el.h];
  const b: [number, number] = [el.x2 * el.w, el.y2 * el.h];
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
  const c: [number, number] = [mx + nx * el.curve * len * 0.5, my + ny * el.curve * len * 0.5];
  return { a, b, c };
}

export function linePathD(el: LineElement): string {
  const { a, b, c } = linePoints(el);
  return el.curve ? `M${a[0]} ${a[1]}Q${c[0]} ${c[1]} ${b[0]} ${b[1]}` : `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
}

export const LineView = memo(function LineView({ el, theme }: { el: LineElement; theme: Theme }) {
  const { a, b, c } = linePoints(el);
  const color = resolveColor(el.stroke.color, theme);
  const sw = el.stroke.width;
  const shorten = (p: [number, number], toward: [number, number], d: number): [number, number] => {
    const L = Math.hypot(toward[0] - p[0], toward[1] - p[1]) || 1;
    return [p[0] + ((toward[0] - p[0]) / L) * d, p[1] + ((toward[1] - p[1]) / L) * d];
  };
  const ctrl = el.curve ? c : null;
  const a2 = shorten(a, ctrl || b, trimFor(el.startArrow, sw));
  const b2 = shorten(b, ctrl || a, trimFor(el.endArrow, sw));
  const d = ctrl ? `M${a2[0]} ${a2[1]}Q${c[0]} ${c[1]} ${b2[0]} ${b2[1]}` : `M${a2[0]} ${a2[1]}L${b2[0]} ${b2[1]}`;
  return (
    <svg width={Math.max(1, el.w)} height={Math.max(1, el.h)} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', filter: shadowFilter(el.shadow, theme) }}>
      <path d={d} fill="none" stroke={color} strokeWidth={sw} strokeDasharray={dashArray(el.stroke.dash, sw)} strokeLinecap="round" />
      {arrowHead(el.startArrow, a, ctrl || b, sw, color, 's')}
      {arrowHead(el.endArrow, b, ctrl || a, sw, color, 'e')}
    </svg>
  );
});

// ---------------- Tables ----------------

export const TableView = memo(function TableView({ el, theme, hideCell }: { el: TableElement; theme: Theme; hideCell?: string | null }) {
  const st = el.style;
  const bc = resolveColor(st.borderColor, theme);
  const bw = st.borderWidth;
  const rows = el.cells.length;
  return (
    <table className="ptable" style={{
      position: 'absolute', inset: 0, width: el.w, height: el.h, borderCollapse: 'collapse', tableLayout: 'fixed',
      fontFamily: resolveFont(st.fontFamily, theme), fontSize: st.fontSize, color: resolveColor(st.color, theme),
      boxShadow: shadowBox(el.shadow, theme),
      border: st.borders === 'all' || st.borders === 'outer' ? `${bw}px solid ${bc}` : undefined,
    }}>
      <colgroup>{el.cols.map((c, i) => <col key={i} style={{ width: `${c * 100}%` }} />)}</colgroup>
      <tbody>
        {el.cells.map((row, r) => (
          <tr key={r} style={{ height: el.rows[r] * el.h }}>
            {row.map((cell, c) => {
              if (cell.merged) return null;
              const header = (st.headerRow && r === 0) || (st.headerCol && c === 0);
              const band = st.banded && !header && (r - (st.headerRow ? 1 : 0)) % 2 === 1;
              const bg = cell.fill ? resolveColor(cell.fill, theme) : header ? resolveColor(st.headerFill, theme) : band ? resolveColor(st.bandFill, theme) : resolveColor(st.cellFill, theme);
              const border = st.borders === 'all' ? `${bw}px solid ${bc}` : undefined;
              const hb = st.borders === 'horizontal' && r < rows - 1 ? `${bw}px solid ${bc}` : undefined;
              return (
                <td key={c} data-rc={`${r}:${c}`} colSpan={cell.colSpan || 1} rowSpan={cell.rowSpan || 1} style={{
                  background: bg, border, borderBottom: hb ?? border, padding: st.cellPadding,
                  color: header ? resolveColor(st.headerColor, theme) : undefined, fontWeight: header ? 600 : undefined,
                  textAlign: cell.align || 'left', verticalAlign: cell.vAlign === 'top' ? 'top' : cell.vAlign === 'bottom' ? 'bottom' : 'middle',
                  overflow: 'hidden', lineHeight: 1.25, overflowWrap: 'break-word',
                }}>
                  <CellText html={cell.html} hidden={hideCell === `${r}:${c}`} />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
});

function CellText({ html, hidden }: { html: string; hidden: boolean }) {
  const shown = useLiveHtml(html);
  return <div className="tb" style={{ visibility: hidden ? 'hidden' : undefined, whiteSpace: 'pre-wrap' }} dangerouslySetInnerHTML={{ __html: shown }} />;
}

// ---------------- Media ----------------

function embedUrl(url: string): string | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0`;
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

const MediaView = memo(function MediaView({ el, mode }: { el: MediaElement; mode: RenderMode }) {
  const src = useAssetUrl(el.assetId);
  const poster = useAssetUrl(el.posterAssetId);
  const [failed, setFailed] = useState<string | null>(null);
  const url = src || el.url || '';
  const live = mode === 'present';
  const style: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: el.radius, overflow: 'hidden', background: el.kind === 'audio' ? 'transparent' : '#000' };
  const e = !src && el.url ? embedUrl(el.url) : null;
  // YouTube/Vimeo → iframe player. Any other link (even on an 'embed' object) plays natively below.
  if (e || (el.kind === 'embed' && !el.url)) {
    // aria-label, not title: a title shows as a tooltip that sits under the pointer over the video
    if (live && e) return <iframe src={e + (el.autoplay ? '&autoplay=1' : '')} style={{ ...style, border: 0 }} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen aria-label={el.name} />;
    return <div className="media-ph" style={style}><span>▶︎ {el.url ? 'Online video' : 'No video'}</span></div>;
  }
  if (el.kind === 'audio') {
    if (!live) return <div className="media-ph audio" style={style}><span>♪ {el.name}</span></div>;
    return <audio src={url} controls={el.controls} loop={el.loop} muted={el.muted} data-autoplay={el.autoplay ? '1' : undefined} style={{ ...style, background: 'transparent' }} />;
  }
  if (!url) return <div className="media-ph" style={style}><span>Video</span></div>;
  if (failed === url) return <div className="media-ph" style={style}><span>{src ? 'Video can’t play' : 'Video link unavailable'}</span></div>;
  return (
    <video
      onError={() => setFailed(url)}
      src={url} poster={poster || undefined} style={{ ...style, objectFit: 'cover' }} playsInline
      controls={live && el.controls} loop={el.loop} muted={el.muted || !live}
      preload={live ? 'auto' : 'metadata'} data-autoplay={el.autoplay ? '1' : undefined}
    />
  );
});

// ---------------- Groups ----------------

const GroupView = memo(function GroupView({ el, theme, mode }: { el: GroupElement; theme: Theme; mode: RenderMode }) {
  const [sx, sy] = scaleOf(el);
  const scaled = Math.abs(sx - 1) > 0.0005 || Math.abs(sy - 1) > 0.0005;
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: el.cw, height: el.ch, transform: scaled ? `scale(${sx},${sy})` : undefined, transformOrigin: '0 0' }}>
      {el.children.map((c) => <ElementView key={c.id} el={c} theme={theme} mode={mode} />)}
    </div>
  );
});

// ---------------- Dispatcher ----------------

export function ElementContent({ el: given, theme, mode, hideText: hideProp }: ElementViewProps): ReactNode {
  const editing = useContext(EditingTextCtx);
  const liveCtx = useContext(LiveCtx);
  const mirror = useContext(MirrorCtx);
  const el = useShownElement(given);
  const hideText = hideProp || editing === given.id;
  // an answer field on the presenter's own screen: can be typed into
  if (mode === 'present' && !mirror && liveCtx?.show && liveCtx.canEdit && given.input && (el.type === 'text' || el.type === 'shape') && el.text) {
    const e = el;
    return <AnswerField el={e} promptHtml={(given as TextElement).text?.html ?? ''} theme={theme}>{(typing) => (e.type === 'text' ? <TextBoxView el={e} theme={theme} hideText={hideText || typing} /> : <ShapeView el={e} theme={theme} hideText={hideText || typing} />)}</AnswerField>;
  }
  switch (el.type) {
    case 'shape': return <ShapeView el={el} theme={theme} hideText={hideText} />;
    case 'text': return <TextBoxView el={el} theme={theme} hideText={hideText} />;
    case 'image': return <ImageView el={el} theme={theme} mode={mode} />;
    case 'line': return <LineView el={el} theme={theme} />;
    case 'table': return <TableView el={el} theme={theme} hideCell={editing && editing.startsWith(el.id + ':') ? editing.slice(el.id.length + 1) : null} />;
    case 'chart': return <ChartView el={el} theme={theme} />;
    case 'media': return <MediaView el={el} mode={mode} />;
    case 'group': return <GroupView el={el} theme={theme} mode={mode} />;
  }
}

export const ElementView = memo(function ElementView(p: ElementViewProps & { hidden?: boolean; style?: CSSProperties }) {
  const { el } = p;
  const hiddenSet = useContext(HiddenCtx);
  const mirror = useContext(MirrorCtx);
  if (el.hidden && p.mode !== 'edit') return null;
  const hidden = p.hidden || !!hiddenSet?.has(el.id);
  return (
    <div className="el" data-el={mirror ? undefined : el.id} data-mirror={mirror ? el.id : undefined} data-act={!mirror && p.mode === 'present' && (el.link || el.interactions?.some((i) => i.trigger === 'click')) ? '' : undefined}
      style={{ ...elementBoxStyle(el), ...(hidden ? { visibility: 'hidden' } : null), ...p.style }}>
      <ElementGuard el={el}><ElementContent {...p} /></ElementGuard>
    </div>
  );
});

/** One object that fails to draw is left out instead of taking the slide (or the slideshow) down
 *  with it. It's tried again as soon as the object changes. */
class ElementGuard extends Component<{ el: SlideElement; children: ReactNode }, { error: boolean; failedEl: SlideElement | null }> {
  state = { error: false, failedEl: null as SlideElement | null };
  static getDerivedStateFromError() { return { error: true }; }
  static getDerivedStateFromProps(p: { el: SlideElement }, s: { error: boolean; failedEl: SlideElement | null }) {
    return s.error && s.failedEl && s.failedEl !== p.el ? { error: false, failedEl: null } : null;
  }
  componentDidCatch(error: Error) { console.error(`[object ${this.props.el.id}]`, error); this.setState({ failedEl: this.props.el }); }
  render() { return this.state.error ? null : this.props.children; }
}
