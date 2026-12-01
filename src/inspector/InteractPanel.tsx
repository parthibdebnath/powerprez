import { Trash2, Play, CornerUpLeft } from 'lucide-react';
import type { Interaction, InteractTrigger, Link, Slide, SlideElement } from '../model/types';
import { useEditor, updateElements } from '../store/editor';
import { Section, Row, PopUp, NumberField, Switch } from '../ui/controls';
import type { PopUpOption } from '../ui/controls';
import { ColorWell } from '../ui/ColorPicker';
import { STATE_EFFECTS, FOLLOW_EFFECTS, ONESHOT_EFFECTS, interactMeta, isState, isFollow } from '../engine/interactions';
import * as C from '../editor/commands';
import { play } from '../editor/actions';
import { htmlToText } from '../model/util';
import { useTheme } from './shared';

const sec = (ms: number) => Math.round(ms / 10) / 100;

function slideTitle(s: Slide): string {
  const t = s.elements.find((e) => e.placeholder === 'title') ?? s.elements.find((e) => e.type === 'text' || (e.type === 'shape' && e.text));
  const html = t?.type === 'text' ? t.text.html : t?.type === 'shape' ? t.text?.html : '';
  const txt = html ? htmlToText(html).trim().replace(/\s+/g, ' ') : '';
  return txt.length > 30 ? txt.slice(0, 30) + '…' : txt;
}

export function objectLabel(e: SlideElement | undefined): string {
  if (!e) return 'Missing object';
  const t = e.type === 'text' ? htmlToText(e.text.html) : e.type === 'shape' && e.text ? htmlToText(e.text.html) : '';
  return (e.name && !/^(Text|Image|Body|Title|Subtitle)$/.test(e.name) ? e.name : '') || (t ? `“${t.slice(0, 24)}${t.length > 24 ? '…' : ''}”` : e.name || e.type);
}

// ============================== Click action (link) ==============================

const LINK_KINDS: PopUpOption<string>[] = [
  { value: 'none', label: 'None (Next Build or Slide)' }, 'sep',
  { value: 'slide', label: 'Go to Slide…' }, { value: 'back', label: 'Go Back (Last Slide Viewed)' },
  { value: 'next', label: 'Next Slide' }, { value: 'prev', label: 'Previous Slide' },
  { value: 'first', label: 'First Slide' }, { value: 'last', label: 'Last Slide' }, 'sep',
  { value: 'url', label: 'Open Webpage' }, { value: 'end', label: 'End Slideshow' },
];

/** Where a click on the object goes while presenting. */
export function LinkEditor({ el }: { el: SlideElement }) {
  const deck = useEditor((s) => s.deck)!;
  const slideId = useEditor((s) => s.slideId);
  const link = el.link;
  const kind = link?.kind ?? 'none';
  const set = (l: Link | null, key?: string) => updateElements([el.id], (x) => { x.link = l; }, key ? { key } : undefined);
  return (
    <>
      <Row label="On Click">
        <PopUp<string> value={kind} options={LINK_KINDS} onChange={(k) => {
          if (k === 'none') set(null);
          else if (k === 'url') set({ kind: 'url', url: 'https://' });
          else if (k === 'slide') {
            const other = deck.slides.find((s) => s.id !== slideId) ?? deck.slides[0];
            set({ kind: 'slide', slideId: other.id, zoom: link?.zoom });
          } else set({ kind: k as 'next' });
        }} />
      </Row>
      {link?.kind === 'url' && (
        <Row label="URL"><input className="field" style={{ flex: 1 }} value={link.url} onKeyDown={(ev) => ev.stopPropagation()} onChange={(ev) => set({ kind: 'url', url: ev.target.value }, 'link')} /></Row>
      )}
      {link?.kind === 'slide' && (
        <>
          <Row label="Slide">
            <PopUp value={link.slideId} onChange={(id) => set({ ...link, slideId: id })}
              options={deck.slides.map((s, i) => ({ value: s.id, label: `${i + 1}. ${slideTitle(s) || 'Untitled'}${s.hidden ? '  (skipped)' : ''}`, disabled: s.id === slideId }))} />
          </Row>
          <Row label="Zoom">
            <Switch checked={!!link.zoom} onChange={(v) => set({ ...link, zoom: v || undefined })} />
            <span className="label-2 small">Slide grows out of this object</span>
          </Row>
        </>
      )}
      {link?.kind === 'back' && <div className="insp-cap" style={{ textAlign: 'left' }}>Returns to the slide that linked here, zooming back out if it zoomed in.</div>}
    </>
  );
}

// ============================== Hover / click reactions ==============================

function effectOptions(trigger: InteractTrigger): PopUpOption<string>[] {
  const opt = (e: { id: string; label: string }) => ({ value: e.id, label: e.label });
  return trigger === 'hover'
    ? [{ header: 'While Hovered' }, ...STATE_EFFECTS.map(opt), { header: 'Follow the Pointer' }, ...FOLLOW_EFFECTS.map(opt), { header: 'Play Once' }, ...ONESHOT_EFFECTS.map(opt)]
    : [{ header: 'Switch On / Off' }, ...STATE_EFFECTS.map(opt), { header: 'Play Once' }, ...ONESHOT_EFFECTS.map(opt)];
}

function allObjects(els: SlideElement[], out: SlideElement[] = []): SlideElement[] {
  for (const e of els) { out.push(e); if (e.type === 'group') allObjects(e.children, out); }
  return out;
}

function IxCard({ el, ix }: { el: SlideElement; ix: Interaction }) {
  const theme = useTheme();
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId))!;
  const meta = interactMeta(ix.effect);
  const set = (p: Partial<Interaction>, key?: string) => C.updateInteraction(el.id, ix.id, p, key);
  const others = allObjects(slide.elements).filter((o) => o.id !== el.id);
  const kindNote = isFollow(ix.effect) ? 'Follows the pointer' : isState(ix.effect)
    ? (ix.trigger === 'hover' ? 'Plays forward on hover, back when the pointer leaves' : 'Each click switches it on or off')
    : 'Plays once';
  return (
    <div className="anim-card">
      <div className="anim-head">
        <PopUp<string> value={ix.effect} options={effectOptions(ix.trigger)} onChange={(e) => set({
          effect: e, amount: undefined,
          ...(e === 'move' && ix.dx == null ? { dx: 60, dy: 0 } : {}),
          ...(isState(e) !== isState(ix.effect) ? { duration: isState(e) || isFollow(e) ? 320 : 800 } : {}),
        })} />
        <button className="btn icon plain" title="Remove" onClick={() => C.removeInteraction(el.id, ix.id)}><Trash2 size={13} /></button>
      </div>
      <Row label="Target">
        <PopUp<string> value={ix.targetId || ''} onChange={(v) => set({ targetId: v || null })}
          options={[{ value: '', label: 'This Object' }, ...(others.length ? ['sep' as const] : []), ...others.map((o) => ({ value: o.id, label: objectLabel(o) }))]} />
      </Row>
      {!isFollow(ix.effect) && (
        <Row label="Duration">
          <NumberField value={sec(ix.duration)} min={0.05} max={30} step={0.05} precision={2} unit="s" width={74} onChange={(v) => set({ duration: Math.round(v * 1000) }, 'ixd' + ix.id)} />
        </Row>
      )}
      {meta?.amount && (
        <Row label={meta.amount.label}>
          <NumberField value={ix.amount ?? meta.amount.def} min={meta.amount.min} max={meta.amount.max} step={meta.amount.step} precision={meta.amount.step < 1 ? 2 : 0} unit={meta.amount.unit} width={80} onChange={(v) => set({ amount: v }, 'ixa' + ix.id)} />
        </Row>
      )}
      {meta?.move && (
        <Row label="Move by">
          <NumberField value={ix.dx ?? 0} min={-4000} max={4000} width={78} scrub="X" onChange={(v) => set({ dx: v }, 'ixm' + ix.id)} />
          <NumberField value={ix.dy ?? 0} min={-4000} max={4000} width={78} scrub="Y" onChange={(v) => set({ dy: v }, 'ixm' + ix.id)} />
        </Row>
      )}
      {(meta?.color || ix.effect === 'glow' || ix.effect === 'halo') && (
        <Row label="Color"><ColorWell value={ix.color || '@accent1'} theme={theme} onChange={(c) => set({ color: c }, 'ixc' + ix.id)} /></Row>
      )}
      {!isFollow(ix.effect) && (
        <Row label="Easing">
          <PopUp<string> value={ix.easing || 'default'} onChange={(e) => set({ easing: e === 'default' ? undefined : (e as Interaction['easing']) })}
            options={[{ value: 'default', label: 'Default' }, { value: 'smooth', label: 'Ease In & Out' }, { value: 'easeOut', label: 'Ease Out' }, { value: 'easeIn', label: 'Ease In' }, { value: 'linear', label: 'Linear' }, { value: 'spring', label: 'Spring' }, { value: 'bounce', label: 'Bounce' }]} />
        </Row>
      )}
      {ix.effect === 'reveal' && !ix.targetId && <div className="insp-note">Choose another object as the Target: a hidden object can’t be hovered or clicked, so this one would never appear.</div>}
      <div className="insp-cap" style={{ textAlign: 'left' }}>{meta?.hint ? `${meta.hint} ` : ''}{kindNote}.</div>
    </div>
  );
}

function IxList({ el, trigger }: { el: SlideElement; trigger: InteractTrigger }) {
  const list = (el.interactions || []).filter((i) => i.trigger === trigger);
  return (
    <>
      {list.map((ix) => <IxCard key={ix.id} el={el} ix={ix} />)}
      <PopUp<string> value={null} placeholder={list.length ? 'Add Another Effect' : trigger === 'hover' ? 'Add a Hover Effect' : 'Add a Click Effect'}
        options={effectOptions(trigger)} onChange={(e) => C.addInteraction(el.id, trigger, e)} />
    </>
  );
}

/** Object inspector section: what hovering and clicking this object does while presenting. */
export function InteractSection({ el }: { el: SlideElement }) {
  return (
    <Section title="Interactivity">
      <LinkEditor el={el} />
      <div className="caps" style={{ marginTop: 4 }}>When Hovered</div>
      <IxList el={el} trigger="hover" />
      <div className="caps" style={{ marginTop: 4 }}>When Clicked</div>
      <IxList el={el} trigger="click" />
      <button className="btn" onClick={() => play()}><Play size={12} fill="currentColor" /> Try It in the Slideshow</button>
      <div className="insp-cap" style={{ textAlign: 'left' }}>Clicking an object with a click effect or link doesn’t advance the slide. Another object can be the target, e.g. hover a button to reveal a caption.</div>
    </Section>
  );
}

/** Slide inspector section: branch slides (skipped in the normal order, reached by links). */
export function BranchSection({ slide }: { slide: Slide }) {
  return (
    <Section title="Branching">
      <Row label="Skip">
        <Switch checked={!!slide.hidden} onChange={(v) => C.updateDeck((d) => { const s = d.slides.find((x) => x.id === slide.id); if (s) s.hidden = v || undefined; })} />
        <span className="label-2 small">Only reachable by a link</span>
      </Row>
      <Row label="Return">
        <Switch checked={!!slide.returnAfter} onChange={(v) => C.updateDeck((d) => { const s = d.slides.find((x) => x.id === slide.id); if (s) s.returnAfter = v || undefined; })} />
        <span className="label-2 small">When done, go back to the slide that linked here</span>
      </Row>
      <button className="btn" onClick={C.insertBackButton}><CornerUpLeft size={13} /> Add Back Button</button>
      <div className="insp-note">
        Build a branch: on a menu slide, select an object and set <b>Animate › Interactivity › On Click</b> to <b>Go to Slide…</b> (turn on Zoom for a fly-in). Mark the branch slides <b>Skip</b> so the normal order passes them by, then give them a Back button or turn on <b>Return</b>.
      </div>
    </Section>
  );
}
