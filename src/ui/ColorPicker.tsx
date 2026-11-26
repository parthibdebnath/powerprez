import { useRef, useState, useEffect } from 'react';
import { Pipette, Ban } from 'lucide-react';
import type { Theme, ThemeColorKey } from '../model/types';
import { resolveColor, toHex, alphaOf, withAlpha, hexToHsv, hsvToHex, isThemeRef, clamp } from '../model/util';
import { Popover } from './Popover';

const THEME_KEYS: ThemeColorKey[] = ['text', 'text2', 'bg', 'bg2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
const THEME_LABEL: Record<string, string> = { text: 'Text', text2: 'Text 2', bg: 'Background', bg2: 'Background 2', accent1: 'Accent 1', accent2: 'Accent 2', accent3: 'Accent 3', accent4: 'Accent 4', accent5: 'Accent 5', accent6: 'Accent 6' };

const STANDARD = [
  '#ffffff', '#e5e5ea', '#c7c7cc', '#8e8e93', '#48484a', '#1c1c1e', '#000000',
  '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#30b0c7', '#32ade6',
  '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e', '#ffd6d6', '#d6f5e0',
  '#ffe8c2', '#d6e8ff', '#ead6ff', '#7f1d1d', '#14532d', '#1e3a8a', '#4c1d95',
];

const RECENT_KEY = 'pp.recentColors';
const loadRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
const pushRecent = (c: string) => {
  const r = [c, ...loadRecent().filter((x) => x !== c)].slice(0, 14);
  localStorage.setItem(RECENT_KEY, JSON.stringify(r));
};

interface PickerProps {
  value: string | null;
  theme: Theme;
  onChange: (c: string) => void;
  allowNone?: boolean;
  onNone?: () => void;
  allowAlpha?: boolean;
}

export function ColorPicker({ value, theme, onChange, allowNone, onNone, allowAlpha = true }: PickerProps) {
  const resolved = value ? resolveColor(value, theme) : '#000000';
  const [hsv, setHsv] = useState(() => hexToHsv(toHex(resolved)));
  const alpha = value ? alphaOf(resolved) : 1;
  const [hex, setHex] = useState(toHex(resolved).slice(1).toUpperCase());
  const recent = loadRecent();

  useEffect(() => {
    const h = toHex(resolved);
    setHex(h.slice(1).toUpperCase());
    const n = hexToHsv(h);
    // keep hue when saturation/value hit 0
    setHsv((p) => [n[1] === 0 || n[2] === 0 ? p[0] : n[0], n[1], n[2]]);
  }, [resolved]);

  const emit = (h: number, s: number, v: number, a = alpha) => {
    setHsv([h, s, v]);
    const c = hsvToHex(h, s, v);
    onChange(a < 1 ? withAlpha(c, a) : c);
  };
  const pick = (c: string) => { pushRecent(c); onChange(c); };

  const sv = useRef<HTMLDivElement>(null);
  const dragSV = (e: React.PointerEvent) => {
    const el = sv.current!;
    el.setPointerCapture(e.pointerId);
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      emit(hsv[0], clamp((ev.clientX - r.left) / r.width, 0, 1), clamp(1 - (ev.clientY - r.top) / r.height, 0, 1));
    };
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); pushRecent(value || ''); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  const eyedrop = async () => {
    const ED = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!ED) return;
    try { const r = await new ED().open(); pick(r.sRGBHex); } catch { /* cancelled */ }
  };

  const isThemeSel = (k: string) => value != null && value.split('/')[0] === '@' + k;

  return (
    <div className="colorpicker">
      <div className="cp-label">Theme Colors</div>
      <div className="cp-swatches theme">
        {THEME_KEYS.map((k) => (
          <button key={k} title={THEME_LABEL[k]} className={'cp-swatch' + (isThemeSel(k) ? ' sel' : '')} style={{ background: theme.colors[k] }} onClick={() => pick('@' + k)} />
        ))}
      </div>
      <div className="cp-label">Colors</div>
      <div className="cp-swatches">
        {STANDARD.map((c) => (
          <button key={c} title={c} className={'cp-swatch' + (value && !isThemeRef(value) && toHex(value) === c ? ' sel' : '')} style={{ background: c }} onClick={() => pick(c)} />
        ))}
      </div>
      <div ref={sv} className="cp-sv" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvToHex(hsv[0], 1, 1)})` }} onPointerDown={dragSV}>
        <span className="cp-knob" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: hsvToHex(...hsv) }} />
      </div>
      <input className="cp-hue" type="range" min={0} max={359} value={Math.round(hsv[0])} onChange={(e) => emit(Number(e.target.value), Math.max(hsv[1], 0.01), Math.max(hsv[2], 0.01))} />
      {allowAlpha && (
        <input className="cp-alpha" type="range" min={0} max={100} value={Math.round(alpha * 100)}
          style={{ ['--c' as string]: hsvToHex(...hsv) }}
          onChange={(e) => emit(hsv[0], hsv[1], hsv[2], Number(e.target.value) / 100)} />
      )}
      <div className="cp-row">
        <span className="cp-preview" style={{ ['--c' as string]: resolved }} />
        <span className="cp-hash">#</span>
        <input className="field cp-hex" value={hex} maxLength={8} spellCheck={false}
          onChange={(e) => setHex(e.target.value.replace(/[^0-9a-f]/gi, ''))}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onBlur={() => { if (/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) pick('#' + hex.toLowerCase()); }} />
        {allowAlpha && <span className="cp-alpha-num">{Math.round(alpha * 100)}%</span>}
        {'EyeDropper' in window && <button className="btn icon plain" title="Pick a color from the screen" onClick={eyedrop}><Pipette size={14} /></button>}
        {allowNone && <button className="btn icon plain" title="None" onClick={onNone}><Ban size={14} /></button>}
      </div>
      {recent.length > 0 && (
        <>
          <div className="cp-label">Recent</div>
          <div className="cp-swatches">
            {recent.filter(Boolean).map((c, i) => <button key={i} className="cp-swatch" title={c} style={{ background: resolveColor(c, theme) }} onClick={() => pick(c)} />)}
          </div>
        </>
      )}
    </div>
  );
}

export function ColorWell({ value, theme, onChange, allowNone, onNone, allowAlpha, title, size = 'regular' }: PickerProps & { title?: string; size?: 'regular' | 'small' }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const c = value ? resolveColor(value, theme) : null;
  return (
    <>
      <button ref={ref} className={'colorwell ' + size + (open ? ' open' : '')} title={title} onClick={() => setOpen(!open)}>
        <span className="cw-inner" style={{ ['--c' as string]: c ?? 'transparent' }}>{!c && <span className="cw-none" />}</span>
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} width={244} placement="left">
        <ColorPicker value={value} theme={theme} onChange={onChange} allowNone={allowNone} onNone={() => { onNone?.(); setOpen(false); }} allowAlpha={allowAlpha} />
      </Popover>
    </>
  );
}
