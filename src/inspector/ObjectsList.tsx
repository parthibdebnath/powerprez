import { useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen, Type, Square, Image, Minus, Table, ChartColumn, Film, Group } from 'lucide-react';
import type { SlideElement } from '../model/types';
import { useEditor, updateElements, select, activeContainer, enterGroup, exitGroup } from '../store/editor';
import { Section } from '../ui/controls';
import { htmlToText } from '../model/util';
import { SHAPES } from '../model/shapes';

// PowerPoint's "Selection Pane": every object on the slide, front-most first.
// Click to select (⇧/⌘ to add), double-click to rename, toggle visibility/lock.

const ICON: Record<SlideElement['type'], React.ReactNode> = {
  text: <Type size={13} />, shape: <Square size={13} />, image: <Image size={13} />, line: <Minus size={13} />,
  table: <Table size={13} />, chart: <ChartColumn size={13} />, media: <Film size={13} />, group: <Group size={13} />,
};

export function labelOf(e: SlideElement): string {
  if (e.name && !/^(Text|Image|Line|Table|Chart|Group|Video|Audio)$/.test(e.name) && !(e.type === 'shape' && e.name === SHAPES[e.shape]?.label)) return e.name;
  const t = e.type === 'text' ? htmlToText(e.text.html) : e.type === 'shape' && e.text ? htmlToText(e.text.html) : '';
  if (t.trim()) return t.trim().slice(0, 40);
  return e.name || e.type;
}

export function ObjectsList() {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const selection = useEditor((s) => s.selection);
  const groupPath = useEditor((s) => s.groupPath);
  const [editing, setEditing] = useState<string | null>(null);
  if (!slide || !slide.elements.length) return null;
  const list = activeContainer(slide.elements, groupPath);
  const els = [...list].reverse();
  return (
    <Section title={groupPath.length ? 'Objects in Group' : 'Objects on Slide'} defaultOpen={list.length < 30}
      right={groupPath.length ? <button className="btn" onClick={(e) => { e.stopPropagation(); exitGroup(); }}>Exit Group</button> : null}>
      <div className="obj-list">
        {els.map((e) => (
          <div key={e.id} className={'obj-row' + (selection.includes(e.id) ? ' on' : '') + (e.hidden ? ' dim' : '')}
            onClick={(ev) => {
              if (ev.shiftKey || ev.metaKey || ev.ctrlKey) select(selection.includes(e.id) ? selection.filter((x) => x !== e.id) : [...selection, e.id]);
              else select([e.id]);
            }}
            onDoubleClick={() => (e.type === 'group' ? (enterGroup(e.id), undefined) : setEditing(e.id))}>
            <span className="obj-icon">{ICON[e.type]}</span>
            {editing === e.id ? (
              <input className="field obj-name-input" autoFocus defaultValue={e.name}
                onKeyDown={(ev) => { ev.stopPropagation(); if (ev.key === 'Enter' || ev.key === 'Escape') (ev.target as HTMLInputElement).blur(); }}
                onBlur={(ev) => { const v = ev.target.value; updateElements([e.id], (x) => { x.name = v; }); setEditing(null); }} />
            ) : (
              <span className="obj-name" title={e.name}>{labelOf(e)}{e.name.startsWith('!!') && <span className="obj-morph">morph</span>}</span>
            )}
            <button className="obj-btn" title={e.hidden ? 'Show' : 'Hide'} onClick={(ev) => { ev.stopPropagation(); updateElements([e.id], (x) => { x.hidden = !x.hidden; }); }}>{e.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
            <button className="obj-btn" title={e.locked ? 'Unlock' : 'Lock'} onClick={(ev) => { ev.stopPropagation(); updateElements([e.id], (x) => { x.locked = !x.locked; }); }}>{e.locked ? <Lock size={12} /> : <LockOpen size={12} className="faint" />}</button>
          </div>
        ))}
      </div>
    </Section>
  );
}
