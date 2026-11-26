import { useMemo } from 'react';
import { ArrowLeftRight, ImagePlus } from 'lucide-react';
import type { Fill, Stroke, Shadow, Theme, SlideElement, DashStyle } from '../model/types';
import { useEditor } from '../store/editor';
import { findDeep } from '../model/groupGeom';
import { ColorWell } from '../ui/ColorPicker';
import { NumberField, PopUp, Row, Checkbox, Slider } from '../ui/controls';
import { pickFiles, importImage } from '../io/images';
import { update } from '../store/editor';
import { fillPrimaryColor, gradientCss } from '../render/fill';
import { assetUrlSync } from '../io/db';

export function useSelected(): SlideElement[] {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const selection = useEditor((s) => s.selection);
  return useMemo(() => {
    if (!slide) return [];
    return selection.map((id) => findDeep(slide.elements, id)).filter(Boolean) as SlideElement[];
  }, [slide, selection]);
}

export function useTheme(): Theme {
  return useEditor((s) => s.deck!.theme);
}

// ---------------- Fill ----------------

export function FillEditor({ value, onChange, theme, allowImage = true, noneLabel = 'No Fill' }: {
  value: Fill; onChange: (f: Fill, key?: string) => void; theme: Theme; allowImage?: boolean; noneLabel?: string;
}) {
  const kind = value.type;
  const setKind = (k: Fill['type']) => {
    const base = fillPrimaryColor(value, theme);
    const c = value.type === 'solid' ? value.color : base && base !== 'transparent' ? base : '@accent1';
    if (k === 'none') onChange({ type: 'none' });
    else if (k === 'solid') onChange({ type: 'solid', color: c });
    else if (k === 'gradient') onChange({ type: 'gradient', kind: 'linear', angle: 135, stops: [{ offset: 0, color: c }, { offset: 1, color: '@accent2' }] });
    else if (k === 'image') chooseImage();
  };
  const chooseImage = async () => {
    const [f] = await pickFiles('image/*', false);
    if (!f) return;
    const a = await importImage(f, f.name);
    update((d) => { d.assets[a.id] = a; }, { history: false });
    onChange({ type: 'image', assetId: a.id, fit: 'cover' });
  };
  return (
    <>
      <PopUp<Fill['type']>
        value={kind}
        onChange={setKind}
        options={[
          { value: 'none', label: noneLabel },
          { value: 'solid', label: 'Color Fill' },
          { value: 'gradient', label: 'Gradient Fill' },
          ...(allowImage ? [{ value: 'image' as const, label: 'Image Fill' }] : []),
        ]}
      />
      {value.type === 'solid' && (
        <Row label="Color">
          <ColorWell value={value.color} theme={theme} onChange={(c) => onChange({ type: 'solid', color: c }, 'fill-color')} />
        </Row>
      )}
      {value.type === 'gradient' && (
        <>
          <div className="grad-preview" style={{ backgroundImage: gradientCss({ ...value, kind: 'linear', angle: 90 }, theme) }} />
          <Row label="Colors">
            {value.stops.map((s, i) => (
              <ColorWell key={i} size="small" value={s.color} theme={theme} onChange={(c) => onChange({ ...value, stops: value.stops.map((x, j) => (j === i ? { ...x, color: c } : x)) }, 'grad')} />
            ))}
            <button className="btn icon" title="Reverse Colors" onClick={() => onChange({ ...value, stops: value.stops.map((s) => ({ ...s, offset: 1 - s.offset })).reverse() })}><ArrowLeftRight size={13} /></button>
            {value.stops.length < 4 && <button className="btn icon" title="Add Color Stop" onClick={() => onChange({ ...value, stops: [...value.stops, { offset: 0.5, color: '@accent3' }].sort((a, b) => a.offset - b.offset) })}>+</button>}
            {value.stops.length > 2 && <button className="btn icon" title="Remove Color Stop" onClick={() => onChange({ ...value, stops: value.stops.filter((_, j) => j !== 1) })}>−</button>}
          </Row>
          <Row label="Type">
            <PopUp value={value.kind} onChange={(k) => onChange({ ...value, kind: k })} options={[{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }]} />
          </Row>
          {value.kind === 'linear' && (
            <Row label="Angle">
              <Slider value={value.angle} min={0} max={360} step={1} onChange={(v) => onChange({ ...value, angle: v }, 'grad-angle')} />
              <NumberField value={value.angle} min={0} max={360} unit="°" width={62} onChange={(v) => onChange({ ...value, angle: v }, 'grad-angle')} />
            </Row>
          )}
        </>
      )}
      {value.type === 'image' && (
        <>
          <div className="img-fill-preview" style={{ backgroundImage: assetUrlSync(value.assetId) ? `url("${assetUrlSync(value.assetId)}")` : undefined }}>
            <button className="btn" onClick={chooseImage}><ImagePlus size={13} /> Choose…</button>
          </div>
          <Row label="Scale">
            <PopUp value={value.fit} onChange={(f) => onChange({ ...value, fit: f })} options={[{ value: 'cover', label: 'Scale to Fill' }, { value: 'contain', label: 'Scale to Fit' }, { value: 'stretch', label: 'Stretch' }, { value: 'tile', label: 'Tile' }]} />
          </Row>
        </>
      )}
    </>
  );
}

// ---------------- Stroke ----------------

export function StrokeEditor({ value, onChange, theme, noneLabel = 'No Border' }: { value: Stroke | null; onChange: (s: Stroke | null, key?: string) => void; theme: Theme; noneLabel?: string }) {
  const on = !!value && value.width > 0;
  return (
    <>
      <PopUp<string>
        value={on ? value!.dash : 'none'}
        onChange={(v) => {
          if (v === 'none') onChange(null);
          else onChange({ color: value?.color ?? '@text', width: value?.width || 4, dash: v as DashStyle });
        }}
        options={[
          { value: 'none', label: noneLabel },
          'sep',
          { value: 'solid', label: 'Solid Line' }, { value: 'dash', label: 'Dashed' }, { value: 'longdash', label: 'Long Dash' },
          { value: 'dot', label: 'Dotted' }, { value: 'dashdot', label: 'Dash-Dot' },
        ]}
      />
      {on && (
        <Row label="">
          <ColorWell value={value!.color} theme={theme} onChange={(c) => onChange({ ...value!, color: c }, 'stroke-color')} />
          <NumberField value={value!.width} min={0.5} max={200} step={1} precision={1} unit="pt" width={74} onChange={(v) => onChange({ ...value!, width: v }, 'stroke-w')} />
        </Row>
      )}
    </>
  );
}

// ---------------- Shadow ----------------

export function ShadowEditor({ value, onChange, theme }: { value: Shadow | null | undefined; onChange: (s: Shadow | null, key?: string) => void; theme: Theme }) {
  const on = !!value;
  return (
    <>
      <Checkbox checked={on} onChange={(v) => onChange(v ? { color: 'rgba(0,0,0,0.35)', blur: 24, x: 0, y: 10 } : null)} label="Shadow" />
      {on && (
        <>
          <Row label="Color"><ColorWell value={value!.color} theme={theme} onChange={(c) => onChange({ ...value!, color: c }, 'sh-c')} /></Row>
          <Row label="Blur"><Slider value={value!.blur} min={0} max={120} step={1} onChange={(v) => onChange({ ...value!, blur: v }, 'sh-b')} /><NumberField value={value!.blur} min={0} max={200} width={62} unit="pt" onChange={(v) => onChange({ ...value!, blur: v }, 'sh-b')} /></Row>
          <Row label="Offset">
            <NumberField value={value!.x} min={-200} max={200} width={70} scrub="X" onChange={(v) => onChange({ ...value!, x: v }, 'sh-x')} />
            <NumberField value={value!.y} min={-200} max={200} width={70} scrub="Y" onChange={(v) => onChange({ ...value!, y: v }, 'sh-y')} />
          </Row>
        </>
      )}
    </>
  );
}

export function OpacityRow({ value, onChange }: { value: number; onChange: (v: number, key?: string) => void }) {
  return (
    <Row label="Opacity">
      <Slider value={value} min={0} max={1} step={0.01} onChange={(v) => onChange(v, 'opacity')} />
      <NumberField value={Math.round(value * 100)} min={0} max={100} unit="%" width={62} onChange={(v) => onChange(v / 100, 'opacity')} />
    </Row>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="insp-empty">{children}</div>;
}
