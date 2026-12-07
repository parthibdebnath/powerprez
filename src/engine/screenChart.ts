import type { SlideElement } from '../model/types';
import { makeShape, makeText, textBody } from '../model/defaults';

// ============================================================================
// Screen charts: slides that measure the room instead of showing content.
//
// An ordinary slide is fitted inside the screen, so on a screen of another shape it can't
// reach the edges. A slide with `screenChart` is drawn again for the exact shape of the screen
// it's shown on (src/present/ScreenChart.tsx), edge to edge. Its stored elements are the same
// chart drawn for the deck's own size, used for thumbnails and in the editor.
//
// Charts are always 1080 units high; the width follows the screen.
// ============================================================================

export type ChartKind = 'shape' | 'edges' | 'seats' | 'report';
export const CHART_KINDS: ChartKind[] = ['shape', 'edges', 'seats', 'report'];
export const CHART_H = 1080;

export interface ScreenInfo {
  /** Picture size the computer is sending, in real pixels. */
  px: number;
  py: number;
  /** Covers the whole screen (so the numbers mean something). */
  full: boolean;
}
export interface MotionRow { name: string; fps: number; worst: number }
export interface Report { rows: MotionRow[]; total: number; refresh: number | null; device: string }

const KNOWN: [string, number][] = [['16:9', 16 / 9], ['16:10', 1.6], ['3:2', 1.5], ['4:3', 4 / 3], ['5:4', 1.25], ['21:9', 64 / 27]];

/** "16:9" for sizes within 1.5% of a common shape (1366×768 counts), else "1.85:1". */
export function ratioName(w: number, h: number): string {
  const r = w / h;
  const hit = KNOWN.map(([n, v]) => ({ n, d: Math.abs(r / v - 1) })).sort((a, b) => a.d - b.d)[0];
  return hit.d < 0.015 ? hit.n : `${r.toFixed(2)}:1`;
}

/** The deck size (as offered when creating a presentation) that fills most of a screen. */
export function bestDeck(w: number, h: number): { name: 'Wide (16:9)' | 'Standard (4:3)'; w: number; h: number; fills: number } {
  const r = w / h;
  const fills = (a: number) => Math.min(a / r, r / a);
  const wide = fills(16 / 9), std = fills(4 / 3);
  return wide >= std ? { name: 'Wide (16:9)', w: 1920, h: 1080, fills: wide } : { name: 'Standard (4:3)', w: 1440, h: 1080, fills: std };
}

export type Verdict = 'Smooth' | 'Watchable' | 'Choppy';
export function verdict(r: Pick<MotionRow, 'fps' | 'worst'>): Verdict {
  if (r.fps < 24 || r.worst > 600) return 'Choppy';
  return r.fps >= 45 && r.worst <= 200 ? 'Smooth' : 'Watchable';
}

const BLUE = '#38bdf8', ORANGE = '#fb923c', GREEN = '#4ade80', AMBER = '#fbbf24', RED = '#f87171', INK = '#ffffff', SOFT = '#b6c2d4', BACK = '#0b1220';
type Style = NonNullable<Parameters<typeof textBody>[1]>;

const rect = (x: number, y: number, w: number, h: number, color: string, name = 'Mark'): SlideElement =>
  makeShape('rect', { name, x, y, w, h, fill: { type: 'solid', color }, text: null });
const label = (t: string, x: number, y: number, w: number, h: number, s: Style = {}, name = 'Label'): SlideElement =>
  makeText(t, { name, x, y, w, h, text: textBody(t, { fontSize: 30, color: INK, lineHeight: 1.25, ...s }, { vAlign: 'middle', padding: [0, 0, 0, 0], autofit: 'none' }) });
/** Outline drawn wholly inside its box, so its outer edge is exactly the box's edge. */
const frame = (x: number, y: number, w: number, h: number, t: number, color: string, name: string): SlideElement[] => [
  rect(x, y, w, t, color, name), rect(x, y + h - t, w, t, color, name), rect(x, y, t, h, color, name), rect(x + w - t, y, t, h, color, name),
];

function shapeChart(W: number, H: number, info: ScreenInfo | null): SlideElement[] {
  const best = bestDeck(W, H);
  const els: SlideElement[] = [rect(0, 0, W, H, BACK, 'Background')];
  const T = 12;
  // Both shapes fitted into this screen. Where the second one shares an edge with the first, it's moved just inside.
  const shapes = [{ r: 16 / 9, color: BLUE, name: '16:9 WIDE' }, { r: 4 / 3, color: ORANGE, name: '4:3 STANDARD' }];
  if (best.name !== 'Wide (16:9)') shapes.reverse();
  shapes.forEach((s, i) => {
    const w = Math.min(W, H * s.r), h = Math.min(H, W / s.r);
    let x0 = (W - w) / 2, y0 = (H - h) / 2, x1 = x0 + w, y1 = y0 + h;
    if (i) { const g = T + 4; if (x0 < g) { x0 = g; x1 = W - g; } if (y0 < g) { y0 = g; y1 = H - g; } }
    els.push(...frame(x0, y0, x1 - x0, y1 - y0, T, s.color, s.name));
    // each name sits on its own outline: the main shape's at the top, the other's at the bottom
    const ly = i ? Math.min(y1, (H + Math.min(H, W / shapes[0].r)) / 2) - T - 66 : y0 + T + 22;
    els.push(label(s.name, W / 2 - 200, ly, 400, 44, { fontSize: 36, fontWeight: 800, align: 'center', color: s.color }, s.name));
  });
  // round test
  const D = 500, cx = W / 2, cy = H / 2;
  els.push(makeShape('rect', { name: 'Square', x: cx - D / 2, y: cy - D / 2, w: D, h: D, fill: { type: 'none' }, stroke: { color: 'rgba(255,255,255,0.35)', width: 3, dash: 'solid' }, text: null }));
  els.push(makeShape('ellipse', { name: 'Circle', x: cx - D / 2, y: cy - D / 2, w: D, h: D, fill: { type: 'solid', color: 'rgba(255,255,255,0.07)' }, stroke: { color: INK, width: 8, dash: 'solid' }, text: null }));
  const c = (t: string, y: number, h: number, s: Style) => els.push(label(t, cx - 215, cy + y, 430, h, { align: 'center', ...s }, 'Reading'));
  if (info?.full) {
    c('This computer is sending', -150, 40, { fontSize: 28, color: SOFT });
    c(`${info.px} × ${info.py}`, -105, 76, { fontSize: 60, fontWeight: 800 });
    c(ratioName(info.px, info.py), -25, 96, { fontSize: 84, fontWeight: 800, color: best.name === 'Wide (16:9)' ? BLUE : ORANGE });
    c('Make your deck', 90, 36, { fontSize: 28, color: SOFT });
    c(best.name, 126, 50, { fontSize: 40, fontWeight: 700 });
  } else {
    c('Preview only', -80, 60, { fontSize: 48, fontWeight: 800 });
    c('Show this slide full screen on the projector to measure it', -5, 120, { fontSize: 30, color: SOFT });
  }
  // numbered corners: circles too, so stretching shows there as well
  const B = 88, m = 30;
  [[m, m], [W - m - B, m], [m, H - m - B], [W - m - B, H - m - B]].forEach(([x, y], i) => els.push(makeShape('ellipse', {
    name: 'Corner ' + (i + 1), x, y, w: B, h: B, fill: { type: 'solid', color: INK },
    text: textBody(String(i + 1), { fontSize: 56, fontWeight: 800, align: 'center', color: BACK }, { vAlign: 'middle', autofit: 'none', padding: [0, 0, 0, 0] }),
  })));
  const ask = (x: number, y: number, q: string, a: string) => {
    els.push(label(q, x, y, 340, 80, { fontSize: 34, fontWeight: 700, lineHeight: 1.15 }, 'Question'), label(a, x, y + 88, 340, 110, { fontSize: 26, color: SOFT }, 'Answer'));
  };
  ask(cx - 620, cy - 220, 'Is the circle round?', 'An oval means the projector is stretching the picture.');
  ask(cx - 620, cy + 30, 'Can you see 1, 2, 3 and 4?', 'A missing one means the edges are cut off.');
  ask(cx + 290, cy - 220, 'Which colour is on the outside?', best.fills > 0.98 ? 'Blue: wide screen. Orange: 4:3 screen.' : 'Neither: this screen is another shape. Go by the circle.');
  ask(cx + 290, cy + 30, 'Dark bands beyond the colours?', 'The projector’s own shape differs from the computer’s.');
  return els;
}

export const EDGE_MARKS = [0, 1, 2, 3, 4, 5, 6, 8, 10];

function edgesChart(W: number, H: number): SlideElement[] {
  const best = bestDeck(W, H);
  const els: SlideElement[] = [rect(0, 0, W, H, BACK, 'Background')];
  const tone = (p: number) => (p < 3 ? RED : p < 5 ? AMBER : GREEN);
  els.push(...frame(0, 0, W, H, 4, INK, 'Screen Edge'));
  els.push(...frame(W * 0.05, H * 0.05, W * 0.9, H * 0.9, 3, 'rgba(74,222,128,0.6)', '5% Line'));
  els.push(...frame(W * 0.1, H * 0.1, W * 0.8, H * 0.8, 3, 'rgba(255,255,255,0.25)', '10% Line'));
  const B = 30, n = EDGE_MARKS.length;
  EDGE_MARKS.forEach((p, i) => {
    const t = String(p), s: Style = { fontSize: 36, fontWeight: 800, align: 'center', color: tone(p) };
    // top and bottom: bars end p% of the height from the edge
    const x = W * 0.2 + (W * 0.6 * i) / (n - 1), yo = (H * p) / 100, yi = H * 0.14;
    els.push(rect(x - B / 2, yo, B, yi - yo, tone(p), `Top ${p}%`), label(t, x - 40, yi + 4, 80, 44, s));
    els.push(rect(x - B / 2, H - yi, B, yi - yo, tone(p), `Bottom ${p}%`), label(t, x - 40, H - yi - 48, 80, 44, s));
    // left and right: bars end p% of the width from the edge
    const y = H * 0.23 + (H * 0.54 * i) / (n - 1), xo = (W * p) / 100, xi = W * 0.14;
    els.push(rect(xo, y - B / 2, xi - xo, B, tone(p), `Left ${p}%`), label(t, xi + 6, y - 22, 60, 44, s));
    els.push(rect(W - xi, y - B / 2, xi - xo, B, tone(p), `Right ${p}%`), label(t, W - xi - 66, y - 22, 60, 44, s));
  });
  const x = W * 0.21, w = W * 0.58, line = (t: string, y: number, h: number, s: Style) => els.push(label(t, x, y, w, h, { align: 'center', ...s }, 'Text'));
  line('How close to the edge is safe?', 262, 70, { fontSize: 46, fontWeight: 800 });
  line('On each side, find the lowest number whose bar ends before the picture does. You should see a gap beyond its tip.', 345, 130, { fontSize: 32 });
  line('That number is the margin to leave on that side, in % of the slide. If bar 0 touches the edge on all sides, nothing is cut off.', 485, 130, { fontSize: 32, color: SOFT });
  const px = (p: number) => `${p}% = ${Math.round((best.w * p) / 100)} px left and right, ${Math.round((best.h * p) / 100)} px top and bottom`;
  line(`In a ${best.name} deck: ${px(5)}`, 635, 90, { fontSize: 30, fontWeight: 700, color: GREEN });
  line('Even if everything shows, keep text inside the green line.', 735, 50, { fontSize: 28, color: SOFT });
  return els;
}

export const TEXT_SIZES = [20, 24, 28, 32, 40, 48, 64];

function seatsChart(W: number, H: number): SlideElement[] {
  const best = bestDeck(W, H);
  const k = Math.min(W / best.w, H / best.h); // how large a slide of that deck is drawn on this screen
  const els: SlideElement[] = [rect(0, 0, W, H, '#f8fafc', 'Background')];
  for (let i = 0; i < 10; i++) {
    const y = (H * i) / 10;
    if (i % 2) els.push(rect(0, y, W, H / 10, '#dbe4f0', 'Row'));
    const n = String(i + 1), s: Style = { fontSize: 68, fontWeight: 800, align: 'center', color: i > 7 ? '#dc2626' : '#0f172a' };
    els.push(label(n, 30, y, 130, H / 10, s, 'Row ' + n), label(n, W - 160, y, 130, H / 10, s, 'Row ' + n));
  }
  const x = 200, w = W - 400, ink = '#0f172a', soft = '#475569';
  els.push(label('Check this from the back row', x, 24, w, 70, { fontSize: 50, fontWeight: 800, align: 'center', color: ink }, 'Title'));
  els.push(label('Lowest row you can see over people’s heads: keep text there or higher.', x, 118, w, 90, { fontSize: 34, align: 'center', color: soft }, 'Text'));
  els.push(label('Smallest line you can read easily: use no smaller font than that.', x, 222, w, 90, { fontSize: 34, align: 'center', color: soft }, 'Text'));
  let y = 350;
  for (const size of [...TEXT_SIZES].reverse()) {
    const h = size * k * 1.35 + 22;
    els.push(label(`Size ${size}: the quick brown fox`, x, y, w, h, { fontSize: size * k, align: 'center', color: ink }, `Size ${size}`));
    y += h;
  }
  return els;
}

function reportChart(W: number, H: number, r: Report | null): SlideElement[] {
  const els: SlideElement[] = [rect(0, 0, W, H, BACK, 'Background')];
  const x = W * 0.08, w = W * 0.84, tone = { Smooth: GREEN, Watchable: AMBER, Choppy: RED };
  const rows = r?.rows ?? [];
  const bad = rows.filter((q) => verdict(q) === 'Choppy'), mid = rows.filter((q) => verdict(q) === 'Watchable');
  const missed = r ? r.total - rows.length : 0;
  const head = !rows.length ? 'Nothing measured yet'
    : bad.length ? `Choppy on ${bad.length} of ${rows.length} tests`
      : mid.length ? `Good, with ${mid.length} weaker ${mid.length === 1 ? 'spot' : 'spots'}`
        : missed ? 'Smooth so far' : 'This computer passed';
  els.push(label(head, x, 62, w, 80, { fontSize: 62, fontWeight: 800, color: !rows.length ? INK : bad.length ? RED : mid.length ? AMBER : GREEN }, 'Result'));
  const sub = !rows.length ? 'Play the deck full screen from the start. The results of each test appear here.'
    : `Frames drawn per second while things were moving.${r?.refresh ? ` This display shows up to ${r.refresh}.` : ''}${missed ? ` ${missed} ${missed === 1 ? 'test' : 'tests'} not played.` : ''}`;
  els.push(label(sub, x, 146, w, 48, { fontSize: 28, color: SOFT }, 'Summary'));
  const rh = Math.min(62, 740 / Math.max(1, rows.length));
  const cols: [number, number, Style['align']][] = [[0, 0.46, 'left'], [0.46, 0.13, 'right'], [0.6, 0.21, 'right'], [0.82, 0.18, 'right']];
  const row = (cells: string[], y: number, s: Style, last?: string) => cells.forEach((t, i) =>
    els.push(label(t, x + w * cols[i][0] + (i ? 0 : 16), y, w * cols[i][1] - 16, rh, { align: cols[i][2], ...s, ...(i === 3 && last ? { color: last, fontWeight: 700 } : {}) }, 'Cell')));
  if (rows.length) row(['Test', 'Frames/s', 'Longest pause', 'Result'], 214, { fontSize: 24, color: SOFT });
  rows.forEach((q, i) => {
    const y = 214 + rh * (i + 1), v = verdict(q);
    if (i % 2 === 0) els.push(rect(x, y, w, rh, 'rgba(255,255,255,0.05)', 'Band'));
    row([q.name, String(Math.round(q.fps)), `${(q.worst / 1000).toFixed(2)} s`, v], y, { fontSize: 28 }, tone[v]);
  });
  if (r?.device) els.push(label(r.device, x, H - 78, w, 44, { fontSize: 22, color: SOFT }, 'Computer'));
  return els;
}

/** Elements of a chart for a screen of shape W × 1080 (`info` / `report`: what was measured, while presenting). */
export function chartElements(kind: ChartKind, W: number, info: ScreenInfo | null = null, report: Report | null = null): SlideElement[] {
  switch (kind) {
    case 'shape': return shapeChart(W, CHART_H, info);
    case 'edges': return edgesChart(W, CHART_H);
    case 'seats': return seatsChart(W, CHART_H);
    case 'report': return reportChart(W, CHART_H, report);
  }
}
