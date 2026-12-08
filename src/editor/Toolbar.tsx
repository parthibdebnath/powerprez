import { useRef, useState, type ReactNode } from 'react';
import {
  PanelLeft, Plus, Play, Table, ChartColumn, Type, Shapes, Image, Share, Paintbrush, Sparkles, FileText, ChevronDown, Undo2, Redo2,
  ChartBar, ChartLine, ChartPie, ChartArea, ChartScatter, Film, Globe, Link, Music, StickyNote, MonitorPlay,
} from 'lucide-react';
import { useEditor, undo, redo } from '../store/editor';
import { Popover } from '../ui/Popover';
import { openMenu } from '../ui/Menu';
import * as C from './commands';
import * as A from './actions';
import { SHAPES, SHAPE_GROUPS, shapePath } from '../model/shapes';
import type { ShapeKind, ChartType } from '../model/types';
import { layoutSubmenu, insertOnlineVideo } from './menus';
import { promptDialog } from '../ui/Dialog';

function Item({ icon, label, onClick, active, menu, refEl, disabled, accent }: { icon: ReactNode; label: string; onClick?: (e: React.MouseEvent) => void; active?: boolean; menu?: boolean; refEl?: React.Ref<HTMLButtonElement>; disabled?: boolean; accent?: boolean }) {
  return (
    <button ref={refEl} className={'tb-item' + (active ? ' active' : '') + (accent ? ' accent' : '')} onClick={onClick} disabled={disabled} title={label}>
      <span className="tb-icon">{icon}{menu && <ChevronDown className="tb-chev" size={9} strokeWidth={3} />}</span>
      <span className="tb-label">{label}</span>
    </button>
  );
}

function ShapePicker({ onPick }: { onPick: (k: ShapeKind) => void }) {
  const [group, setGroup] = useState('Basic');
  return (
    <div className="shape-picker">
      <div className="sp-groups">
        {SHAPE_GROUPS.map((g) => <button key={g} className={'sp-group' + (g === group ? ' on' : '')} onClick={() => setGroup(g)}>{g}</button>)}
      </div>
      <div className="sp-grid">
        {(Object.entries(SHAPES) as [ShapeKind, (typeof SHAPES)[ShapeKind]][]).filter(([, v]) => v.group === group).map(([k, v]) => (
          <button key={k} className="sp-cell" title={v.label} onClick={() => onPick(k)}>
            <svg viewBox="-2 -2 44 44" width="38" height="38"><path d={shapePath(k, 40, 40, v.adj)} fill="currentColor" fillRule="evenodd" /></svg>
          </button>
        ))}
      </div>
      <div className="sp-lines">
        <button className="btn plain" onClick={() => { C.insertLine('line'); }}><svg width="28" height="14"><path d="M2 7h24" stroke="currentColor" strokeWidth="2" /></svg> Line</button>
        <button className="btn plain" onClick={() => { C.insertLine('arrow'); }}><svg width="28" height="14"><path d="M2 7h20M18 3l5 4-5 4" stroke="currentColor" strokeWidth="2" fill="none" /></svg> Arrow</button>
        <button className="btn plain" onClick={() => { C.insertLine('curve'); }}><svg width="28" height="14"><path d="M2 12Q14 -4 26 12" stroke="currentColor" strokeWidth="2" fill="none" /></svg> Curve</button>
      </div>
    </div>
  );
}

const CHARTS: { t: ChartType; label: string; icon: ReactNode }[] = [
  { t: 'column', label: 'Column', icon: <ChartColumn size={22} /> },
  { t: 'bar', label: 'Bar', icon: <ChartBar size={22} /> },
  { t: 'stackedColumn', label: 'Stacked', icon: <ChartColumn size={22} strokeWidth={2.6} /> },
  { t: 'line', label: 'Line', icon: <ChartLine size={22} /> },
  { t: 'area', label: 'Area', icon: <ChartArea size={22} /> },
  { t: 'scatter', label: 'Scatter', icon: <ChartScatter size={22} /> },
  { t: 'pie', label: 'Pie', icon: <ChartPie size={22} /> },
  { t: 'doughnut', label: 'Doughnut', icon: <ChartPie size={22} strokeWidth={1.2} /> },
];

function TablePicker({ onPick }: { onPick: (r: number, c: number) => void }) {
  const [hover, setHover] = useState<[number, number]>([3, 3]);
  return (
    <div className="table-picker">
      <div className="tp-grid" onMouseLeave={() => setHover([3, 3])}>
        {Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (
          <div key={`${r}-${c}`} className={'tp-cell' + (r < hover[0] && c < hover[1] ? ' on' : '')}
            onMouseEnter={() => setHover([r + 1, c + 1])} onClick={() => onPick(r + 1, c + 1)} />
        )))}
      </div>
      <div className="tp-label">{hover[0]} × {hover[1]} Table</div>
    </div>
  );
}

export function Toolbar() {
  const navigator = useEditor((s) => s.navigator);
  const inspector = useEditor((s) => s.inspector);
  const zoom = useEditor((s) => s.zoom);
  const scale = useEditor((s) => s.scale);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const notes = useEditor((s) => s.notes);
  const [pop, setPop] = useState<null | 'shape' | 'chart' | 'table'>(null);
  const refs = { shape: useRef<HTMLButtonElement>(null), chart: useRef<HTMLButtonElement>(null), table: useRef<HTMLButtonElement>(null), media: useRef<HTMLButtonElement>(null), zoom: useRef<HTMLButtonElement>(null), add: useRef<HTMLButtonElement>(null), play: useRef<HTMLButtonElement>(null) };
  const menuAt = (el: HTMLElement | null, items: Parameters<typeof openMenu>[0]) => { if (!el) return; const r = el.getBoundingClientRect(); openMenu(items, r.left, r.bottom + 4); };

  return (
    <div className="toolbar">
      <div className="tb-group">
        <Item icon={<PanelLeft size={18} />} label="View" active={navigator} onClick={() => useEditor.setState({ navigator: !navigator })} />
        <Item refEl={refs.zoom} icon={<span className="tb-zoom">{zoom === 'fit' ? 'Fit' : `${Math.round(scale * 100)}%`}</span>} label="Zoom" menu onClick={() => menuAt(refs.zoom.current, [
          { label: 'Fit Slide', checked: zoom === 'fit', action: () => A.zoomTo('fit') },
          'sep',
          ...[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((z) => ({ label: `${z * 100}%`, checked: zoom === z, action: () => A.zoomTo(z) })),
        ])} />
        <Item refEl={refs.add} icon={<Plus size={19} />} label="Add Slide" menu onClick={(e) => { if ((e.target as HTMLElement).closest('.tb-chev')) menuAt(refs.add.current, layoutSubmenu(false)); else menuAt(refs.add.current, layoutSubmenu(false)); }} />
      </div>
      <div className="tb-group">
        <Item icon={<Undo2 size={18} />} label="Undo" disabled={!canUndo} onClick={undo} />
        <Item icon={<Redo2 size={18} />} label="Redo" disabled={!canRedo} onClick={redo} />
      </div>
      <div className="tb-group center">
        <Item refEl={refs.play} icon={<Play size={18} fill="currentColor" />} label="Play" accent onClick={(e) => { (e.currentTarget as HTMLElement).blur(); if (e.altKey) A.playWithPresenter(); else A.play(); }} />
        <button className="tb-item tb-more" title="More ways to play" aria-label="More ways to play" onClick={() => {
          menuAt(refs.play.current, [
            { label: 'Play Slideshow', shortcut: 'Mod+Enter', action: () => A.play() },
            { label: 'Play from Beginning', shortcut: 'Mod+Shift+Enter', action: () => A.play(true) },
            { label: 'Play with Presenter View', shortcut: 'Mod+Alt+Enter', icon: <MonitorPlay size={14} />, action: () => A.playWithPresenter() },
          ]);
        }}><ChevronDown size={11} strokeWidth={3} /></button>
        <span className="tb-space" />
        <Item refEl={refs.table} icon={<Table size={18} />} label="Table" active={pop === 'table'} onClick={() => setPop(pop === 'table' ? null : 'table')} />
        <Item refEl={refs.chart} icon={<ChartColumn size={18} />} label="Chart" active={pop === 'chart'} onClick={() => setPop(pop === 'chart' ? null : 'chart')} />
        <Item icon={<Type size={18} />} label="Text" onClick={C.insertTextBox} />
        <Item refEl={refs.shape} icon={<Shapes size={18} />} label="Shape" active={pop === 'shape'} onClick={() => setPop(pop === 'shape' ? null : 'shape')} />
        <Item refEl={refs.media} icon={<Image size={18} />} label="Media" menu onClick={() => menuAt(refs.media.current, [
          { label: 'Image…', icon: <Image size={14} />, shortcut: 'Mod+Shift+I', action: C.chooseImage },
          { label: 'Image from Web…', icon: <Link size={14} />, action: async () => { const u = await promptDialog('Insert Image from Web', '', 'https://…/image.jpg'); if (u) C.insertImageFromUrl(u.trim()); } },
          'sep',
          { label: 'Video…', icon: <Film size={14} />, action: C.chooseMedia },
          { label: 'Audio…', icon: <Music size={14} />, action: C.chooseMedia },
          { label: 'Video from Link (.mp4, YouTube…)…', icon: <Globe size={14} />, action: insertOnlineVideo },
        ])} />
        <span className="tb-space" />
        <Item icon={<StickyNote size={18} />} label="Notes" active={notes} onClick={() => useEditor.setState({ notes: !notes })} />
      </div>
      <div className="tb-group right">
        <Item icon={<Share size={18} />} label="Share" onClick={A.openShare} />
        <span className="tb-space" />
        <div className="tb-seg">
          <Item icon={<Paintbrush size={18} />} label="Format" active={inspector === 'format'} onClick={() => A.toggleInspector('format')} />
          <Item icon={<Sparkles size={18} />} label="Animate" active={inspector === 'animate'} onClick={() => A.toggleInspector('animate')} />
          <Item icon={<FileText size={18} />} label="Document" active={inspector === 'document'} onClick={() => A.toggleInspector('document')} />
        </div>
      </div>

      <Popover anchor={refs.shape.current} open={pop === 'shape'} onClose={() => setPop(null)} width={316}>
        <ShapePicker onPick={(k) => { C.insertShape(k); setPop(null); }} />
      </Popover>
      <Popover anchor={refs.chart.current} open={pop === 'chart'} onClose={() => setPop(null)} width={300}>
        <div className="chart-picker">
          {CHARTS.map((c) => (
            <button key={c.t} className="cp-cell" onClick={() => { C.insertChart(c.t); setPop(null); }}>{c.icon}<span>{c.label}</span></button>
          ))}
        </div>
      </Popover>
      <Popover anchor={refs.table.current} open={pop === 'table'} onClose={() => setPop(null)} width={232}>
        <TablePicker onPick={(r, c) => { C.insertTable(r, c); setPop(null); }} />
      </Popover>
    </div>
  );
}
