import { useState, useEffect, startTransition } from 'react';
import { useEditor } from '../store/editor';
import { Segmented } from '../ui/controls';
import { useSelected } from './shared';
import { StylePanel, SlidePanel } from './StylePanel';
import { TextPanel, textBodyOf } from './TextPanel';
import { ArrangePanel } from './ArrangePanel';
import { ImagePanel, TablePanel, ChartPanel, MediaPanel, GenericEffects } from './ObjectPanels';
import { AnimatePanel } from './AnimatePanel';
import { DocumentPanel } from './DocumentPanel';

type Sub = 'style' | 'text' | 'arrange' | 'image' | 'table' | 'chart' | 'media';

function FormatPanel() {
  const els = useSelected();
  const editing = useEditor((s) => s.editingId);
  const [sub, setSub] = useState<Sub>('style');
  const e = els[0];
  const kinds = new Set(els.map((x) => x.type));
  const hasText = els.some((x) => !!textBodyOf(x));

  const tabs: { value: Sub; label: string }[] = [];
  if (e) {
    if (kinds.size === 1 && e.type === 'image') tabs.push({ value: 'image', label: 'Image' });
    else if (kinds.size === 1 && e.type === 'table') tabs.push({ value: 'table', label: 'Table' });
    else if (kinds.size === 1 && e.type === 'chart') tabs.push({ value: 'chart', label: 'Chart' });
    else if (kinds.size === 1 && e.type === 'media') tabs.push({ value: 'media', label: e.kind === 'audio' ? 'Audio' : 'Video' });
    else tabs.push({ value: 'style', label: 'Style' });
    if (hasText) tabs.push({ value: 'text', label: 'Text' });
    tabs.push({ value: 'arrange', label: 'Arrange' });
  }
  const active: Sub = tabs.some((t) => t.value === sub) ? sub : tabs[0]?.value ?? 'style';

  // Jump to the Text tab when entering text editing
  // low priority: the text caret appears first, the panel follows without blocking it
  useEffect(() => { if (editing && hasText && !editing.includes(':')) startTransition(() => setSub('text')); }, [editing]); // eslint-disable-line

  if (!e) return <div className="insp-scroll"><SlidePanel /></div>;
  return (
    <>
      {tabs.length > 1 && <div className="insp-tabs"><Segmented full value={active} options={tabs} onChange={setSub} /></div>}
      <div className="insp-scroll">
        {active === 'style' && <StylePanel els={els} />}
        {active === 'text' && <TextPanel els={els.filter((x) => !!textBodyOf(x))} />}
        {active === 'arrange' && <ArrangePanel els={els} />}
        {active === 'image' && e.type === 'image' && <ImagePanel el={e} />}
        {active === 'table' && e.type === 'table' && <><TablePanel el={e} /></>}
        {active === 'chart' && e.type === 'chart' && <><ChartPanel el={e} /><GenericEffects el={e} /></>}
        {active === 'media' && e.type === 'media' && <><MediaPanel el={e} /><GenericEffects el={e} /></>}
      </div>
    </>
  );
}

export function Inspector() {
  const tab = useEditor((s) => s.inspector);
  if (!tab) return null;
  return (
    <aside className="inspector">
      <div className="insp-content">
        {tab === 'format' && <FormatPanel />}
        {tab === 'animate' && <div className="insp-scroll"><AnimatePanel /></div>}
        {tab === 'document' && <div className="insp-scroll"><DocumentPanel /></div>}
      </div>
    </aside>
  );
}

