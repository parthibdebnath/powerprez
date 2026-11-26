import { useState } from 'react';
import {
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  FlipHorizontal2, FlipVertical2, BringToFront, SendToBack, ArrowUpToLine, ArrowDownToLine, Lock, LockOpen, Group, Ungroup,
} from 'lucide-react';
import type { SlideElement } from '../model/types';
import { updateElements, useEditor } from '../store/editor';
import { Section, Row, NumberField, Checkbox, PopUp } from '../ui/controls';
import * as C from '../editor/commands';
import { unionBox } from '../model/util';
import { worldify } from '../model/groupGeom';
import { ObjectsList } from './ObjectsList';

export function ArrangePanel({ els: localEls }: { els: SlideElement[] }) {
  const deck = useEditor((s) => s.deck)!;
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const [lockAspect, setLockAspect] = useState(localEls[0]?.type === 'image');
  // Show and edit geometry in slide coordinates, even for objects inside groups.
  const els = slide ? localEls.map((x) => worldify(slide.elements, x)) : localEls;
  const e = els[0];
  const multi = els.length > 1;
  const box = multi ? unionBox(els)! : e;
  const all = els.map((x) => x.id);

  const setPos = (k: 'x' | 'y', v: number) => {
    const d = v - box[k];
    C.setWorldGeometry(all, (b) => ({ ...b, [k]: b[k] + d }), 'pos-' + k);
  };
  const setSize = (k: 'w' | 'h', v: number) => {
    C.setWorldGeometry([e.id], (b) => {
      const ar = b.w / Math.max(1, b.h);
      const n = { ...b };
      if (k === 'w') { n.w = v; if (lockAspect) n.h = v / ar; } else { n.h = v; if (lockAspect) n.w = v * ar; }
      return n; // keeps top-left, like PowerPoint and Keynote
    }, 'size-' + k, (x) => { if (x.type === 'text' && k === 'h' && x.text.autofit === 'resize') x.text.autofit = 'none'; });
  };

  return (
    <>
      <Section title="Align" collapsible={false}>
        <div className="align-grid">
          <button className="btn icon" title="Align Left" onClick={() => C.align('left')}><AlignStartVertical size={15} /></button>
          <button className="btn icon" title="Align Center" onClick={() => C.align('hcenter')}><AlignCenterVertical size={15} /></button>
          <button className="btn icon" title="Align Right" onClick={() => C.align('right')}><AlignEndVertical size={15} /></button>
          <button className="btn icon" title="Align Top" onClick={() => C.align('top')}><AlignStartHorizontal size={15} /></button>
          <button className="btn icon" title="Align Middle" onClick={() => C.align('vcenter')}><AlignCenterHorizontal size={15} /></button>
          <button className="btn icon" title="Align Bottom" onClick={() => C.align('bottom')}><AlignEndHorizontal size={15} /></button>
        </div>
        <div className="insp-cap">{multi ? 'Aligns objects to each other' : 'Aligns to the slide'}</div>
        {els.length >= 3 && (
          <Row>
            <button className="btn" style={{ flex: 1 }} onClick={() => C.distribute('h')}>Distribute Horizontally</button>
            <button className="btn" style={{ flex: 1 }} onClick={() => C.distribute('v')}>Vertically</button>
          </Row>
        )}
      </Section>
      <Section title="Size & Position">
        {!multi && (
          <>
            <Row label="Size">
              <NumberField value={Math.round(e.w * 10) / 10} min={1} max={20000} precision={1} width={78} scrub="W" onChange={(v) => setSize('w', v)} />
              <NumberField value={Math.round(e.h * 10) / 10} min={0} max={20000} precision={1} width={78} scrub="H" onChange={(v) => setSize('h', v)} />
            </Row>
            <Row label=""><Checkbox checked={lockAspect} onChange={setLockAspect} label="Constrain proportions" /></Row>
          </>
        )}
        <Row label="Position">
          <NumberField value={Math.round(box.x * 10) / 10} min={-20000} max={20000} precision={1} width={78} scrub="X" onChange={(v) => setPos('x', v)} />
          <NumberField value={Math.round(box.y * 10) / 10} min={-20000} max={20000} precision={1} width={78} scrub="Y" onChange={(v) => setPos('y', v)} />
        </Row>
        <Row label="Rotate">
          <NumberField value={Math.round(e.rot * 10) / 10} min={-360} max={360} precision={1} unit="°" width={78}
            onChange={(v) => C.setWorldGeometry(all, (b) => ({ ...b, rot: ((v % 360) + 360) % 360 }), 'rot')} />
          <button className="btn icon" title="Flip Horizontally" onClick={() => C.flip('h')}><FlipHorizontal2 size={14} /></button>
          <button className="btn icon" title="Flip Vertically" onClick={() => C.flip('v')}><FlipVertical2 size={14} /></button>
        </Row>
        <div className="insp-cap">Slide is {deck.width} × {deck.height} pt</div>
      </Section>
      <Section title="Arrange">
        <Row>
          <button className="btn icon" title="Bring to Front" onClick={() => C.arrange('front')}><BringToFront size={15} /></button>
          <button className="btn icon" title="Bring Forward" onClick={() => C.arrange('forward')}><ArrowUpToLine size={15} /></button>
          <button className="btn icon" title="Send Backward" onClick={() => C.arrange('backward')}><ArrowDownToLine size={15} /></button>
          <button className="btn icon" title="Send to Back" onClick={() => C.arrange('back')}><SendToBack size={15} /></button>
          <span style={{ flex: 1 }} />
          {multi && <button className="btn icon" title="Group" onClick={C.group}><Group size={15} /></button>}
          {els.some((x) => x.type === 'group') && <button className="btn icon" title="Ungroup" onClick={C.ungroup}><Ungroup size={15} /></button>}
          {els.some((x) => x.locked)
            ? <button className="btn icon" title="Unlock" onClick={() => C.setLocked(false)}><LockOpen size={15} /></button>
            : <button className="btn icon" title="Lock" onClick={() => C.setLocked(true)}><Lock size={15} /></button>}
        </Row>
      </Section>
      {!multi && <ObjectInfo el={e} />}
      <ObjectsList />
    </>
  );
}

function ObjectInfo({ el }: { el: SlideElement }) {
  const deck = useEditor((s) => s.deck)!;
  const link = el.link;
  const kind = link?.kind ?? 'none';
  return (
    <Section title="Name & Link">
      <Row label="Name">
        <input className="field" style={{ flex: 1 }} value={el.name} placeholder="Object name"
          onChange={(ev) => updateElements([el.id], (x) => { x.name = ev.target.value; }, { key: 'name' })}
          onKeyDown={(ev) => ev.stopPropagation()} />
      </Row>
      <div className="insp-cap" style={{ textAlign: 'left' }}>Morph tip: give objects on two slides the same name starting with “!!” to force them to morph into each other.</div>
      <Row label="Link">
        <PopUp<string> value={kind} onChange={(k) => updateElements([el.id], (x) => {
          if (k === 'none') x.link = null;
          else if (k === 'url') x.link = { kind: 'url', url: 'https://' };
          else if (k === 'slide') x.link = { kind: 'slide', slideId: deck.slides[0].id };
          else x.link = { kind: k as 'next' };
        })} options={[{ value: 'none', label: 'None' }, { value: 'url', label: 'Webpage' }, { value: 'slide', label: 'Slide' }, { value: 'next', label: 'Next Slide' }, { value: 'prev', label: 'Previous Slide' }, { value: 'first', label: 'First Slide' }, { value: 'last', label: 'Last Slide' }, { value: 'end', label: 'Exit Slideshow' }]} />
      </Row>
      {link?.kind === 'url' && (
        <Row label="URL"><input className="field" style={{ flex: 1 }} value={link.url} onKeyDown={(ev) => ev.stopPropagation()} onChange={(ev) => updateElements([el.id], (x) => { x.link = { kind: 'url', url: ev.target.value }; }, { key: 'link' })} /></Row>
      )}
      {link?.kind === 'slide' && (
        <Row label="Slide"><PopUp value={link.slideId} onChange={(id) => updateElements([el.id], (x) => { x.link = { kind: 'slide', slideId: id }; })} options={deck.slides.map((s, i) => ({ value: s.id, label: `Slide ${i + 1}` }))} /></Row>
      )}
    </Section>
  );
}
