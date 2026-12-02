import type { SlideElement, Fill, Theme, ShapeKind, ArrowHead, Glass } from '../model/types';
import { GLASS_DEFAULT, GLASS_PRESETS } from '../render/Glass';
import { Switch } from '../ui/controls';
import { updateElements, updateSlide, currentSlide, useEditor } from '../store/editor';
import { Section, Row, PopUp, NumberField, Slider, Checkbox, Segmented } from '../ui/controls';
import { ColorWell } from '../ui/ColorPicker';
import { FillEditor, StrokeEditor, ShadowEditor, OpacityRow, useTheme } from './shared';
import { SHAPES, SHAPE_GROUPS } from '../model/shapes';
import { LAYOUTS } from '../model/defaults';
import * as C from '../editor/commands';
import { SlideThumb } from '../render/SlideView';
import { makeSlide } from '../model/defaults';
import { useMemo } from 'react';
import { resolveColor } from '../model/util';
import { ObjectsList } from './ObjectsList';

const ids = (els: SlideElement[]) => els.map((e) => e.id);

function Presets({ els, theme }: { els: SlideElement[]; theme: Theme }) {
  const presets: { fill: Fill; stroke: SlideElement extends never ? never : { color: string; width: number; dash: 'solid' } | null; text: string }[] = [
    { fill: { type: 'solid', color: '@accent1' }, stroke: null, text: '#ffffff' },
    { fill: { type: 'solid', color: '@accent2' }, stroke: null, text: '#ffffff' },
    { fill: { type: 'solid', color: '@accent3' }, stroke: null, text: '#ffffff' },
    { fill: { type: 'solid', color: '@bg2' }, stroke: null, text: '@text' },
    { fill: { type: 'none' }, stroke: { color: '@accent1', width: 6, dash: 'solid' }, text: '@accent1' },
    { fill: { type: 'gradient', kind: 'linear', angle: 135, stops: [{ offset: 0, color: '@accent1' }, { offset: 1, color: '@accent5' }] }, stroke: null, text: '#ffffff' },
    { fill: { type: 'solid', color: '@text' }, stroke: null, text: '@bg' },
    { fill: { type: 'solid', color: '@accent4' }, stroke: null, text: '#ffffff' },
  ];
  return (
    <div className="style-presets">
      {presets.map((p, i) => {
        const bg = p.fill.type === 'solid' ? resolveColor(p.fill.color, theme) : p.fill.type === 'gradient' ? `linear-gradient(135deg, ${resolveColor(p.fill.stops[0].color, theme)}, ${resolveColor(p.fill.stops[1].color, theme)})` : 'transparent';
        return (
          <button key={i} className="style-preset" style={{ background: bg, boxShadow: p.stroke ? `inset 0 0 0 3px ${resolveColor(p.stroke.color, theme)}` : undefined, color: resolveColor(p.text, theme) }}
            onClick={() => updateElements(ids(els), (e) => {
              if (e.type === 'shape' || e.type === 'text') { e.fill = structuredClone(p.fill); e.stroke = p.stroke ? { ...p.stroke } : null; if (e.text && e.type === 'shape') e.text.style.color = p.text; }
            })}>Aa</button>
        );
      })}
    </div>
  );
}

export function StylePanel({ els }: { els: SlideElement[] }) {
  const theme = useTheme();
  const e = els[0];
  const all = ids(els);
  const fillable = els.filter((x) => x.type === 'shape' || x.type === 'text');
  const set = (fn: (x: SlideElement) => void, key?: string) => updateElements(all, fn as never, { key });

  return (
    <>
      {e.type === 'shape' && <Section title="Shape Styles" collapsible={false}><Presets els={els} theme={theme} /></Section>}
      {e.type === 'shape' && <GlassSection els={els} theme={theme} />}
      {fillable.length > 0 && (e.type === 'shape' || e.type === 'text') && !(e.type === 'shape' && e.glass) && (
        <Section title="Fill">
          <FillEditor value={e.fill} theme={theme} onChange={(f, key) => updateElements(ids(fillable), (x) => { if (x.type === 'shape' || x.type === 'text') x.fill = f; }, { key })} />
        </Section>
      )}
      {(e.type === 'shape' || e.type === 'text') && (
        <Section title="Border">
          <StrokeEditor value={e.stroke} theme={theme} onChange={(s, key) => updateElements(ids(fillable), (x) => { if (x.type === 'shape' || x.type === 'text') x.stroke = s; }, { key })} />
        </Section>
      )}
      {e.type === 'line' && <LineStyle els={els} theme={theme} />}
      {e.type === 'shape' && els.length === 1 && (
        <Section title="Geometry">
          <Row label="Shape">
            <PopUp<ShapeKind> value={e.shape} onChange={(k) => set((x) => { if (x.type === 'shape') { x.shape = k; x.adj = SHAPES[k].adj; } })}
              options={SHAPE_GROUPS.flatMap((g, gi) => [...(gi ? ['sep' as const] : []), { header: g }, ...(Object.entries(SHAPES) as [ShapeKind, (typeof SHAPES)[ShapeKind]][]).filter(([, v]) => v.group === g).map(([k, v]) => ({ value: k, label: v.label }))])} />
          </Row>
          {SHAPES[e.shape].adj > 0 && (
            <Row label={e.shape === 'roundRect' ? 'Corners' : 'Adjust'}>
              <Slider value={e.adj} min={0} max={e.shape === 'roundRect' ? 0.5 : 1} step={0.005} onChange={(v) => set((x) => { if (x.type === 'shape') x.adj = v; }, 'adj')} />
              <NumberField value={Math.round(e.adj * 100)} min={0} max={100} unit="%" width={62} onChange={(v) => set((x) => { if (x.type === 'shape') x.adj = v / 100; }, 'adj')} />
            </Row>
          )}
        </Section>
      )}
      <Section title="Effects">
        <ShadowEditor value={e.shadow} theme={theme} onChange={(s, key) => set((x) => { x.shadow = s; }, key)} />
        <OpacityRow value={e.opacity} onChange={(v, key) => set((x) => { x.opacity = v; }, key)} />
      </Section>
    </>
  );
}

/** Liquid glass: turns shapes into lenses over the slide (src/render/Glass.tsx). */
function GlassSection({ els, theme }: { els: SlideElement[]; theme: Theme }) {
  const shapes = els.filter((x) => x.type === 'shape');
  const g = shapes[0]?.type === 'shape' ? shapes[0].glass : null;
  const setG = (fn: (g: Glass) => void, key?: string) => updateElements(ids(shapes), (x) => { if (x.type === 'shape') { x.glass ||= { ...GLASS_DEFAULT }; fn(x.glass); } }, { key });
  const pct = (label: string, k: 'refraction' | 'tintAmount' | 'rim' | 'depth') => (
    <Row label={label}>
      <Slider value={g![k]} min={0} max={1} step={0.01} onChange={(v) => setG((x) => { x[k] = v; }, 'gl' + k)} />
      <NumberField value={Math.round(g![k] * 100)} min={0} max={100} unit="%" width={62} onChange={(v) => setG((x) => { x[k] = v / 100; }, 'gl' + k)} />
    </Row>
  );
  return (
    <Section title="Liquid Glass">
      <Row label="Glass">
        <Switch checked={!!g} onChange={(on) => updateElements(ids(shapes), (x) => {
          if (x.type !== 'shape') return;
          x.glass = on ? { ...GLASS_PRESETS[0].glass } : null;
          if (on && !x.shadow) x.shadow = { x: 0, y: 14, blur: 36, color: 'rgba(0,0,0,0.35)' };
        })} />
        <span className="label-2 small">Lens over what’s behind it</span>
      </Row>
      {g && (
        <>
          <div className="glass-presets">
            {GLASS_PRESETS.map((p) => (
              <button key={p.id} className="btn" onClick={() => updateElements(ids(shapes), (x) => { if (x.type === 'shape') x.glass = { ...p.glass }; })}>{p.label}</button>
            ))}
          </div>
          <Row label="Magnify">
            <Slider value={g.magnify} min={1} max={4} step={0.05} onChange={(v) => setG((x) => { x.magnify = v; }, 'glm')} />
            <NumberField value={g.magnify} min={1} max={4} step={0.1} precision={2} unit="×" width={62} onChange={(v) => setG((x) => { x.magnify = v; }, 'glm')} />
          </Row>
          {pct('Refraction', 'refraction')}
          <Row label="Frost">
            <Slider value={g.frost} min={0} max={24} step={0.5} onChange={(v) => setG((x) => { x.frost = v; }, 'glf')} />
            <NumberField value={g.frost} min={0} max={24} step={0.5} precision={1} unit="px" width={62} onChange={(v) => setG((x) => { x.frost = v; }, 'glf')} />
          </Row>
          <Row label="Tint">
            <ColorWell value={g.tint} theme={theme} onChange={(c) => setG((x) => { x.tint = c; }, 'glt')} size="small" />
            <Slider value={g.tintAmount} min={0} max={1} step={0.01} onChange={(v) => setG((x) => { x.tintAmount = v; }, 'gltintAmount')} />
            <NumberField value={Math.round(g.tintAmount * 100)} min={0} max={100} unit="%" width={62} onChange={(v) => setG((x) => { x.tintAmount = v / 100; }, 'gltintAmount')} />
          </Row>
          {pct('Rim Light', 'rim')}
          {pct('Depth', 'depth')}
          <div className="insp-cap" style={{ textAlign: 'left' }}>Shows the objects <b>behind</b> it, so keep the lens in front (Arrange › Bring to Front). Drag it over a chart, photo or text to enlarge that spot. Tip: animate it with <b>Move</b> to sweep across a picture.</div>
        </>
      )}
    </Section>
  );
}

function LineStyle({ els, theme }: { els: SlideElement[]; theme: Theme }) {
  const L = els[0];
  if (L.type !== 'line') return null;
  const set = (fn: (x: Extract<SlideElement, { type: 'line' }>) => void, key?: string) =>
    updateElements(ids(els), (x) => { if (x.type === 'line') fn(x); }, { key });
  const heads: { value: ArrowHead; label: string }[] = [
    { value: 'none', label: 'None' }, { value: 'arrow', label: 'Arrow' }, { value: 'open', label: 'Open Arrow' },
    { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'diamond', label: 'Diamond' },
  ];
  return (
    <Section title="Line">
      <Row label="Color"><ColorWell value={L.stroke.color} theme={theme} onChange={(c) => set((x) => { x.stroke.color = c; }, 'lc')} /></Row>
      <Row label="Width"><Slider value={L.stroke.width} min={1} max={40} step={0.5} onChange={(v) => set((x) => { x.stroke.width = v; }, 'lw')} /><NumberField value={L.stroke.width} min={0.5} max={200} precision={1} unit="pt" width={66} onChange={(v) => set((x) => { x.stroke.width = v; }, 'lw')} /></Row>
      <Row label="Style"><PopUp value={L.stroke.dash} onChange={(d) => set((x) => { x.stroke.dash = d; })} options={[{ value: 'solid', label: 'Solid' }, { value: 'dash', label: 'Dashed' }, { value: 'longdash', label: 'Long Dash' }, { value: 'dot', label: 'Dotted' }, { value: 'dashdot', label: 'Dash-Dot' }]} /></Row>
      <Row label="Start"><PopUp value={L.startArrow} onChange={(v) => set((x) => { x.startArrow = v; })} options={heads} /></Row>
      <Row label="End"><PopUp value={L.endArrow} onChange={(v) => set((x) => { x.endArrow = v; })} options={heads} /></Row>
      <Row label="Curve"><Slider value={L.curve} min={-1} max={1} step={0.01} onChange={(v) => set((x) => { x.curve = Math.abs(v) < 0.03 ? 0 : v; }, 'curve')} /></Row>
    </Section>
  );
}

// ---------------- Slide (nothing selected) ----------------

export function SlidePanel() {
  const theme = useTheme();
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const deck = useEditor((s) => s.deck)!;
  const layoutThumbs = useMemo(() => LAYOUTS.map((l) => ({ l, s: makeSlide(l.id, deck.width, deck.height, theme) })), [deck.width, deck.height, theme]);
  if (!slide) return null;
  const bg = slide.background ?? theme.background;
  return (
    <>
      <Section title="Slide Layout" collapsible={false}>
        <div className="layout-grid">
          {layoutThumbs.map(({ l, s }) => (
            <button key={l.id} className={'layout-tile' + (slide.layout === l.id ? ' on' : '')} title={l.name} onClick={() => C.applyLayout(l.id)}>
              <SlideThumb slide={{ ...s, background: slide.background }} theme={theme} width={deck.width} height={deck.height} boxWidth={98} />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Background">
        <FillEditor value={bg} theme={theme} noneLabel="Theme Background" onChange={(f, key) => updateSlide((s) => { s.background = f.type === 'none' ? null : f; }, { key })} />
        {slide.background && <button className="btn" onClick={() => updateSlide((s) => { s.background = null; })}>Use Theme Background</button>}
        <button className="btn" onClick={() => applyBgAll(currentSlide()?.background ?? null)}>Apply to All Slides</button>
      </Section>
      <Section title="Appearance">
        <Checkbox checked={!!slide.hidden} onChange={() => C.toggleSlideHidden([slide.id])} label="Skip slide during slideshow" />
        <Row label="Numbers"><Segmented<string> size="small" value={deck.settings.showSlideNumbers ? 'on' : 'off'} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} onChange={(v) => C.setDeckSetting('showSlideNumbers', v === 'on')} /></Row>
      </Section>
      <ObjectsList />
    </>
  );
}

function applyBgAll(b: Fill | null) {
  C.updateDeck((d) => { d.slides.forEach((s) => { s.background = b ? structuredClone(b) : null; }); });
}
