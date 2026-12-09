import { useEffect, useState } from 'react';
import { Play, Trash2, ChevronUp, ChevronDown, Plus, Square, Volume2 } from 'lucide-react';
import type { Animation, Direction, TransitionType, SlideElement, Sound } from '../model/types';
import { loadAssetUrl } from '../io/db';
import { useEditor, select } from '../store/editor';
import { findDeep } from '../model/groupGeom';
import { Section, Row, PopUp, NumberField, Segmented, Slider, Switch } from '../ui/controls';
import { isTyping, typingOpts, typingDuration } from '../engine/typing';
import { isGenie } from '../engine/genie';
import { GAIT_EFFECTS, gaitOf } from '../engine/animations';
import { TRANSITIONS } from '../engine/transitions';
import { ENTRANCE_EFFECTS, EXIT_EFFECTS, EMPHASIS_EFFECTS, effectLabel } from '../engine/animations';
import * as C from '../editor/commands';
import { previewTransition } from '../editor/actions';
import { useSelected } from './shared';
import { htmlToText } from '../model/util';
import { InteractSection, BranchSection } from './InteractPanel';

const DIRS: { value: Direction; label: string }[] = [
  { value: 'left', label: 'From Left' }, { value: 'right', label: 'From Right' }, { value: 'up', label: 'From Top' }, { value: 'down', label: 'From Bottom' },
];

const sec = (ms: number) => Math.round(ms / 10) / 100;

export function AnimatePanel() {
  const sel = useSelected();
  return sel.length ? <BuildPanel els={sel} /> : <TransitionPanel />;
}

// ============================== Transitions ==============================

function TransitionGlyph({ t }: { t: TransitionType }) {
  // Tiny abstract diagrams in SF-Symbols spirit.
  const A = 'var(--label-3)', B = 'var(--accent)';
  const box = (x: number, y: number, w: number, h: number, f: string, o = 1, rx = 2) => <rect x={x} y={y} width={w} height={h} rx={rx} fill={f} opacity={o} />;
  const g: Record<string, React.ReactNode> = {
    none: <>{box(4, 6, 24, 16, A)}</>,
    morph: <><circle cx="11" cy="14" r="6" fill={A} /><rect x="17" y="8" width="11" height="11" rx="3" fill={B} /><path d="M12 14h6" stroke={B} strokeWidth="1.5" strokeDasharray="1.5 1.5" /></>,
    fade: <>{box(4, 6, 24, 16, A)}{box(4, 6, 24, 16, B, 0.5)}</>,
    fadeBlack: <>{box(4, 6, 24, 16, '#000', 0.8)}{box(4, 6, 12, 16, B, 0.6)}</>,
    push: <>{box(1, 6, 14, 16, A)}{box(17, 6, 14, 16, B)}</>,
    wipe: <>{box(4, 6, 24, 16, A)}{box(4, 6, 13, 16, B)}</>,
    split: <>{box(4, 6, 24, 16, A)}{box(10, 6, 12, 16, B)}</>,
    reveal: <>{box(8, 6, 20, 16, B)}{box(2, 6, 12, 16, A, 0.7)}</>,
    cover: <>{box(4, 6, 24, 16, A)}{box(12, 6, 18, 16, B)}</>,
    uncover: <>{box(4, 6, 24, 16, B)}{box(-6, 6, 18, 16, A)}</>,
    zoom: <>{box(4, 6, 24, 16, A)}{box(11, 10, 10, 8, B)}</>,
    shape: <>{box(4, 6, 24, 16, A)}<circle cx="16" cy="14" r="6" fill={B} /></>,
    dissolve: <>{box(4, 6, 24, 16, A)}{[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={5 + (i % 3) * 8} y={7 + Math.floor(i / 3) * 8} width="5" height="5" fill={B} opacity={(i % 2) ? 1 : 0.5} />)}</>,
    blinds: <>{box(4, 6, 24, 16, A)}{[0, 1, 2, 3].map((i) => <rect key={i} x="4" y={6 + i * 4} width="24" height="2" fill={B} />)}</>,
    flip: <><path d="M6 7l9 2v10l-9 2z" fill={A} /><path d="M26 7l-9 2v10l9 2z" fill={B} /></>,
    cube: <><path d="M4 8l10 -2v16l-10 -2z" fill={A} /><path d="M14 6l14 2v12l-14 2z" fill={B} /></>,
    swap: <>{box(3, 8, 16, 12, A)}{box(13, 6, 16, 14, B)}</>,
    slide: <>{box(4, 6, 24, 16, A, 0.5)}{box(14, 6, 16, 16, B)}</>,
    zoomThrough: <>{box(4, 6, 24, 16, A, 0.35)}{box(9, 9, 14, 10, A, 0.6)}{box(13, 11, 6, 6, B)}</>,
    whirl: <>{box(4, 6, 24, 16, A)}<path d="M16 14m-6 0a6 6 0 1 0 6-6" fill="none" stroke={B} strokeWidth="2" /></>,
    iris: <>{box(4, 6, 24, 16, A)}<path d="M16 7l8 7-8 7-8-7z" fill={B} /></>,
    stretch: <>{box(4, 6, 24, 16, A)}{box(4, 6, 9, 16, B)}<path d="M15 14h7m-2-2l2 2-2 2" stroke={B} strokeWidth="1.3" fill="none" /></>,
    glitch: <>{box(4, 6, 24, 16, A)}{box(2, 9, 18, 3, B)}{box(10, 15, 20, 3, '#ff2d6f', 0.8)}{box(6, 19, 14, 2, '#00e5ff', 0.8)}</>,
  };
  return <svg width="32" height="28" viewBox="0 0 32 28">{g[t]}</svg>;
}

function TransitionPanel() {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const deck = useEditor((s) => s.deck)!;
  const multi = useEditor((s) => s.slideSelection.length > 1);
  if (!slide) return null;
  const t = slide.transition;
  const meta = TRANSITIONS.find((x) => x.id === t.type)!;
  const idx = deck.slides.indexOf(slide);
  return (
    <>
      <Section title={multi ? 'Transition (selected slides)' : 'Transition'} collapsible={false}
        right={t.type !== 'none' ? <button className="btn" onClick={previewTransition} title="Preview"><Play size={12} fill="currentColor" /> Preview</button> : null}>
        <div className="trans-grid">
          {TRANSITIONS.map((x) => (
            <button key={x.id} className={'trans-tile' + (t.type === x.id ? ' on' : '') + (x.id === 'morph' ? ' morph' : '')} onClick={() => C.setTransition({ type: x.id })}>
              <TransitionGlyph t={x.id} />
              <span>{x.label}</span>
            </button>
          ))}
        </div>
        {t.type === 'morph' && idx === 0 && <div className="insp-note">Morph animates from the previous slide, so it has no effect on the first slide.</div>}
      </Section>
      {t.type !== 'none' && (
        <Section title="Options" collapsible={false}>
          <Row label="Duration">
            <Slider value={t.duration} min={200} max={5000} step={50} onChange={(v) => C.setTransition({ duration: v })} />
            <NumberField value={sec(t.duration)} min={0.1} max={30} step={0.1} precision={2} unit="s" width={70} onChange={(v) => C.setTransition({ duration: Math.round(v * 1000) })} />
          </Row>
          {meta.dir && (
            <Row label="Direction"><PopUp value={t.direction} onChange={(d) => C.setTransition({ direction: d })} options={DIRS} /></Row>
          )}
          {t.type === 'morph' && (
            <>
              <div className="caps">Morph By</div>
              <Segmented<string> full value={t.morphMode} onChange={(m) => C.setTransition({ morphMode: m as typeof t.morphMode })}
                options={[{ value: 'simple', label: 'Simple' }, { value: 'objects', label: 'Objects' }, { value: 'words', label: 'Words' }, { value: 'characters', label: 'Letters' }]} />
              <div className="insp-note">
                {t.morphMode === 'simple' && 'The same objects move and resize into place. Everything else fades, and text is never split into words or letters.'}
                {t.morphMode === 'objects' && 'Objects move, resize, rotate and change color into their place on this slide. Duplicate a slide, then change it, to morph.'}
                {t.morphMode === 'words' && 'Matching words fly to their new positions. Great for reordering a sentence.'}
                {t.morphMode === 'characters' && 'Individual letters travel to their new places — try anagrams.'}
              </div>
            </>
          )}
          <Row label="Easing">
            <PopUp value={t.easing} onChange={(e) => C.setTransition({ easing: e })} options={[{ value: 'smooth', label: 'Smooth' }, { value: 'easeOut', label: 'Ease Out' }, { value: 'easeIn', label: 'Ease In' }, { value: 'linear', label: 'Linear' }, { value: 'spring', label: 'Spring' }]} />
          </Row>
          <button className="btn" onClick={C.applyTransitionToAll}>Apply to All Slides</button>
        </Section>
      )}
      <Section title="Sound">
        <SoundOptions sound={t.sound} what="Transition" keyBase="tsnd" onChange={(snd, key) => C.setTransition({ sound: snd }, undefined, key)} />
        {t.sound && <div className="insp-cap">Plays each time the slideshow moves on to this slide{t.type === 'none' ? ', even with no transition' : ''}.</div>}
      </Section>
      <Section title="Advance">
        <Row label="Start">
          <PopUp<string> value={slide.passThrough ? 'through' : slide.advanceAfter == null ? 'click' : 'auto'}
            onChange={(v) => C.updateDeck((d) => { const s = d.slides.find((x) => x.id === slide.id); if (!s) return; s.passThrough = v === 'through' || undefined; s.advanceAfter = v === 'click' ? null : v === 'through' ? 0 : 5000; })}
            options={[{ value: 'click', label: 'On Click' }, { value: 'auto', label: 'Automatically' }, 'sep', { value: 'through', label: 'In-Between Slide' }]} />
        </Row>
        {slide.passThrough && <div className="insp-note">Plays its transition and builds without waiting for clicks, then goes straight on to the next slide. Chain several for a longer sequence; one click goes from the slide before to the next normal slide. With Smooth easing, the motion flows through it without slowing to a stop.</div>}
        {slide.advanceAfter != null && (
          <Row label={slide.passThrough ? 'Hold for' : 'After'}>
            <NumberField value={sec(slide.advanceAfter)} min={0} max={600} step={0.5} precision={1} unit="s" width={74}
              onChange={(v) => C.updateDeck((d) => { const s = d.slides.find((x) => x.id === slide.id); if (s) s.advanceAfter = Math.round(v * 1000); }, { key: 'adv' })} />
          </Row>
        )}
      </Section>
      <BranchSection slide={slide} />
    </>
  );
}

// ============================== Builds ==============================

function elementLabel(e: SlideElement | undefined): string {
  if (!e) return 'Missing object';
  const t = e.type === 'text' ? htmlToText(e.text.html) : e.type === 'shape' && e.text ? htmlToText(e.text.html) : '';
  return (e.name && !/^(Text|Image|Body|Title|Subtitle)$/.test(e.name) ? e.name : '') || (t ? `“${t.slice(0, 28)}${t.length > 28 ? '…' : ''}”` : e.name || e.type);
}

function BuildPanel({ els }: { els: SlideElement[] }) {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId))!;
  const selAnim = useEditor((s) => s.selectedAnimId);
  const [kind, setKind] = useState<Animation['kind']>('entrance');
  const ids = new Set(els.map((e) => e.id));
  const mine = slide.animations.filter((a) => ids.has(a.elementId) && a.kind === kind);
  const list = kind === 'entrance' ? ENTRANCE_EFFECTS : kind === 'exit' ? EXIT_EFFECTS : kind === 'emphasis' ? EMPHASIS_EFFECTS : [];

  return (
    <>
      <Section title="Animate" collapsible={false}>
        <Segmented<string> full value={kind} onChange={(k) => setKind(k as Animation['kind'])}
          options={[{ value: 'entrance', label: 'Build In' }, { value: 'emphasis', label: 'Action' }, { value: 'motion', label: 'Move' }, { value: 'exit', label: 'Build Out' }]} />
        {mine.length === 0 && (
          kind === 'motion'
            ? <button className="btn primary large" onClick={() => C.addAnimation('motion', 'path')}><Plus size={14} /> Add Motion</button>
            : <PopUp<string> value={null} placeholder="Add an Effect" onChange={(e) => C.addAnimation(kind, e)} options={list.map((e) => ({ value: e.id, label: e.label }))} />
        )}
        {mine.map((a) => <AnimEditor key={a.id} a={a} />)}
        {mine.length > 0 && kind !== 'motion' && (
          <PopUp<string> value={null} placeholder="Add Another Effect" onChange={(e) => C.addAnimation(kind, e)} options={list.map((e) => ({ value: e.id, label: e.label }))} />
        )}
      </Section>
      {els.length === 1 && <InteractSection el={els[0]} />}
      <BuildOrder selected={selAnim} />
    </>
  );
}

function AnimEditor({ a }: { a: Animation }) {
  const list = a.kind === 'entrance' ? ENTRANCE_EFFECTS : a.kind === 'exit' ? EXIT_EFFECTS : EMPHASIS_EFFECTS;
  const meta = list.find((x) => x.id === a.effect) as { dir?: boolean; amount?: { label: string; def: number; min: number; max: number; step: number } } | undefined;
  const set = (p: Partial<Animation>, key?: string) => C.updateAnimation(a.id, p, key);
  const typing = isTyping(a);
  return (
    <div className="anim-card">
      <div className="anim-head">
        {a.kind === 'motion'
          ? <span className="anim-title">Motion Path</span>
          : <PopUp<string> value={a.effect} onChange={(e) => set({
            effect: e,
            // walking / swimming read best sideways and slower
            ...(GAIT_EFFECTS[e] && !GAIT_EFFECTS[a.effect] ? { direction: a.direction === 'up' || a.direction === 'down' ? 'left' : a.direction, duration: Math.max(a.duration, a.kind === 'emphasis' ? 2000 : 2400) } : {}),
          })} options={list.map((e) => ({ value: e.id, label: e.label }))} />}
        <button className="btn icon plain" title="Preview" onClick={previewTransition}><Play size={13} /></button>
        <button className="btn icon plain" title="Remove" onClick={() => C.removeAnimation(a.id)}><Trash2 size={13} /></button>
      </div>
      <Row label="Start">
        <PopUp value={a.trigger} onChange={(t) => set({ trigger: t })} options={[{ value: 'click', label: 'On Click' }, { value: 'with', label: 'With Previous' }, { value: 'after', label: 'After Previous' }]} />
      </Row>
      {typing ? <TypingOptions a={a} /> : (
        <Row label="Duration">
          <Slider value={a.duration} min={100} max={5000} step={50} onChange={(v) => set({ duration: v }, 'ad' + a.id)} />
          <NumberField value={sec(a.duration)} min={0.05} max={60} step={0.1} precision={2} unit="s" width={70} onChange={(v) => set({ duration: Math.round(v * 1000) }, 'ad' + a.id)} />
        </Row>
      )}
      <Row label="Delay">
        <NumberField value={sec(a.delay)} min={0} max={60} step={0.1} precision={2} unit="s" width={70} onChange={(v) => set({ delay: Math.round(v * 1000) }, 'adl' + a.id)} />
      </Row>
      {meta?.dir && !isGenie(a) && <Row label="Direction"><PopUp value={a.direction} onChange={(d) => set({ direction: d })} options={DIRS} /></Row>}
      {isGenie(a) && (
        <>
          <Row label="Dock">
            <PopUp value={a.direction} onChange={(d) => set({ direction: d })}
              options={[{ value: 'down', label: 'Bottom Edge' }, { value: 'up', label: 'Top Edge' }, { value: 'left', label: 'Left Edge' }, { value: 'right', label: 'Right Edge' }] as { value: Direction; label: string }[]} />
          </Row>
          <Row label="Position">
            <Slider value={Math.round((a.dockAt ?? 0.5) * 100)} min={0} max={100} step={1} onChange={(v) => set({ dockAt: v / 100 }, 'dk' + a.id)} />
            <NumberField value={Math.round((a.dockAt ?? 0.5) * 100)} min={0} max={100} step={1} precision={0} unit="%" width={64} onChange={(v) => set({ dockAt: v / 100 }, 'dk' + a.id)} />
          </Row>
          <div className="insp-cap">{a.kind === 'exit' ? 'Minimizes' : 'Restores'} like a macOS window {a.kind === 'exit' ? 'into' : 'from'} a Dock on that edge of the slide.</div>
        </>
      )}
      {meta?.amount && (
        <Row label={meta.amount.label}>
          <NumberField value={a.amount ?? meta.amount.def} min={meta.amount.min} max={meta.amount.max} step={meta.amount.step} precision={2} width={80} onChange={(v) => set({ amount: v }, 'am' + a.id)} />
        </Row>
      )}
      {a.kind === 'emphasis' && (
        <Row label="Repeat">
          {!a.loop && <NumberField value={a.repeat || 1} min={1} max={20} width={70} onChange={(v) => set({ repeat: v })} />}
          <Switch checked={!!a.loop} onChange={(v) => set({ loop: v || undefined })} /><span className="label-2 small">Loop until next slide</span>
        </Row>
      )}
      {a.kind === 'motion' && (
        <Row label="Style">
          <PopUp<string> value={a.gait || 'glide'} onChange={(g) => set({ gait: g === 'glide' ? undefined : (g as 'walk' | 'swim'), ...(g !== 'glide' && !a.gait ? { duration: Math.max(a.duration, 2400) } : {}) })}
            options={[{ value: 'glide', label: 'Glide' }, { value: 'walk', label: 'Walk (steps & rocks)' }, { value: 'swim', label: 'Swim (waves)' }]} />
        </Row>
      )}
      {gaitOf(a) && <GaitOptions a={a} />}
      {a.kind === 'motion' && a.path && (
        <Row label="Move by">
          <NumberField value={a.path[a.path.length - 1].x} min={-4000} max={4000} width={78} scrub="X" onChange={(v) => set({ path: [{ x: v, y: a.path![a.path!.length - 1].y }] }, 'mp' + a.id)} />
          <NumberField value={a.path[a.path.length - 1].y} min={-4000} max={4000} width={78} scrub="Y" onChange={(v) => set({ path: [{ x: a.path![a.path!.length - 1].x, y: v }] }, 'mp' + a.id)} />
        </Row>
      )}
      {!typing && <Row label="Easing">
        <PopUp<string> value={a.easing || 'default'} onChange={(e) => set({ easing: e === 'default' ? undefined : (e as Animation['easing']) })}
          options={[{ value: 'default', label: 'Default' }, { value: 'smooth', label: 'Ease In & Out' }, { value: 'easeOut', label: 'Ease Out' }, { value: 'easeIn', label: 'Ease In' }, { value: 'linear', label: 'Linear' }, { value: 'spring', label: 'Spring' }, { value: 'bounce', label: 'Bounce' }]} />
      </Row>}
      <SoundOptions sound={a.sound} what="Effect" keyBase={'snd' + a.id} onChange={(snd, key) => set({ sound: snd }, key)} />
    </div>
  );
}

/** Walk / swim: step or wave height and count (0 = automatic from the object's size and the distance). */
function GaitOptions({ a }: { a: Animation }) {
  const set = (p: Partial<Animation>, key?: string) => C.updateAnimation(a.id, p, key);
  const walk = gaitOf(a) === 'walk';
  return (
    <>
      <Row label={walk ? 'Step Height' : 'Wave Height'}>
        <Slider value={a.gaitSize ?? 0} min={0} max={walk ? 80 : 240} step={1} onChange={(v) => set({ gaitSize: v || undefined }, 'gs' + a.id)} />
        <NumberField value={a.gaitSize ?? 0} min={0} max={2000} step={1} precision={0} unit="px" width={66} onChange={(v) => set({ gaitSize: v || undefined }, 'gs' + a.id)} />
      </Row>
      <Row label={walk ? 'Steps' : 'Waves'}>
        <Slider value={a.gaitCount ?? 0} min={0} max={walk ? 30 : 12} step={walk ? 1 : 0.5} onChange={(v) => set({ gaitCount: v || undefined }, 'gc' + a.id)} />
        <NumberField value={a.gaitCount ?? 0} min={0} max={200} step={walk ? 1 : 0.5} precision={walk ? 0 : 1} width={66} onChange={(v) => set({ gaitCount: v || undefined }, 'gc' + a.id)} />
      </Row>
      <div className="insp-cap" style={{ textAlign: 'left' }}>0 = automatic, from the object’s size and how far it travels. {walk ? 'Each step rocks onto the leading corner with a small hop.' : 'The body tilts with the wave and flexes as it swims.'}</div>
    </>
  );
}

/** Settings for the Typing build: speed, rhythm, cursor, letter/word reveal. */
function TypingOptions({ a }: { a: Animation }) {
  const el = useEditor((s) => { const sl = s.deck?.slides.find((x) => x.id === s.slideId); return sl ? findDeep(sl.elements, a.elementId) : undefined; });
  const o = typingOpts(a);
  const set = (p: Partial<Animation>, key?: string) => C.updateAnimation(a.id, p, key);
  const hasText = el?.type === 'text' || (el?.type === 'shape' && !!el.text);
  return (
    <>
      <Row label="Speed">
        <Slider value={o.speed} min={2} max={80} step={1} onChange={(v) => set({ typeSpeed: v }, 'ts' + a.id)} />
        <NumberField value={o.speed} min={1} max={400} step={1} precision={0} unit="/s" width={70} onChange={(v) => set({ typeSpeed: v }, 'ts' + a.id)} />
      </Row>
      <Row label="Reveal">
        <Segmented<string> full value={o.unit} onChange={(v) => set({ typeUnit: v as 'char' | 'word' })} options={[{ value: 'char', label: 'Letters' }, { value: 'word', label: 'Words' }]} />
      </Row>
      <Row label="Rhythm">
        <Segmented<string> full value={o.human ? 'human' : 'steady'} onChange={(v) => set({ typeHuman: v === 'human' })} options={[{ value: 'human', label: 'Natural' }, { value: 'steady', label: 'Steady' }]} />
      </Row>
      <Row label="Cursor"><Switch checked={o.cursor} onChange={(v) => set({ typeCursor: v })} /><span className="label-2 small">Blinking text cursor</span></Row>
      <div className="insp-cap">
        {hasText ? `Types for about ${sec(typingDuration(a, el))} s. Speed is in characters per second.` : 'Typing needs a text box or a shape with text; other objects wipe in.'}
      </div>
    </>
  );
}

function BuildOrder({ selected }: { selected: string | null }) {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId))!;
  if (!slide.animations.length) return null;
  let step = 0;
  return (
    <Section title="Build Order">
      <div className="build-list">
        {slide.animations.map((a, i) => {
          if (a.trigger === 'click' || i === 0) step += a.trigger === 'click' ? 1 : 0;
          const el = findDeep(slide.elements, a.elementId);
          return (
            <div key={a.id} className={'build-item' + (selected === a.id ? ' on' : '')} onClick={() => { useEditor.setState({ selectedAnimId: a.id }); if (el) select([el.id]); }}>
              <span className={'build-step ' + a.kind}>{a.trigger === 'click' ? step : a.trigger === 'with' ? '＋' : '→'}</span>
              <span className="build-name">{elementLabel(el)}</span>
              <span className="build-eff">{effectLabel(a)}{a.sound ? ' ♪' : ''}</span>
              <span className="build-move">
                <button className="btn icon plain" disabled={i === 0} onClick={(e) => { e.stopPropagation(); C.moveAnimation(a.id, i - 1); }}><ChevronUp size={12} /></button>
                <button className="btn icon plain" disabled={i === slide.animations.length - 1} onClick={(e) => { e.stopPropagation(); C.moveAnimation(a.id, i + 1); }}><ChevronDown size={12} /></button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="insp-cap">Numbers are clicks. ＋ plays with the previous build, → after it.</div>
    </Section>
  );
}


// ============================== Sounds ==============================

/** One clip auditioned at a time from the inspector. */
let audition: { el: HTMLAudioElement; id: string } | null = null;
const auditionListeners = new Set<() => void>();
function stopAudition() { audition?.el.pause(); audition = null; auditionListeners.forEach((l) => l()); }
async function startAudition(s: Sound) {
  stopAudition();
  const url = await loadAssetUrl(s.assetId);
  if (!url) return;
  const el = new Audio(url);
  el.volume = Math.max(0, Math.min(1, s.volume ?? 1));
  audition = { el, id: s.assetId };
  el.onended = () => { if (audition?.el === el) stopAudition(); };
  el.play().catch(stopAudition);
  auditionListeners.forEach((l) => l());
}

/** Sound for a build or a transition: pick a file (or one already in the deck), when it plays
 *  relative to the effect, volume, delay and looping. */
function SoundOptions({ sound, onChange, what, keyBase }: { sound: Sound | null | undefined; onChange: (s: Sound | null, key?: string) => void; what: string; keyBase: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); auditionListeners.add(l); return () => { auditionListeners.delete(l); }; }, []);
  useEffect(() => () => { if (audition && audition.id === sound?.assetId) stopAudition(); }, [sound?.assetId]);
  const known = C.deckSounds();
  const pick = async (v: string) => {
    if (v === 'none') { onChange(null); return; }
    if (v === 'choose') { const s = await C.chooseSound(); if (s) onChange({ ...s, when: sound?.when ?? 'with', volume: sound?.volume ?? 1, delay: sound?.delay, loop: sound?.loop }); return; }
    const k = known.find((x) => x.assetId === v);
    if (k) onChange({ ...(sound ?? { when: 'with', volume: 1 }), assetId: k.assetId, name: k.name });
  };
  const set = (p: Partial<Sound>, key?: string) => sound && onChange({ ...sound, ...p }, key);
  const playingThis = !!sound && audition?.id === sound.assetId;
  return (
    <>
      <Row label="Sound">
        <PopUp<string> value={sound?.assetId ?? 'none'} onChange={pick}
          options={[{ value: 'none', label: 'None' }, ...(known.length ? ['sep' as const, ...known.map((k) => ({ value: k.assetId, label: k.name || 'Sound' }))] : []), 'sep', { value: 'choose', label: 'Choose Audio File…' }]} />
        {sound && (
          <button className="btn icon plain" title={playingThis ? 'Stop' : 'Listen'} onClick={() => (playingThis ? stopAudition() : startAudition(sound))}>
            {playingThis ? <Square size={11} fill="currentColor" /> : <Volume2 size={13} />}
          </button>
        )}
      </Row>
      {sound && (
        <>
          <Row label="Plays">
            <Segmented<string> full value={sound.when ?? 'with'} onChange={(v) => set({ when: v as 'with' | 'after' })}
              options={[{ value: 'with', label: 'Together' }, { value: 'after', label: 'Afterwards' }]} />
          </Row>
          <div className="insp-cap" style={{ textAlign: 'left', marginTop: -4 }}>{sound.when === 'after' ? `Starts once the ${what.toLowerCase()} has finished.` : `Starts with the ${what.toLowerCase()}.`}{sound.delay ? ` Then waits ${sec(sound.delay)} s.` : ''}</div>
          <Row label="Volume">
            <Slider value={Math.round((sound.volume ?? 1) * 100)} min={0} max={100} step={1} onChange={(v) => set({ volume: v / 100 }, keyBase + 'vol')} />
            <NumberField value={Math.round((sound.volume ?? 1) * 100)} min={0} max={100} step={5} precision={0} unit="%" width={64} onChange={(v) => set({ volume: v / 100 }, keyBase + 'vol')} />
          </Row>
          <Row label="Wait">
            <NumberField value={sec(sound.delay ?? 0)} min={0} max={600} step={0.1} precision={2} unit="s" width={70} onChange={(v) => set({ delay: Math.round(v * 1000) || undefined }, keyBase + 'sdl')} />
          </Row>
          <Row label="Loop">
            <Switch checked={!!sound.loop} onChange={(v) => set({ loop: v || undefined })} /><span className="label-2 small">Until the next slide</span>
          </Row>
        </>
      )}
    </>
  );
}
