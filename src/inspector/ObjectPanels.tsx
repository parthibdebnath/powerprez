import { Crop, ImagePlus, Plus, Minus, RotateCcw } from 'lucide-react';
import type { SlideElement, ImageElement, TableElement, ChartElement, MediaElement, ShapeKind, ImageFilters, ChartType, TableCell } from '../model/types';
import { updateElements, useEditor, update } from '../store/editor';
import { Section, Row, PopUp, NumberField, Slider, Checkbox, Switch } from '../ui/controls';
import { ColorWell } from '../ui/ColorPicker';
import { StrokeEditor, ShadowEditor, OpacityRow, useTheme } from './shared';
import { SHAPES } from '../model/shapes';
import { pickFiles, importImage } from '../io/images';
import { seriesColor } from '../render/ChartView';

// ============================== Image ==============================

const NO_FILTERS: ImageFilters = { brightness: 1, contrast: 1, saturate: 1, grayscale: 0, sepia: 0, blur: 0 };

export function ImagePanel({ el }: { el: ImageElement }) {
  const theme = useTheme();
  const set = (fn: (x: ImageElement) => void, key?: string) => updateElements([el.id], (x) => { if (x.type === 'image') fn(x as ImageElement); }, { key });
  const f = el.filters || NO_FILTERS;
  const setF = (k: keyof ImageFilters, v: number) => set((x) => { x.filters = { ...(x.filters || NO_FILTERS), [k]: v }; }, 'f-' + k);
  const replace = async () => {
    const [file] = await pickFiles('image/*', false);
    if (!file) return;
    const a = await importImage(file, file.name);
    update((d) => { d.assets[a.id] = a; }, { history: false });
    set((x) => {
      x.assetId = a.id; x.crop = { l: 0, t: 0, r: 0, b: 0 };
      const ar = (a.width || 1) / (a.height || 1);
      x.h = x.w / ar;
    });
  };
  return (
    <>
      <Section title="Image" collapsible={false}>
        <Row>
          <button className="btn" style={{ flex: 1 }} onClick={() => useEditor.setState({ cropId: el.id })}><Crop size={13} /> Crop</button>
          <button className="btn" style={{ flex: 1 }} onClick={replace}><ImagePlus size={13} /> Replace…</button>
        </Row>
        {(el.crop.l || el.crop.r || el.crop.t || el.crop.b) ? <button className="btn" onClick={() => set((x) => { const fw = x.w / (1 - x.crop.l - x.crop.r), fh = x.h / (1 - x.crop.t - x.crop.b); x.x -= x.crop.l * fw; x.y -= x.crop.t * fh; x.w = fw; x.h = fh; x.crop = { l: 0, t: 0, r: 0, b: 0 }; })}><RotateCcw size={13} /> Reset Crop</button> : null}
        <Row label="Mask">
          <PopUp<string> value={el.mask || 'none'} onChange={(m) => set((x) => { x.mask = m === 'none' ? null : (m as ShapeKind); })}
            options={[{ value: 'none', label: 'None' }, ...(['ellipse', 'roundRect', 'triangle', 'diamond', 'hexagon', 'star5', 'heart', 'pentagon', 'octagon', 'cloud', 'teardrop'] as ShapeKind[]).map((k) => ({ value: k, label: SHAPES[k].label }))]} />
        </Row>
        {!el.mask && (
          <Row label="Corners">
            <Slider value={el.radius} min={0} max={Math.min(el.w, el.h) / 2} step={1} onChange={(v) => set((x) => { x.radius = v; }, 'radius')} />
            <NumberField value={el.radius} min={0} max={2000} unit="pt" width={66} onChange={(v) => set((x) => { x.radius = v; }, 'radius')} />
          </Row>
        )}
      </Section>
      <Section title="Adjust">
        <Row label="Exposure"><Slider value={f.brightness} min={0.2} max={2} onChange={(v) => setF('brightness', v)} /></Row>
        <Row label="Contrast"><Slider value={f.contrast} min={0.2} max={2} onChange={(v) => setF('contrast', v)} /></Row>
        <Row label="Saturation"><Slider value={f.saturate} min={0} max={2} onChange={(v) => setF('saturate', v)} /></Row>
        <Row label="Grayscale"><Slider value={f.grayscale} min={0} max={1} onChange={(v) => setF('grayscale', v)} /></Row>
        <Row label="Sepia"><Slider value={f.sepia} min={0} max={1} onChange={(v) => setF('sepia', v)} /></Row>
        <Row label="Blur"><Slider value={f.blur} min={0} max={40} step={0.5} onChange={(v) => setF('blur', v)} /></Row>
        {el.filters && <button className="btn" onClick={() => set((x) => { x.filters = null; })}>Reset Adjustments</button>}
      </Section>
      <Section title="Border & Effects">
        <StrokeEditor value={el.stroke} theme={theme} onChange={(s, key) => set((x) => { x.stroke = s; }, key)} />
        <ShadowEditor value={el.shadow} theme={theme} onChange={(s, key) => set((x) => { x.shadow = s; }, key)} />
        <OpacityRow value={el.opacity} onChange={(v, key) => set((x) => { x.opacity = v; }, key)} />
      </Section>
      <Section title="Accessibility" defaultOpen={false}>
        <textarea className="field" rows={3} placeholder="Describe this image for screen readers" value={el.alt || ''} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => set((x) => { x.alt = e.target.value; }, 'alt')} />
      </Section>
    </>
  );
}

// ============================== Table ==============================

export function TablePanel({ el }: { el: TableElement }) {
  const theme = useTheme();
  const editing = useEditor((s) => s.editingId);
  const cur = editing?.startsWith(el.id + ':') ? editing.split(':').slice(1).map(Number) : null;
  const st = el.style;
  const set = (fn: (x: TableElement) => void, key?: string) => updateElements([el.id], (x) => { if (x.type === 'table') fn(x as TableElement); }, { key });
  const r0 = cur ? cur[0] : el.rows.length - 1, c0 = cur ? cur[1] : el.cols.length - 1;

  const addRow = (after: boolean) => set((x) => {
    const at = after ? r0 + 1 : r0;
    const h = 1 / (x.rows.length + 1);
    x.rows = x.rows.map((r) => r * (1 - h));
    x.rows.splice(at, 0, h);
    x.cells.splice(at, 0, x.cols.map(() => ({ html: '<p><br></p>' })));
    x.h = x.h * (1 + h / (1 - h));
  });
  const delRow = () => set((x) => {
    if (x.rows.length <= 1) return;
    const removed = x.rows[r0];
    x.rows.splice(r0, 1); x.cells.splice(r0, 1);
    x.rows = x.rows.map((r) => r / (1 - removed));
    x.h *= 1 - removed;
  });
  const addCol = (after: boolean) => set((x) => {
    const at = after ? c0 + 1 : c0;
    const w = 1 / (x.cols.length + 1);
    x.cols = x.cols.map((c) => c * (1 - w));
    x.cols.splice(at, 0, w);
    x.cells.forEach((row) => row.splice(at, 0, { html: '<p><br></p>' }));
  });
  const delCol = () => set((x) => {
    if (x.cols.length <= 1) return;
    const removed = x.cols[c0];
    x.cols.splice(c0, 1); x.cells.forEach((row) => row.splice(c0, 1));
    x.cols = x.cols.map((c) => c / (1 - removed));
  });
  const evenCols = () => set((x) => { x.cols = x.cols.map(() => 1 / x.cols.length); });
  const evenRows = () => set((x) => { x.rows = x.rows.map(() => 1 / x.rows.length); });
  const cell: TableCell | undefined = cur ? el.cells[cur[0]]?.[cur[1]] : undefined;

  return (
    <>
      <Section title="Table" collapsible={false}>
        <Row label="Rows">
          <span className="label-2" style={{ width: 22 }}>{el.rows.length}</span>
          <button className="btn icon" title="Add Row Above" onClick={() => addRow(false)}><Plus size={12} />↑</button>
          <button className="btn icon" title="Add Row Below" onClick={() => addRow(true)}><Plus size={12} />↓</button>
          <button className="btn icon" title="Delete Row" onClick={delRow}><Minus size={13} /></button>
        </Row>
        <Row label="Columns">
          <span className="label-2" style={{ width: 22 }}>{el.cols.length}</span>
          <button className="btn icon" title="Add Column Left" onClick={() => addCol(false)}><Plus size={12} />←</button>
          <button className="btn icon" title="Add Column Right" onClick={() => addCol(true)}><Plus size={12} />→</button>
          <button className="btn icon" title="Delete Column" onClick={delCol}><Minus size={13} /></button>
        </Row>
        <Row><button className="btn" style={{ flex: 1 }} onClick={evenCols}>Even Columns</button><button className="btn" style={{ flex: 1 }} onClick={evenRows}>Even Rows</button></Row>
        <div className="insp-cap">{cur ? `Editing cell ${cur[0] + 1}, ${cur[1] + 1} · Tab moves to the next cell` : 'Double-click a cell to edit · rows/columns are added next to the last cell'}</div>
      </Section>
      <Section title="Style">
        <Checkbox checked={st.headerRow} onChange={(v) => set((x) => { x.style.headerRow = v; })} label="Header row" />
        <Checkbox checked={st.headerCol} onChange={(v) => set((x) => { x.style.headerCol = v; })} label="Header column" />
        <Checkbox checked={st.banded} onChange={(v) => set((x) => { x.style.banded = v; })} label="Alternating rows" />
        <Row label="Header"><ColorWell value={st.headerFill} theme={theme} onChange={(c) => set((x) => { x.style.headerFill = c; }, 'hf')} /><ColorWell value={st.headerColor} theme={theme} title="Header Text" onChange={(c) => set((x) => { x.style.headerColor = c; }, 'hc')} /></Row>
        <Row label="Rows"><ColorWell value={st.cellFill} theme={theme} title="Cell Fill" onChange={(c) => set((x) => { x.style.cellFill = c; }, 'cf')} /><ColorWell value={st.bandFill} theme={theme} title="Alternate Fill" onChange={(c) => set((x) => { x.style.bandFill = c; }, 'bf')} /></Row>
        <Row label="Borders">
          <PopUp value={st.borders} onChange={(b) => set((x) => { x.style.borders = b; })} options={[{ value: 'all', label: 'All Borders' }, { value: 'horizontal', label: 'Horizontal' }, { value: 'outer', label: 'Outside Only' }, { value: 'none', label: 'None' }]} />
        </Row>
        {st.borders !== 'none' && (
          <Row label=""><ColorWell value={st.borderColor} theme={theme} onChange={(c) => set((x) => { x.style.borderColor = c; }, 'bc')} /><NumberField value={st.borderWidth} min={0} max={20} precision={1} unit="pt" width={66} onChange={(v) => set((x) => { x.style.borderWidth = v; }, 'bw')} /></Row>
        )}
        <Row label="Padding"><NumberField value={st.cellPadding} min={0} max={80} unit="pt" width={66} onChange={(v) => set((x) => { x.style.cellPadding = v; }, 'cp')} /></Row>
      </Section>
      {cur && cell && (
        <Section title="Cell">
          <Row label="Fill">
            <ColorWell value={cell.fill || null} theme={theme} allowNone onNone={() => set((x) => { x.cells[cur[0]][cur[1]].fill = null; })} onChange={(c) => set((x) => { x.cells[cur[0]][cur[1]].fill = c; }, 'cellfill')} />
          </Row>
          <Row>
            <button className="btn" style={{ flex: 1 }} disabled={cur[1] + (cell.colSpan || 1) >= el.cols.length} onClick={() => set((x) => mergeCells(x, cur[0], cur[1], 'right'))}>Merge Right</button>
            <button className="btn" style={{ flex: 1 }} disabled={cur[0] + (cell.rowSpan || 1) >= el.rows.length} onClick={() => set((x) => mergeCells(x, cur[0], cur[1], 'down'))}>Merge Down</button>
          </Row>
          {((cell.colSpan || 1) > 1 || (cell.rowSpan || 1) > 1) && <button className="btn" onClick={() => set((x) => unmergeCell(x, cur[0], cur[1]))}>Unmerge Cells</button>}
          <Row label="Vertical">
            <PopUp value={cell.vAlign || 'middle'} onChange={(v) => set((x) => { x.cells[cur[0]][cur[1]].vAlign = v; })} options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} />
          </Row>
        </Section>
      )}
    </>
  );
}

function mergeCells(x: TableElement, r: number, c: number, dir: 'right' | 'down') {
  const cell = x.cells[r][c];
  const cs = cell.colSpan || 1, rs = cell.rowSpan || 1;
  if (dir === 'right') {
    const nc = c + cs;
    const other = x.cells[r][nc];
    if (!other || other.merged) return;
    const ocs = other.colSpan || 1;
    for (let rr = r; rr < r + rs; rr++) for (let cc = nc; cc < nc + ocs; cc++) { const t = x.cells[rr]?.[cc]; if (t) { if (rr === r && cc === nc && t.html.replace(/<[^>]+>/g, '').trim()) cell.html += t.html; t.merged = true; } }
    cell.colSpan = cs + ocs;
  } else {
    const nr = r + rs;
    const other = x.cells[nr]?.[c];
    if (!other || other.merged) return;
    const ors = other.rowSpan || 1;
    for (let rr = nr; rr < nr + ors; rr++) for (let cc = c; cc < c + cs; cc++) { const t = x.cells[rr]?.[cc]; if (t) { if (rr === nr && cc === c && t.html.replace(/<[^>]+>/g, '').trim()) cell.html += t.html; t.merged = true; } }
    cell.rowSpan = rs + ors;
  }
}

function unmergeCell(x: TableElement, r: number, c: number) {
  const cell = x.cells[r][c];
  for (let rr = r; rr < r + (cell.rowSpan || 1); rr++) for (let cc = c; cc < c + (cell.colSpan || 1); cc++) {
    const t = x.cells[rr]?.[cc];
    if (t && (rr !== r || cc !== c)) { t.merged = false; if (!t.html) t.html = '<p><br></p>'; }
  }
  cell.colSpan = 1; cell.rowSpan = 1;
}

// ============================== Chart ==============================

export function ChartPanel({ el }: { el: ChartElement }) {
  const theme = useTheme();
  const set = (fn: (x: ChartElement) => void, key?: string) => updateElements([el.id], (x) => { if (x.type === 'chart') fn(x as ChartElement); }, { key });
  const o = el.options;
  const pie = el.chartType === 'pie' || el.chartType === 'doughnut';
  return (
    <>
      <Section title="Chart" collapsible={false}>
        <Row label="Type">
          <PopUp<ChartType> value={el.chartType} onChange={(t) => set((x) => { x.chartType = t; })}
            options={[{ value: 'column', label: 'Column' }, { value: 'bar', label: 'Bar' }, { value: 'stackedColumn', label: 'Stacked Column' }, { value: 'line', label: 'Line' }, { value: 'area', label: 'Area' }, { value: 'scatter', label: 'Scatter' }, { value: 'pie', label: 'Pie' }, { value: 'doughnut', label: 'Doughnut' }]} />
        </Row>
        <Row label="Title"><input className="field" style={{ flex: 1 }} value={o.title} placeholder="None" onKeyDown={(e) => e.stopPropagation()} onChange={(e) => set((x) => { x.options.title = e.target.value; }, 'ct')} /></Row>
        <Row label="Legend"><PopUp value={o.legend} onChange={(v) => set((x) => { x.options.legend = v; })} options={[{ value: 'none', label: 'None' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'right', label: 'Right' }]} /></Row>
        {!pie && <Checkbox checked={o.gridlines} onChange={(v) => set((x) => { x.options.gridlines = v; })} label="Gridlines" />}
        <Checkbox checked={o.dataLabels} onChange={(v) => set((x) => { x.options.dataLabels = v; })} label="Value labels" />
        {(el.chartType === 'line' || el.chartType === 'area') && <Checkbox checked={o.smooth} onChange={(v) => set((x) => { x.options.smooth = v; })} label="Smooth lines" />}
        <Row label="Text">
          <ColorWell value={o.color} theme={theme} onChange={(c) => set((x) => { x.options.color = c; }, 'cc')} />
          <NumberField value={o.fontSize} min={8} max={96} unit="pt" width={66} onChange={(v) => set((x) => { x.options.fontSize = v; }, 'cfs')} />
        </Row>
      </Section>
      <Section title="Data">
        <div className="chart-data">
          <table>
            <thead>
              <tr>
                <th />
                {el.series.map((s, si) => (
                  <th key={si}>
                    <div className="cd-series">
                      {!pie && <ColorWell size="small" value={s.color || seriesColor(el, si, theme)} theme={theme} onChange={(c) => set((x) => { x.series[si].color = c; }, 'sc')} />}
                      <input value={s.name} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => set((x) => { x.series[si].name = e.target.value; }, 'sn')} />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {el.categories.map((c, ci) => (
                <tr key={ci}>
                  <td><input value={c} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => set((x) => { x.categories[ci] = e.target.value; }, 'cat')} /></td>
                  {el.series.map((s, si) => (
                    <td key={si}><input className="num" value={String(s.values[ci] ?? '')} inputMode="decimal" onKeyDown={(e) => e.stopPropagation()}
                      onChange={(e) => { const v = parseFloat(e.target.value); set((x) => { x.series[si].values[ci] = Number.isFinite(v) ? v : 0; }, 'val'); }} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Row wrap>
          <button className="btn" onClick={() => set((x) => { x.categories.push(`Item ${x.categories.length + 1}`); x.series.forEach((s) => s.values.push(0)); })}><Plus size={12} /> Row</button>
          <button className="btn" disabled={el.categories.length <= 1} onClick={() => set((x) => { x.categories.pop(); x.series.forEach((s) => s.values.pop()); })}><Minus size={12} /> Row</button>
          {!pie && <button className="btn" onClick={() => set((x) => { x.series.push({ name: `Series ${x.series.length + 1}`, values: x.categories.map(() => 0) }); })}><Plus size={12} /> Series</button>}
          {!pie && <button className="btn" disabled={el.series.length <= 1} onClick={() => set((x) => { x.series.pop(); })}><Minus size={12} /></button>}
        </Row>
        <div className="insp-cap">Tip: duplicate the slide, change the numbers, and use Morph to animate the chart.</div>
      </Section>
    </>
  );
}

// ============================== Media ==============================

export function MediaPanel({ el }: { el: MediaElement }) {
  const set = (fn: (x: MediaElement) => void, key?: string) => updateElements([el.id], (x) => { if (x.type === 'media') fn(x as MediaElement); }, { key });
  return (
    <Section title={el.kind === 'audio' ? 'Audio' : 'Video'} collapsible={false}>
      {(el.kind === 'embed' || el.url) && (
        <Row label="URL"><input className="field" style={{ flex: 1 }} value={el.url || ''} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => set((x) => { x.url = e.target.value; }, 'url')} /></Row>
      )}
      <Row label="Autoplay"><Switch checked={el.autoplay} onChange={(v) => set((x) => { x.autoplay = v; })} /></Row>
      <Row label="Loop"><Switch checked={el.loop} onChange={(v) => set((x) => { x.loop = v; })} /></Row>
      <Row label="Muted"><Switch checked={el.muted} onChange={(v) => set((x) => { x.muted = v; })} /></Row>
      <Row label="Controls"><Switch checked={el.controls} onChange={(v) => set((x) => { x.controls = v; })} /></Row>
      {el.kind !== 'audio' && (
        <Row label="Corners"><Slider value={el.radius} min={0} max={200} step={1} onChange={(v) => set((x) => { x.radius = v; }, 'mr')} /></Row>
      )}
      <div className="insp-cap">Media plays during the slideshow. Online videos need an internet connection.</div>
    </Section>
  );
}

export function GenericEffects({ el }: { el: SlideElement }) {
  const theme = useTheme();
  const set = (fn: (x: SlideElement) => void, key?: string) => updateElements([el.id], fn as never, { key });
  return (
    <Section title="Effects">
      <ShadowEditor value={el.shadow} theme={theme} onChange={(s, key) => set((x) => { x.shadow = s; }, key)} />
      <OpacityRow value={el.opacity} onChange={(v, key) => set((x) => { x.opacity = v; }, key)} />
    </Section>
  );
}
