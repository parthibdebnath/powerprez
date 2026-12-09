import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Bold, Italic, Underline, Strikethrough, AlignLeft, AlignCenter, AlignRight, AlignJustify, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, List, ListOrdered, Highlighter } from 'lucide-react';
import type { SlideElement, TextBody, TextStyle } from '../model/types';
import { updateElements, useEditor } from '../store/editor';
import { Section, Row, PopUp, NumberField, Segmented, ToggleGroup, Slider } from '../ui/controls';
import { ColorWell } from '../ui/ColorPicker';
import { useTheme } from './shared';
import { fontLabel } from '../model/themes';
import { fontMenuOptions } from './fontOptions';
import * as C from '../editor/commands';
import { alignText, applyTextStyle, execFormat, focusEditor, getActiveEditor, mapTextSizes, onEditorSelection, selectionFormat } from '../editor/TextEditor';
import { bodyFormat, mergeFormats, shownBlock, textZoom } from '../editor/textFormat';
import { listTypeOf } from '../editor/textOps';
import { clamp, resolveFont } from '../model/util';
import { LivePanel } from './LivePanel';

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 80, 96, 112, 128, 144, 160, 200, 240, 288];
const WEIGHTS = [{ value: 300, label: 'Light' }, { value: 400, label: 'Regular' }, { value: 500, label: 'Medium' }, { value: 600, label: 'Semibold' }, { value: 700, label: 'Bold' }, { value: 800, label: 'Heavy' }, { value: 900, label: 'Black' }];

let ver = 0;
const sub = (cb: () => void) => onEditorSelection(() => { ver++; cb(); });
const snap = () => ver;

export function textBodyOf(e: SlideElement): TextBody | null {
  if (e.type === 'text') return e.text;
  if (e.type === 'shape') return e.text;
  return null;
}

/** Scale of text that shrinks to fit its box, so the size shown is the size seen. */
function useTextZoom(els: SlideElement[], editing: string | null): number[] {
  const ids = els.filter((e) => textBodyOf(e)?.autofit === 'shrink').map((e) => e.id).join(' ');
  const [zooms, setZooms] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    if (!ids) return;
    const read = () => setZooms((z) => {
      const n = Object.fromEntries(ids.split(' ').map((id) => [id, textZoom(id)]));
      return Object.keys(n).length === Object.keys(z).length && Object.keys(n).every((k) => n[k] === z[k]) ? z : n;
    });
    read();
    const mo = new MutationObserver(read);
    for (const id of ids.split(' ')) { const b = shownBlock(id); if (b) mo.observe(b, { attributes: true, attributeFilter: ['style'] }); }
    return () => mo.disconnect();
  }, [ids, editing, els]);
  return els.map((e) => (ids.split(' ').includes(e.id) ? zooms[e.id] ?? 1 : 1));
}

export function TextPanel({ els }: { els: SlideElement[] }) {
  const theme = useTheme();
  useSyncExternalStore(sub, snap);
  const editing = useEditor((s) => s.editingId);
  const live = !!getActiveEditor() && !!editing;
  const sf = live ? selectionFormat() : null;
  const zooms = useTextZoom(els, editing);
  const body = textBodyOf(els[0]);
  if (!body) return null;
  const st = body.style;
  // What the selected text (or all selected boxes) really looks like; null where it differs.
  const scaled = <T extends { fontSize: number | null }>(f: T, z: number): T => (f.fontSize != null && z !== 1 ? { ...f, fontSize: Math.round(f.fontSize * z * 10) / 10 } : f);
  const f = sf ? scaled(sf, zooms[0]) : mergeFormats(els.map((e, i) => scaled(bodyFormat(textBodyOf(e)!), zooms[i])));

  const fontOptions = [
    { header: 'Theme Fonts' },
    { value: '@heading', label: `Heading — ${fontLabel(theme.fonts.heading)}` },
    { value: '@body', label: `Body — ${fontLabel(theme.fonts.body)}` },
    'sep' as const,
    ...fontMenuOptions(),
  ];
  const setStyle = (p: Partial<TextStyle>, key?: string) => C.setTextStyle(p, key);
  const setBody = (fn: (b: TextBody) => void, key?: string) => updateElements(els.map((e) => e.id), (e) => { const b = e.type === 'text' ? e.text : e.type === 'shape' ? e.text : null; if (b) fn(b as TextBody); }, { key });

  const bold = (f.fontWeight ?? 0) >= 600, italic = !!f.italic, underline = !!f.underline, strike = !!f.strike;
  const setChar = <K extends 'fontSize' | 'fontFamily' | 'fontWeight' | 'color'>(k: K, v: TextStyle[K], key?: string) => (live ? applyTextStyle(k, v) : setStyle({ [k]: v }, key));
  const stepSizes = (d: number) => { const step = (n: number) => clamp(n + d, 4, 999); if (live) mapTextSizes(step); else C.mapFontSizes(step, 'fs'); };
  const list = sf ? sf.list : listTypeOf(body.html);

  return (
    <>
      <Section title="Font" collapsible={false}>
        <PopUp<string>
          value={f.fontFamily}
          options={fontOptions as never}
          onChange={(v) => setChar('fontFamily', v)}
          renderLabel={(v) => <span style={{ fontFamily: resolveFont(v || '@body', theme) }}>{v ? fontLabel(v) : 'Mixed'}</span>}
        />
        <Row>
          <PopUp<number> value={f.fontWeight == null ? null : WEIGHTS.find((w) => Math.abs(w.value - f.fontWeight!) <= 50)?.value ?? (f.fontWeight < 300 ? 300 : 900)} width={110}
            options={WEIGHTS} onChange={(w) => setChar('fontWeight', w)} />
          <NumberField value={f.fontSize} title={f.fontSize == null ? 'Different sizes' : undefined} min={4} max={999} step={1} precision={1} unit="pt" width={76}
            onStep={stepSizes} onEnter={live ? focusEditor : undefined}
            onChange={(v) => setChar('fontSize', v, 'fs')} />
          <PopUp<number> value={f.fontSize} width={28} placeholder=" " renderLabel={() => ''} options={SIZES.map((s) => ({ value: s, label: String(s) }))}
            onChange={(v) => setChar('fontSize', v)} />
        </Row>
        <Row>
          <ToggleGroup items={[
            { on: bold, icon: <Bold size={14} strokeWidth={2.4} />, title: 'Bold', onClick: () => (live ? execFormat('bold') : setStyle({ fontWeight: bold ? 400 : 700 })) },
            { on: italic, icon: <Italic size={14} />, title: 'Italic', onClick: () => (live ? execFormat('italic') : setStyle({ italic: !italic })) },
            { on: underline, icon: <Underline size={14} />, title: 'Underline', onClick: () => (live ? execFormat('underline') : setStyle({ underline: !underline })) },
            { on: strike, icon: <Strikethrough size={14} />, title: 'Strikethrough', onClick: () => (live ? execFormat('strikeThrough') : setStyle({ strike: !strike })) },
          ]} />
          <ColorWell value={f.color} theme={theme} title={f.color == null ? 'Text Color (different colors)' : 'Text Color'}
            onChange={(c) => setChar('color', c, 'tc')} />
          {live && <button className="btn icon" title="Highlight" onMouseDown={(e) => e.preventDefault()} onClick={() => execFormat('hiliteColor', '#ffe066')}><Highlighter size={14} /></button>}
        </Row>
      </Section>
      <Section title="Alignment">
        <Row>
          <Segmented<string> value={f.align} onChange={(a) => (live ? alignText(a as TextStyle['align']) : setStyle({ align: a as TextStyle['align'] }))}
            options={[{ value: 'left', icon: <AlignLeft size={14} />, title: 'Left' }, { value: 'center', icon: <AlignCenter size={14} />, title: 'Center' }, { value: 'right', icon: <AlignRight size={14} />, title: 'Right' }, { value: 'justify', icon: <AlignJustify size={14} />, title: 'Justify' }]} />
          <Segmented<string> value={body.vAlign} onChange={(v) => setBody((b) => { b.vAlign = v as TextBody['vAlign']; })}
            options={[{ value: 'top', icon: <AlignStartHorizontal size={14} />, title: 'Top' }, { value: 'middle', icon: <AlignCenterHorizontal size={14} />, title: 'Middle' }, { value: 'bottom', icon: <AlignEndHorizontal size={14} />, title: 'Bottom' }]} />
        </Row>
        <Row label="Bullets">
          <Segmented<string> value={list === 'mixed' ? null : list} onChange={(v) => (live ? execFormat(v === 'ol' ? 'insertOrderedList' : v === 'ul' ? 'insertUnorderedList' : list === 'ol' ? 'insertOrderedList' : 'insertUnorderedList') : C.setList(v as 'none'))}
            options={[{ value: 'none', label: 'None' }, { value: 'ul', icon: <List size={14} />, title: 'Bullets' }, { value: 'ol', icon: <ListOrdered size={14} />, title: 'Numbers' }]} />
        </Row>
      </Section>
      <Section title="Spacing">
        <Row label="Lines">
          <Slider value={f.lineHeight ?? st.lineHeight} min={0.7} max={3} step={0.05} onChange={(v) => setStyle({ lineHeight: Math.round(v * 100) / 100 }, 'lh')} />
          <NumberField value={f.lineHeight} min={0.5} max={5} step={0.05} precision={2} width={66} onChange={(v) => setStyle({ lineHeight: v }, 'lh')} />
        </Row>
        <Row label="Paragraph">
          <Slider value={st.paragraphSpacing} min={0} max={80} step={1} onChange={(v) => setStyle({ paragraphSpacing: v }, 'ps')} />
          <NumberField value={st.paragraphSpacing} min={0} max={400} unit="pt" width={66} onChange={(v) => setStyle({ paragraphSpacing: v }, 'ps')} />
        </Row>
        <Row label="Characters">
          <Slider value={f.letterSpacing ?? st.letterSpacing} min={-10} max={40} step={0.5} onChange={(v) => setStyle({ letterSpacing: v }, 'ls')} />
          <NumberField value={f.letterSpacing} min={-50} max={200} step={0.5} precision={1} unit="%" width={66} onChange={(v) => setStyle({ letterSpacing: v }, 'ls')} />
        </Row>
        <Row label="Case">
          <PopUp value={f.textTransform} onChange={(v) => setStyle({ textTransform: v })} options={[{ value: 'none', label: 'As Typed' }, { value: 'uppercase', label: 'ALL CAPS' }, { value: 'lowercase', label: 'lowercase' }, { value: 'capitalize', label: 'Title Case' }]} />
        </Row>
      </Section>
      <Section title="Text Box" defaultOpen={false}>
        <Row label="Fit">
          <PopUp value={body.autofit} onChange={(v) => setBody((b) => { b.autofit = v; })}
            options={[{ value: 'resize', label: 'Resize Box to Fit Text' }, { value: 'hug', label: 'Fit Box Tightly Around Text' }, { value: 'shrink', label: 'Shrink Text on Overflow' }, { value: 'none', label: 'Do Not Autofit' }]} />
        </Row>
        <Row label="Inset">
          <NumberField value={body.padding[1]} min={0} max={400} width={64} scrub="↔" onChange={(v) => setBody((b) => { b.padding = [b.padding[0], v, b.padding[2], v]; }, 'pad')} />
          <NumberField value={body.padding[0]} min={0} max={400} width={64} scrub="↕" onChange={(v) => setBody((b) => { b.padding = [v, b.padding[1], v, b.padding[3]]; }, 'pad')} />
        </Row>
        <Row label="Columns">
          <NumberField value={body.columns || 1} min={1} max={4} width={64} onChange={(v) => setBody((b) => { b.columns = v; })} />
        </Row>
      </Section>
      {els.length === 1 && <LivePanel el={els[0]} />}
    </>
  );
}
