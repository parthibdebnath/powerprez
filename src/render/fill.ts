import type { Fill, Theme, Stroke, Shadow, DashStyle } from '../model/types';
import { resolveColor, deg2rad } from '../model/util';
import { assetUrlSync } from '../io/db';
import type { CSSProperties } from 'react';

export function gradientCss(f: Extract<Fill, { type: 'gradient' }>, theme: Theme): string {
  const stops = [...f.stops].sort((a, b) => a.offset - b.offset)
    .map((s) => `${resolveColor(s.color, theme)} ${Math.round(s.offset * 1000) / 10}%`).join(', ');
  return f.kind === 'radial' ? `radial-gradient(ellipse at center, ${stops})` : `linear-gradient(${f.angle}deg, ${stops})`;
}

/** CSS background for a fill (used by slide backgrounds and text boxes). */
export function fillCss(f: Fill | null | undefined, theme: Theme): CSSProperties {
  if (!f) return {};
  switch (f.type) {
    case 'none': return {};
    case 'solid': return { backgroundColor: resolveColor(f.color, theme), backgroundImage: 'none' };
    case 'gradient': return { backgroundImage: gradientCss(f, theme) };
    case 'image': {
      const url = assetUrlSync(f.assetId);
      if (!url) return {};
      const size = f.fit === 'cover' ? 'cover' : f.fit === 'contain' ? 'contain' : f.fit === 'stretch' ? '100% 100%' : 'auto';
      return {
        backgroundImage: `url("${url}")`, backgroundSize: size, backgroundPosition: 'center',
        backgroundRepeat: f.fit === 'tile' ? 'repeat' : 'no-repeat',
      };
    }
  }
}

/** Endpoints for an SVG linear gradient that exactly matches CSS linear-gradient(angle) over a w x h box. */
export function linearEndpoints(angle: number, w: number, h: number) {
  const a = deg2rad(angle);
  const dx = Math.sin(a), dy = -Math.cos(a);
  const L = Math.abs(w * dx) + Math.abs(h * dy);
  const cx = w / 2, cy = h / 2;
  return { x1: cx - (dx * L) / 2, y1: cy - (dy * L) / 2, x2: cx + (dx * L) / 2, y2: cy + (dy * L) / 2 };
}

export function dashArray(d: DashStyle | undefined, width: number): string | undefined {
  const w = Math.max(1, width);
  switch (d) {
    case 'dash': return `${w * 3} ${w * 2}`;
    case 'longdash': return `${w * 6} ${w * 2.5}`;
    case 'dot': return `0.01 ${w * 2}`;
    case 'dashdot': return `${w * 3} ${w * 1.6} 0.01 ${w * 1.6}`;
    default: return undefined;
  }
}

export function strokeCss(s: Stroke | null | undefined, theme: Theme): CSSProperties {
  if (!s || s.width <= 0) return {};
  const style = s.dash === 'dot' ? 'dotted' : s.dash === 'solid' ? 'solid' : 'dashed';
  return { outline: `${s.width}px ${style} ${resolveColor(s.color, theme)}`, outlineOffset: `-${s.width / 2}px` };
}

export function shadowFilter(s: Shadow | null | undefined, theme: Theme): string | undefined {
  if (!s) return undefined;
  return `drop-shadow(${s.x}px ${s.y}px ${s.blur / 2}px ${resolveColor(s.color, theme)})`;
}

export function shadowBox(s: Shadow | null | undefined, theme: Theme): string | undefined {
  if (!s) return undefined;
  return `${s.x}px ${s.y}px ${s.blur}px ${resolveColor(s.color, theme)}`;
}

export function shadowText(s: Shadow | null | undefined, theme: Theme): string | undefined {
  if (!s) return undefined;
  return `${s.x}px ${s.y}px ${s.blur / 2}px ${resolveColor(s.color, theme)}`;
}

/** First visible color of a fill (used for morph color lerp and UI swatches). */
export function fillPrimaryColor(f: Fill | null | undefined, theme: Theme): string {
  if (!f) return 'transparent';
  if (f.type === 'solid') return resolveColor(f.color, theme);
  if (f.type === 'gradient') return resolveColor(f.stops[0]?.color ?? '#000', theme);
  return 'transparent';
}
