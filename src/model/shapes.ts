import type { ShapeKind } from './types';

// Every shape is generated from (w, h, adj) so morphing between two instances
// of the same kind is exact: interpolate w/h/adj and regenerate the path.

type Gen = (w: number, h: number, a: number) => string;

const f = (n: number) => (Math.round(n * 100) / 100).toString();
const poly = (pts: [number, number][]) => 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z';

function regular(n: number, w: number, h: number, start = -Math.PI / 2): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = start + (i * 2 * Math.PI) / n;
    pts.push([w / 2 + (w / 2) * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)]);
  }
  return poly(pts);
}

function star(n: number, w: number, h: number, inner: number): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const t = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? inner : 1;
    pts.push([w / 2 + (w / 2) * r * Math.cos(t), h / 2 + (h / 2) * r * Math.sin(t)]);
  }
  return poly(pts);
}

function roundRect(w: number, h: number, r: number): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r < 0.01) return `M0 0H${f(w)}V${f(h)}H0Z`;
  // Continuous-ish corners (Apple "squircle" approximation) using cubic curves.
  const k = r * 0.5523;
  return [
    `M${f(r)} 0`, `H${f(w - r)}`, `C${f(w - r + k)} 0 ${f(w)} ${f(r - k)} ${f(w)} ${f(r)}`,
    `V${f(h - r)}`, `C${f(w)} ${f(h - r + k)} ${f(w - r + k)} ${f(h)} ${f(w - r)} ${f(h)}`,
    `H${f(r)}`, `C${f(r - k)} ${f(h)} 0 ${f(h - r + k)} 0 ${f(h - r)}`,
    `V${f(r)}`, `C0 ${f(r - k)} ${f(r - k)} 0 ${f(r)} 0`, 'Z',
  ].join('');
}

function ellipse(w: number, h: number, cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2): string {
  const kx = rx * 0.5523, ky = ry * 0.5523;
  return `M${f(cx - rx)} ${f(cy)}C${f(cx - rx)} ${f(cy - ky)} ${f(cx - kx)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)}` +
    `C${f(cx + kx)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - ky)} ${f(cx + rx)} ${f(cy)}` +
    `C${f(cx + rx)} ${f(cy + ky)} ${f(cx + kx)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)}` +
    `C${f(cx - kx)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + ky)} ${f(cx - rx)} ${f(cy)}Z`;
}

function arcPath(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, move = true): string {
  const p0 = [cx + rx * Math.cos(a0), cy + ry * Math.sin(a0)];
  const p1 = [cx + rx * Math.cos(a1), cy + ry * Math.sin(a1)];
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  return `${move ? 'M' : 'L'}${f(p0[0])} ${f(p0[1])}A${f(rx)} ${f(ry)} 0 ${large} ${sweep} ${f(p1[0])} ${f(p1[1])}`;
}

export const SHAPES: Record<ShapeKind, { label: string; gen: Gen; adj: number; group: string }> = {
  rect: { label: 'Rectangle', group: 'Basic', adj: 0, gen: (w, h) => `M0 0H${f(w)}V${f(h)}H0Z` },
  roundRect: { label: 'Rounded Rectangle', group: 'Basic', adj: 0.15, gen: (w, h, a) => roundRect(w, h, a * Math.min(w, h)) },
  ellipse: { label: 'Oval', group: 'Basic', adj: 0, gen: (w, h) => ellipse(w, h) },
  triangle: { label: 'Triangle', group: 'Basic', adj: 0.5, gen: (w, h, a) => poly([[w * a, 0], [w, h], [0, h]]) },
  rightTriangle: { label: 'Right Triangle', group: 'Basic', adj: 0, gen: (w, h) => poly([[0, 0], [w, h], [0, h]]) },
  diamond: { label: 'Diamond', group: 'Basic', adj: 0, gen: (w, h) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) },
  parallelogram: { label: 'Parallelogram', group: 'Basic', adj: 0.25, gen: (w, h, a) => poly([[w * a, 0], [w, 0], [w - w * a, h], [0, h]]) },
  trapezoid: { label: 'Trapezoid', group: 'Basic', adj: 0.25, gen: (w, h, a) => poly([[w * a, 0], [w - w * a, 0], [w, h], [0, h]]) },
  pentagon: { label: 'Pentagon', group: 'Basic', adj: 0, gen: (w, h) => regular(5, w, h) },
  hexagon: { label: 'Hexagon', group: 'Basic', adj: 0.25, gen: (w, h, a) => poly([[w * a, 0], [w - w * a, 0], [w, h / 2], [w - w * a, h], [w * a, h], [0, h / 2]]) },
  octagon: { label: 'Octagon', group: 'Basic', adj: 0.29, gen: (w, h, a) => { const d = Math.min(w, h) * a; return poly([[d, 0], [w - d, 0], [w, d], [w, h - d], [w - d, h], [d, h], [0, h - d], [0, d]]); } },
  snipRect: { label: 'Snipped Rectangle', group: 'Basic', adj: 0.2, gen: (w, h, a) => { const d = Math.min(w, h) * a; return poly([[0, 0], [w - d, 0], [w, d], [w, h], [d, h], [0, h - d]]); } },
  frame: { label: 'Frame', group: 'Basic', adj: 0.12, gen: (w, h, a) => { const d = Math.min(w, h) * a; return `M0 0H${f(w)}V${f(h)}H0Z M${f(d)} ${f(d)}V${f(h - d)}H${f(w - d)}V${f(d)}Z`; } },
  donut: { label: 'Donut', group: 'Basic', adj: 0.25, gen: (w, h, a) => { const d = Math.min(w, h) * a; return ellipse(w, h) + ' ' + reverseEllipse(w, h, d); } },
  pie: { label: 'Pie', group: 'Basic', adj: 0.75, gen: (w, h, a) => { const end = -Math.PI / 2 + Math.max(0.01, a) * 2 * Math.PI; return `M${f(w / 2)} ${f(h / 2)}` + arcPath(w / 2, h / 2, w / 2, h / 2, -Math.PI / 2, end, false) + 'Z'; } },
  arc: { label: 'Arc', group: 'Basic', adj: 0.25, gen: (w, h, a) => { const t = Math.min(w, h) * Math.max(0.02, a) * 0.5; return arcPath(w / 2, h / 2, w / 2, h / 2, Math.PI, 2 * Math.PI) + arcPath(w / 2, h / 2, w / 2 - t, h / 2 - t, 2 * Math.PI, Math.PI, false) + 'Z'; } },
  blockArc: { label: 'Block Arc', group: 'Basic', adj: 0.25, gen: (w, h, a) => { const t = Math.min(w, h) * a * 0.5; return arcPath(w / 2, h / 2, w / 2, h / 2, Math.PI, 2 * Math.PI) + arcPath(w / 2, h / 2, Math.max(1, w / 2 - t), Math.max(1, h / 2 - t), 2 * Math.PI, Math.PI, false) + 'Z'; } },
  teardrop: { label: 'Teardrop', group: 'Basic', adj: 0, gen: (w, h) => `M${f(w / 2)} ${f(h)}C${f(w * 0.05)} ${f(h)} 0 ${f(h * 0.72)} 0 ${f(h / 2)}C0 ${f(h * 0.22)} ${f(w * 0.22)} 0 ${f(w / 2)} 0H${f(w)}V${f(h / 2)}C${f(w)} ${f(h * 0.78)} ${f(w * 0.78)} ${f(h)} ${f(w / 2)} ${f(h)}Z` },
  cylinder: { label: 'Cylinder', group: 'Basic', adj: 0.15, gen: (w, h, a) => { const r = h * a * 0.5; return `M0 ${f(r)}` + arcPath(w / 2, r, w / 2, r, Math.PI, 2 * Math.PI, false) + `L${f(w)} ${f(h - r)}` + arcPath(w / 2, h - r, w / 2, r, 0, Math.PI, false) + 'Z' + arcPath(w / 2, r, w / 2, r, 0, Math.PI) ; } },
  cube: { label: 'Cube', group: 'Basic', adj: 0.25, gen: (w, h, a) => { const d = Math.min(w, h) * a; return poly([[0, d], [d, 0], [w, 0], [w, h - d], [w - d, h], [0, h]]) + `M0 ${f(d)}H${f(w - d)}L${f(w)} 0M${f(w - d)} ${f(d)}V${f(h)}`; } },
  star4: { label: '4-Point Star', group: 'Stars', adj: 0.38, gen: (w, h, a) => star(4, w, h, a) },
  star5: { label: '5-Point Star', group: 'Stars', adj: 0.4, gen: (w, h, a) => star(5, w, h, a) },
  star6: { label: '6-Point Star', group: 'Stars', adj: 0.55, gen: (w, h, a) => star(6, w, h, a) },
  star8: { label: '8-Point Star', group: 'Stars', adj: 0.7, gen: (w, h, a) => star(8, w, h, a) },
  plus: { label: 'Plus', group: 'Basic', adj: 0.33, gen: (w, h, a) => { const dx = w * a, dy = h * a; return poly([[dx, 0], [w - dx, 0], [w - dx, dy], [w, dy], [w, h - dy], [w - dx, h - dy], [w - dx, h], [dx, h], [dx, h - dy], [0, h - dy], [0, dy], [dx, dy]]); } },
  arrowRight: { label: 'Right Arrow', group: 'Arrows', adj: 0.5, gen: (w, h, a) => { const hx = Math.min(w, h * 0.9) * 0.8 * (0.4 + a * 0.6), t = h * 0.25; return poly([[0, t], [w - hx, t], [w - hx, 0], [w, h / 2], [w - hx, h], [w - hx, h - t], [0, h - t]]); } },
  arrowLeft: { label: 'Left Arrow', group: 'Arrows', adj: 0.5, gen: (w, h, a) => { const hx = Math.min(w, h * 0.9) * 0.8 * (0.4 + a * 0.6), t = h * 0.25; return poly([[w, t], [hx, t], [hx, 0], [0, h / 2], [hx, h], [hx, h - t], [w, h - t]]); } },
  arrowUp: { label: 'Up Arrow', group: 'Arrows', adj: 0.5, gen: (w, h, a) => { const hy = Math.min(h, w * 0.9) * 0.8 * (0.4 + a * 0.6), t = w * 0.25; return poly([[t, h], [t, hy], [0, hy], [w / 2, 0], [w, hy], [w - t, hy], [w - t, h]]); } },
  arrowDown: { label: 'Down Arrow', group: 'Arrows', adj: 0.5, gen: (w, h, a) => { const hy = Math.min(h, w * 0.9) * 0.8 * (0.4 + a * 0.6), t = w * 0.25; return poly([[t, 0], [t, h - hy], [0, h - hy], [w / 2, h], [w, h - hy], [w - t, h - hy], [w - t, 0]]); } },
  arrowLeftRight: { label: 'Double Arrow', group: 'Arrows', adj: 0.5, gen: (w, h, a) => { const hx = Math.min(w / 2, h * 0.9) * 0.8 * (0.4 + a * 0.6), t = h * 0.25; return poly([[0, h / 2], [hx, 0], [hx, t], [w - hx, t], [w - hx, 0], [w, h / 2], [w - hx, h], [w - hx, h - t], [hx, h - t], [hx, h]]); } },
  chevron: { label: 'Chevron', group: 'Arrows', adj: 0.35, gen: (w, h, a) => { const d = Math.min(w * 0.9, h * a * 1.6); return poly([[0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h], [d, h / 2]]); } },
  homePlate: { label: 'Pentagon Arrow', group: 'Arrows', adj: 0.35, gen: (w, h, a) => { const d = Math.min(w * 0.9, h * a * 1.6); return poly([[0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h]]); } },
  heart: { label: 'Heart', group: 'Symbols', adj: 0, gen: (w, h) => `M${f(w / 2)} ${f(h * 0.28)}C${f(w * 0.42)} ${f(h * 0.06)} ${f(w * 0.06)} ${f(-h * 0.02)} ${f(w * 0.02)} ${f(h * 0.3)}C${f(-w * 0.02)} ${f(h * 0.58)} ${f(w * 0.3)} ${f(h * 0.78)} ${f(w / 2)} ${f(h)}C${f(w * 0.7)} ${f(h * 0.78)} ${f(w * 1.02)} ${f(h * 0.58)} ${f(w * 0.98)} ${f(h * 0.3)}C${f(w * 0.94)} ${f(-h * 0.02)} ${f(w * 0.58)} ${f(h * 0.06)} ${f(w / 2)} ${f(h * 0.28)}Z` },
  lightning: { label: 'Lightning', group: 'Symbols', adj: 0, gen: (w, h) => poly([[w * 0.38, 0], [w * 0.72, 0], [w * 0.55, h * 0.36], [w * 0.85, h * 0.36], [w * 0.25, h], [w * 0.4, h * 0.52], [w * 0.12, h * 0.52]]) },
  moon: { label: 'Moon', group: 'Symbols', adj: 0.5, gen: (w, h, a) => { const ix = w * (0.25 + a * 0.6); return `M${f(w)} 0` + `A${f(w)} ${f(h / 2)} 0 0 0 ${f(w)} ${f(h)}` + `A${f(ix)} ${f(h / 2)} 0 0 1 ${f(w)} 0Z`; } },
  cloud: { label: 'Cloud', group: 'Symbols', adj: 0, gen: (w, h) => `M${f(w * 0.25)} ${f(h * 0.9)}C${f(w * 0.05)} ${f(h * 0.9)} ${f(-w * 0.02)} ${f(h * 0.6)} ${f(w * 0.15)} ${f(h * 0.5)}C${f(w * 0.1)} ${f(h * 0.25)} ${f(w * 0.35)} ${f(h * 0.12)} ${f(w * 0.45)} ${f(h * 0.25)}C${f(w * 0.55)} ${f(h * 0.02)} ${f(w * 0.85)} ${f(h * 0.08)} ${f(w * 0.82)} ${f(h * 0.38)}C${f(w * 1.02)} ${f(h * 0.4)} ${f(w * 1.02)} ${f(h * 0.9)} ${f(w * 0.78)} ${f(h * 0.9)}Z` },
  callout: { label: 'Speech Bubble', group: 'Callouts', adj: 0.25, gen: (w, h, a) => { const bh = h * 0.78, r = Math.min(w, bh) * 0.12, tx = w * a; return `M${f(r)} 0H${f(w - r)}Q${f(w)} 0 ${f(w)} ${f(r)}V${f(bh - r)}Q${f(w)} ${f(bh)} ${f(w - r)} ${f(bh)}H${f(tx + w * 0.12)}L${f(tx)} ${f(h)}L${f(tx + w * 0.02)} ${f(bh)}H${f(r)}Q0 ${f(bh)} 0 ${f(bh - r)}V${f(r)}Q0 0 ${f(r)} 0Z`; } },
  roundCallout: { label: 'Thought Bubble', group: 'Callouts', adj: 0.25, gen: (w, h, a) => { const bh = h * 0.8; const tx = w * a; return ellipse(w, bh, w / 2, bh / 2, w / 2, bh / 2) + ellipse(0, 0, tx + w * 0.06, bh + h * 0.07, w * 0.05, h * 0.05) + ellipse(0, 0, tx, h - h * 0.03, w * 0.03, h * 0.03); } },
  bracketPair: { label: 'Brackets', group: 'Symbols', adj: 0.1, gen: (w, h, a) => { const d = Math.min(w, h) * a; const t = Math.max(2, Math.min(w, h) * 0.04); return poly([[d, 0], [d + t, 0], [d + t, t], [t + t, t], [t + t, h - t], [d + t, h - t], [d + t, h], [d, h], [0, h], [0, 0]]).replace(/Z$/, 'Z') + poly([[w - d, 0], [w, 0], [w, h], [w - d - t, h], [w - d - t, h - t], [w - t - t, h - t], [w - t - t, t], [w - d - t, t], [w - d - t, 0]]); } },
  wave: { label: 'Wave', group: 'Symbols', adj: 0.15, gen: (w, h, a) => { const d = h * a; return `M0 ${f(d)}C${f(w * 0.33)} ${f(-d)} ${f(w * 0.66)} ${f(d * 3)} ${f(w)} ${f(d)}V${f(h - d)}C${f(w * 0.66)} ${f(h + d)} ${f(w * 0.33)} ${f(h - 3 * d)} 0 ${f(h - d)}Z`; } },
};

function reverseEllipse(w: number, h: number, d: number): string {
  const cx = w / 2, cy = h / 2, rx = Math.max(0.5, w / 2 - d), ry = Math.max(0.5, h / 2 - d);
  const kx = rx * 0.5523, ky = ry * 0.5523;
  return `M${f(cx - rx)} ${f(cy)}C${f(cx - rx)} ${f(cy + ky)} ${f(cx - kx)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)}` +
    `C${f(cx + kx)} ${f(cy + ry)} ${f(cx + rx)} ${f(cy + ky)} ${f(cx + rx)} ${f(cy)}` +
    `C${f(cx + rx)} ${f(cy - ky)} ${f(cx + kx)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)}` +
    `C${f(cx - kx)} ${f(cy - ry)} ${f(cx - rx)} ${f(cy - ky)} ${f(cx - rx)} ${f(cy)}Z`;
}

export function shapePath(kind: ShapeKind, w: number, h: number, adj: number): string {
  const s = SHAPES[kind] || SHAPES.rect;
  return s.gen(Math.max(0.5, w), Math.max(0.5, h), adj);
}

/** Shapes whose fill uses evenodd (holes). */
export const EVENODD = new Set<ShapeKind>(['frame', 'donut']);

/** Inner text rectangle (fractions) so text sits inside the visible shape. */
export function textInset(kind: ShapeKind): [number, number, number, number] {
  switch (kind) {
    case 'ellipse': case 'donut': return [0.146, 0.146, 0.146, 0.146];
    case 'triangle': return [0.5, 0.25, 0.05, 0.25];
    case 'diamond': return [0.25, 0.25, 0.25, 0.25];
    case 'star5': case 'star6': case 'star4': case 'star8': return [0.3, 0.28, 0.25, 0.28];
    case 'callout': case 'roundCallout': return [0.04, 0.06, 0.26, 0.06];
    case 'cylinder': return [0.2, 0.04, 0.1, 0.04];
    case 'arrowRight': case 'arrowLeft': case 'arrowLeftRight': return [0.25, 0.12, 0.25, 0.12];
    default: return [0, 0, 0, 0];
  }
}

export const SHAPE_GROUPS = ['Basic', 'Arrows', 'Stars', 'Symbols', 'Callouts'];
