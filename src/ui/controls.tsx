import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { openMenu, type MenuItem } from './Menu';
import { clamp } from '../model/util';

// ---------------- Segmented control ----------------

export function Segmented<T extends string | number>({ value, options, onChange, size = 'regular', full }: {
  value: T | null; options: { value: T; label?: ReactNode; icon?: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: 'regular' | 'small'; full?: boolean;
}) {
  return (
    <div className={'segmented ' + size + (full ? ' full' : '')} role="radiogroup">
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={value === o.value} title={o.title}
          className={'seg' + (value === o.value ? ' on' : '')} onClick={() => onChange(o.value)}>
          {o.icon}{o.label != null && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

/** Toggle-button group where several may be on (B/I/U). */
export function ToggleGroup({ items }: { items: { on: boolean; icon: ReactNode; title: string; onClick: () => void }[] }) {
  return (
    <div className="segmented regular">
      {items.map((it, i) => (
        <button key={i} title={it.title} aria-pressed={it.on} className={'seg' + (it.on ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={it.onClick}>{it.icon}</button>
      ))}
    </div>
  );
}

// ---------------- Checkbox / Switch ----------------

export function Checkbox({ checked, onChange, label, mixed }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; mixed?: boolean }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className={'box' + (checked ? ' on' : '') + (mixed ? ' mixed' : '')}>
        {checked && !mixed && <svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 6.3l2.3 2.3 4.7-5.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        {mixed && <span className="dash" />}
      </span>
      {label && <span>{label}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, small }: { checked: boolean; onChange: (v: boolean) => void; small?: boolean }) {
  return (
    <button role="switch" aria-checked={checked} className={'switch' + (checked ? ' on' : '') + (small ? ' small' : '')} onClick={() => onChange(!checked)}>
      <span className="knob" />
    </button>
  );
}

// ---------------- Slider ----------------

export function Slider({ value, min = 0, max = 1, step = 0.01, onChange, onCommit, width }: {
  value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; onCommit?: () => void; width?: number | string;
}) {
  const pct = ((clamp(value, min, max) - min) / (max - min)) * 100;
  return (
    <input type="range" className="slider" min={min} max={max} step={step} value={value}
      style={{ width, ['--pct' as string]: `${pct}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={onCommit} onKeyUp={onCommit} />
  );
}

// ---------------- Number field with stepper ----------------

export function NumberField({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit, precision = 0, width = 64, placeholder, scrub, title, onStep, onEnter }: {
  value: number | null; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string;
  precision?: number; width?: number; placeholder?: string; scrub?: ReactNode; title?: string;
  /** Step up/down when there is no single value (mixed). */
  onStep?: (d: number) => void;
  /** After Enter (e.g. to go back to the text being edited). */
  onEnter?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const typed = useRef(false); // the field holds something not applied yet
  const fmt = (v: number | null) => (v == null || Number.isNaN(v) ? '' : String(Number(v.toFixed(precision))));
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!typed.current) setText(fmt(value)); }, [value, focused]); // eslint-disable-line
  // Apply what was typed before a click elsewhere changes what is selected, so it can't land on the wrong object.
  useEffect(() => {
    if (!focused) return;
    const down = (e: PointerEvent) => { if (typed.current && !input.current?.parentElement?.contains(e.target as Node)) input.current?.blur(); };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [focused]);

  const commit = (t: string) => {
    // only looking at a value (or leaving it as it was) must not change anything
    if (!typed.current) return;
    typed.current = false;
    if (!t.trim()) { setText(fmt(value)); return; }
    // allow simple math: "100+20", "50%"? keep it to arithmetic
    let v = Number(t.replace(/[^\d.+\-*/() ]/g, ''));
    if (Number.isNaN(v) && /^[\d.+\-*/() ]+$/.test(t)) { try { v = Function(`"use strict";return (${t})`)() as number; } catch { v = NaN; } }
    if (!Number.isFinite(v)) { setText(fmt(value)); return; }
    v = clamp(v, min, max);
    onChange(v);
    setText(fmt(v));
  };
  const bump = (d: number) => {
    if (typed.current) { // step from the number just typed
      const t = Number(text);
      typed.current = false;
      if (text.trim() && Number.isFinite(t)) { const v = Number(clamp(t + d, min, max).toFixed(Math.max(precision, 4))); setText(fmt(v)); onChange(v); return; }
    }
    if (value == null && onStep) { onStep(d); return; }
    const v = clamp((value ?? 0) + d, min, max); onChange(Number(v.toFixed(Math.max(precision, 4))));
  };

  const scrubStart = (e: React.PointerEvent) => {
    if (value == null) return;
    const x0 = e.clientX, v0 = value;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = Math.round((ev.clientX - x0) / 2) * step * (ev.shiftKey ? 10 : 1);
      onChange(clamp(Number((v0 + d).toFixed(precision + 2)), min, max));
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <span className="numfield" style={{ width }} title={title}>
      {scrub && <span className="scrub" onPointerDown={scrubStart}>{scrub}</span>}
      <input
        ref={input}
        className="field"
        value={text}
        placeholder={placeholder ?? (value == null ? '—' : '')}
        inputMode="decimal"
        onFocus={(e) => { setFocused(true); e.target.select(); }}
        onBlur={(e) => { setFocused(false); commit(e.target.value); }}
        onChange={(e) => { typed.current = true; setText(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit((e.target as HTMLInputElement).value); if (onEnter) onEnter(); else (e.target as HTMLInputElement).select(); }
          else if (e.key === 'Escape') { typed.current = false; setText(fmt(value)); (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            bump((e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
          }
          e.stopPropagation();
        }}
      />
      {unit && <span className="unit">{unit}</span>}
      <span className="stepper">
        <button tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => bump(step)}><ChevronUp size={9} strokeWidth={3} /></button>
        <button tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => bump(-step)}><ChevronDown size={9} strokeWidth={3} /></button>
      </span>
    </span>
  );
}

// ---------------- Pop-up button (NSPopUpButton) ----------------

export type PopUpOption<T> = { value: T; label: string; icon?: ReactNode; disabled?: boolean; hint?: string; style?: CSSProperties } | 'sep' | { header: string } | { label: string; submenu: PopUpOption<T>[] };

export function PopUp<T extends string | number>({ value, options, onChange, width, placeholder, renderLabel, title }: {
  value: T | null; options: PopUpOption<T>[];
  onChange: (v: T) => void; width?: number | string; placeholder?: string; renderLabel?: (v: T | null) => ReactNode; title?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const cur = options.find((o) => typeof o === 'object' && 'value' in o && o.value === value) as { label: string; icon?: ReactNode } | undefined;
  const open = () => {
    const r = ref.current!.getBoundingClientRect();
    const has = (o: PopUpOption<T>): boolean => typeof o === 'object' && ('submenu' in o ? o.submenu.some(has) : 'value' in o && o.value === value);
    const toItems = (opts: PopUpOption<T>[]): MenuItem[] => opts.map((o) => {
      if (o === 'sep') return 'sep';
      if ('header' in o) return o;
      if ('submenu' in o) return { label: o.label, checked: has(o), submenu: toItems(o.submenu) };
      return { label: o.label, icon: o.icon, checked: o.value === value, disabled: o.disabled, hint: o.hint, style: o.style, action: () => onChange(o.value) };
    });
    const items = toItems(options);
    openMenu(items, r.left - 4, r.bottom + 3, { minWidth: Math.max(r.width + 8, 140) });
  };
  return (
    <button ref={ref} className="popup" style={{ width }} title={title} onMouseDown={(e) => { e.preventDefault(); open(); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); open(); } }}>
      <span className="popup-label">{renderLabel ? renderLabel(value) : cur ? <>{cur.icon}{cur.label}</> : <span className="label-2">{placeholder ?? 'Mixed'}</span>}</span>
      <span className="popup-chev"><svg width="7" height="11" viewBox="0 0 7 11"><path d="M1 4l2.5-2.5L6 4M1 7l2.5 2.5L6 7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
    </button>
  );
}

// ---------------- Inspector layout helpers ----------------

export function Section({ title, children, defaultOpen = true, right, collapsible = true }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode; collapsible?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="insp-section">
      <header onClick={() => collapsible && setOpen(!open)} className={collapsible ? 'clickable' : ''}>
        {collapsible && <ChevronRight size={12} strokeWidth={2.4} className={'disclosure' + (open ? ' open' : '')} />}
        <span className="insp-title">{title}</span>
        <span className="insp-right" onClick={(e) => e.stopPropagation()}>{right}</span>
      </header>
      {open && <div className="insp-body">{children}</div>}
    </section>
  );
}

export function Row({ label, children, wrap }: { label?: ReactNode; children: ReactNode; wrap?: boolean }) {
  return (
    <div className={'insp-row' + (wrap ? ' wrap' : '')}>
      {label != null && <span className="insp-label">{label}</span>}
      <div className="insp-ctl">{children}</div>
    </div>
  );
}
