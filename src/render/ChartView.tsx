import { memo } from 'react';
import type { ChartElement, Theme } from '../model/types';
import { resolveColor, resolveFont, withAlpha } from '../model/util';

const ACCENTS = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const;

export function seriesColor(el: ChartElement, i: number, theme: Theme): string {
  const c = el.series[i]?.color;
  return c ? resolveColor(c, theme) : theme.colors[ACCENTS[i % 6]];
}

function niceScale(min: number, max: number, ticks = 5) {
  if (min === max) { max = min + 1; }
  const span = max - min;
  const step0 = span / ticks;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}

const fmt = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(0) + 'K';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

function smoothPath(pts: [number, number][]): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${c1x} ${c1y} ${c2x} ${c2y} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

export const ChartView = memo(function ChartView({ el, theme }: { el: ChartElement; theme: Theme }) {
  const { w, h, options: o } = el;
  const color = resolveColor(o.color, theme);
  const font = resolveFont(o.fontFamily, theme);
  const fs = o.fontSize;
  const grid = withAlpha(color, 0.14);
  const n = el.categories.length;
  const S = el.series;

  let top = 8, bottom = 8, left = 8, right = 8;
  if (o.title) top += fs * 1.8;
  const legendItems = S.map((s, i) => ({ name: s.name, color: seriesColor(el, i, theme) }));
  const isPie = el.chartType === 'pie' || el.chartType === 'doughnut';
  const legendNames = isPie ? el.categories.map((c, i) => ({ name: c, color: theme.colors[ACCENTS[i % 6]] })) : legendItems;
  if (o.legend === 'top') top += fs * 1.8;
  if (o.legend === 'bottom') bottom += fs * 1.8;
  if (o.legend === 'right') right += Math.min(w * 0.3, fs * 8);

  const legend = o.legend !== 'none' && (
    <g fontSize={fs * 0.85}>
      {legendNames.map((it, i) => {
        if (o.legend === 'right') {
          const y = top + i * fs * 1.5;
          return <g key={i} transform={`translate(${w - right + fs},${y})`}><rect width={fs * 0.7} height={fs * 0.7} rx={fs * 0.15} fill={it.color} /><text x={fs} y={fs * 0.62} fill={color}>{it.name}</text></g>;
        }
        const itemW = Math.min((w - 40) / legendNames.length, fs * 8);
        const total = itemW * legendNames.length;
        const x = (w - total) / 2 + i * itemW;
        const y = o.legend === 'top' ? (o.title ? fs * 1.8 : 0) + fs * 0.4 : h - fs * 1.3;
        return <g key={i} transform={`translate(${x},${y})`}><rect width={fs * 0.7} height={fs * 0.7} rx={fs * 0.15} fill={it.color} /><text x={fs} y={fs * 0.62} fill={color}>{it.name}</text></g>;
      })}
    </g>
  );

  let body: React.ReactNode = null;

  if (isPie) {
    const vals = el.categories.map((_, i) => Math.max(0, S[0]?.values[i] ?? 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cw = w - left - right, ch = h - top - bottom;
    const r = Math.max(1, Math.min(cw, ch) / 2 - 4);
    const cx = left + cw / 2, cy = top + ch / 2;
    const inner = el.chartType === 'doughnut' ? r * 0.58 : 0;
    let a0 = -Math.PI / 2;
    body = vals.map((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
      const full = v / total > 0.9999;
      const d = full
        ? `M${p(r, 0)}A${r} ${r} 0 1 1 ${p(r, Math.PI)}A${r} ${r} 0 1 1 ${p(r, 0)}` + (inner ? `M${p(inner, 0)}A${inner} ${inner} 0 1 0 ${p(inner, Math.PI)}A${inner} ${inner} 0 1 0 ${p(inner, 0)}` : '')
        : inner
          ? `M${p(r, a0)}A${r} ${r} 0 ${large} 1 ${p(r, a1)}L${p(inner, a1)}A${inner} ${inner} 0 ${large} 0 ${p(inner, a0)}Z`
          : `M${cx} ${cy}L${p(r, a0)}A${r} ${r} 0 ${large} 1 ${p(r, a1)}Z`;
      const mid = (a0 + a1) / 2;
      const lr = inner ? (r + inner) / 2 : r * 0.62;
      const label = o.dataLabels && v > 0 && (
        <text x={cx + lr * Math.cos(mid)} y={cy + lr * Math.sin(mid)} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={600} fontSize={fs * 0.85}>
          {Math.round((v / total) * 100)}%
        </text>
      );
      a0 = a1;
      return <g key={i}><path d={d} fill={theme.colors[ACCENTS[i % 6]]} fillRule="evenodd" stroke={resolveColor(theme.colors.bg, theme)} strokeWidth={Math.max(1, r * 0.012)} />{label}</g>;
    });
  } else {
    const horizontal = el.chartType === 'bar';
    const stacked = el.chartType === 'stackedColumn';
    let lo = 0, hi = 0;
    if (stacked) {
      for (let i = 0; i < n; i++) {
        let pos = 0, neg = 0;
        S.forEach((s) => { const v = s.values[i] ?? 0; if (v >= 0) pos += v; else neg += v; });
        hi = Math.max(hi, pos); lo = Math.min(lo, neg);
      }
    } else {
      S.forEach((s) => s.values.forEach((v) => { hi = Math.max(hi, v); lo = Math.min(lo, v); }));
    }
    const sc = niceScale(o.min ?? lo, o.max ?? hi);
    const yLabelW = fs * 0.62 * Math.max(...[sc.min, sc.max].map((v) => fmt(v).length)) + fs * 0.6;
    if (horizontal) { left += fs * 0.6 * Math.max(3, ...el.categories.map((c) => c.length)) * 0.95; bottom += fs * 1.4; }
    else { left += yLabelW; bottom += fs * 1.5; }
    const pw = Math.max(1, w - left - right), ph = Math.max(1, h - top - bottom);
    const vmap = (v: number) => (v - sc.min) / (sc.max - sc.min);
    const ticks: number[] = [];
    for (let v = sc.min; v <= sc.max + sc.step / 2; v += sc.step) ticks.push(Math.round(v * 1e6) / 1e6);

    const axis = (
      <g fontSize={fs * 0.8} fill={withAlpha(color, 0.7)}>
        {ticks.map((v, i) => {
          if (horizontal) {
            const x = left + vmap(v) * pw;
            return <g key={i}>{o.gridlines && <line x1={x} x2={x} y1={top} y2={top + ph} stroke={grid} strokeWidth={1.5} />}<text x={x} y={top + ph + fs * 1.1} textAnchor="middle">{fmt(v)}</text></g>;
          }
          const y = top + ph - vmap(v) * ph;
          return <g key={i}>{o.gridlines && <line x1={left} x2={left + pw} y1={y} y2={y} stroke={grid} strokeWidth={1.5} />}<text x={left - fs * 0.4} y={y} textAnchor="end" dominantBaseline="central">{fmt(v)}</text></g>;
        })}
        {el.categories.map((c, i) => {
          const band = (horizontal ? ph : pw) / Math.max(1, n);
          const pos = (horizontal ? top : left) + band * (i + 0.5);
          const isLine = el.chartType === 'line' || el.chartType === 'area' || el.chartType === 'scatter';
          const lpos = isLine && n > 1 ? (horizontal ? top : left) + ((horizontal ? ph : pw) * i) / (n - 1) : pos;
          return horizontal
            ? <text key={'c' + i} x={left - fs * 0.4} y={pos} textAnchor="end" dominantBaseline="central">{c}</text>
            : <text key={'c' + i} x={lpos} y={top + ph + fs * 1.15} textAnchor="middle">{c}</text>;
        })}
      </g>
    );

    const zero = vmap(Math.max(sc.min, Math.min(sc.max, 0)));
    let marks: React.ReactNode;
    if (el.chartType === 'column' || el.chartType === 'bar' || stacked) {
      const band = (horizontal ? ph : pw) / Math.max(1, n);
      const groupW = band * 0.72;
      const bw = stacked ? groupW : groupW / Math.max(1, S.length);
      const rects: React.ReactNode[] = [];
      for (let i = 0; i < n; i++) {
        let posAcc = 0, negAcc = 0;
        S.forEach((s, si) => {
          const v = s.values[i] ?? 0;
          let a: number, b: number;
          if (stacked) {
            if (v >= 0) { a = vmap(posAcc); posAcc += v; b = vmap(posAcc); } else { a = vmap(negAcc); negAcc += v; b = vmap(negAcc); }
          } else { a = zero; b = vmap(v); }
          const lo2 = Math.min(a, b), hi2 = Math.max(a, b);
          const off = band * i + (band - groupW) / 2 + (stacked ? 0 : bw * si);
          const fill = seriesColor(el, si, theme);
          const r = Math.min(bw * 0.12, 10);
          if (horizontal) {
            const x = left + lo2 * pw, wv = (hi2 - lo2) * pw, y = top + off;
            rects.push(<rect key={`${i}-${si}`} x={x} y={y + bw * 0.06} width={Math.max(0, wv)} height={bw * 0.88} rx={stacked ? 0 : r} fill={fill} />);
            if (o.dataLabels) rects.push(<text key={`l${i}-${si}`} x={x + wv + fs * 0.3} y={y + bw / 2} dominantBaseline="central" fontSize={fs * 0.75} fill={color}>{fmt(v)}</text>);
          } else {
            const y = top + ph - hi2 * ph, hv = (hi2 - lo2) * ph, x = left + off;
            rects.push(<rect key={`${i}-${si}`} x={x + bw * 0.06} y={y} width={bw * 0.88} height={Math.max(0, hv)} rx={stacked ? 0 : r} fill={fill} />);
            if (o.dataLabels) rects.push(<text key={`l${i}-${si}`} x={x + bw / 2} y={stacked ? y + hv / 2 : y - fs * 0.35} textAnchor="middle" dominantBaseline={stacked ? 'central' : 'auto'} fontSize={fs * 0.75} fill={stacked ? '#fff' : color}>{fmt(v)}</text>);
          }
        });
      }
      marks = rects;
    } else {
      const xAt = (i: number) => left + (n > 1 ? (pw * i) / (n - 1) : pw / 2);
      const yAt = (v: number) => top + ph - vmap(v) * ph;
      marks = S.map((s, si) => {
        const pts: [number, number][] = s.values.slice(0, n).map((v, i) => [xAt(i), yAt(v)]);
        const col = seriesColor(el, si, theme);
        const d = o.smooth ? smoothPath(pts) : pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join('');
        const sw = Math.max(2, fs * 0.16);
        return (
          <g key={si}>
            {el.chartType === 'area' && pts.length > 1 && <path d={`${d}L${pts[pts.length - 1][0]} ${yAt(Math.max(sc.min, 0))}L${pts[0][0]} ${yAt(Math.max(sc.min, 0))}Z`} fill={withAlpha(col, 0.28)} />}
            {el.chartType !== 'scatter' && <path d={d} fill="none" stroke={col} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />}
            {(el.chartType === 'scatter' || el.chartType === 'line') && pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={el.chartType === 'scatter' ? sw * 2.2 : sw * 1.5} fill={el.chartType === 'scatter' ? col : resolveColor(theme.colors.bg, theme)} stroke={col} strokeWidth={sw} />)}
            {o.dataLabels && pts.map((p, i) => <text key={'t' + i} x={p[0]} y={p[1] - fs * 0.6} textAnchor="middle" fontSize={fs * 0.75} fill={color}>{fmt(s.values[i])}</text>)}
          </g>
        );
      });
    }
    body = <>{axis}{marks}</>;
  }

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} fontFamily={font} fontSize={fs} fill={color}>
      {o.title && <text x={w / 2} y={fs * 1.1} textAnchor="middle" fontWeight={600} fontSize={fs * 1.15} fill={color}>{o.title}</text>}
      {body}
      {legend}
    </svg>
  );
});
