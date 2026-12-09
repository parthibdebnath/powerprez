import type { Animation as Build, Interaction, InteractTrigger, Slide, SlideElement, Theme } from '../model/types';
import { effectKeyframes, ownTransform, EMPHASIS_EFFECTS, NO_PERSIST, type Persist } from './animations';
import { CSS_EASINGS } from './easing';
import { resolveColor, uid } from '../model/util';
import { findDeep } from '../model/groupGeom';

// ============================================================================
// Interactive objects (hover / click reactions while presenting).
//
// State effects go to an "active" pose and come back: on hover they play forward on
// pointer-enter and reverse from wherever they are on pointer-leave (WAAPI reverse(), so
// a quick in-and-out never jumps); on click they toggle. One-shot effects reuse the
// emphasis catalogue and play once. Follow effects track the pointer every frame.
//
// State effects animate `transform` (with the object's own rotation/flip appended) and
// `filter`/`opacity`, so they stack on top of builds, which use translate/scale/rotate.
// Everything is compositor-friendly except the filter-based glow/blur/brighten.
// ============================================================================

export interface EffectMeta {
  id: string;
  label: string;
  amount?: { label: string; def: number; min: number; max: number; step: number; unit?: string };
  move?: boolean;
  color?: boolean;
  /** Tracks the pointer (hover only). */
  follow?: boolean;
  /** Starts hidden during the show. */
  hidesTarget?: boolean;
  hint?: string;
}

export const STATE_EFFECTS: EffectMeta[] = [
  { id: 'lift', label: 'Lift', amount: { label: 'Height', def: 14, min: 0, max: 200, step: 1, unit: 'px' }, hint: 'Rises and casts a soft shadow, like a card being picked up.' },
  { id: 'grow', label: 'Grow', amount: { label: 'Scale', def: 1.12, min: 1, max: 4, step: 0.01 } },
  { id: 'shrink', label: 'Shrink', amount: { label: 'Scale', def: 0.88, min: 0.05, max: 1, step: 0.01 } },
  { id: 'move', label: 'Move', move: true, hint: 'Slides to a new spot and back again.' },
  { id: 'tilt', label: 'Tilt', amount: { label: 'Degrees', def: 6, min: -180, max: 180, step: 1, unit: '°' } },
  { id: 'turn3d', label: 'Turn (3D)', amount: { label: 'Degrees', def: 28, min: -180, max: 180, step: 1, unit: '°' } },
  { id: 'halo', label: 'Glow', color: true, amount: { label: 'Radius', def: 30, min: 2, max: 200, step: 1, unit: 'px' } },
  { id: 'brighten', label: 'Brighten', amount: { label: 'Brightness', def: 1.25, min: 0.2, max: 3, step: 0.05 } },
  { id: 'dim', label: 'Fade', amount: { label: 'Opacity', def: 0.35, min: 0, max: 1, step: 0.05 } },
  { id: 'blur', label: 'Blur', amount: { label: 'Radius', def: 8, min: 1, max: 80, step: 1, unit: 'px' } },
  { id: 'grayscale', label: 'Black & White' },
  { id: 'reveal', label: 'Reveal', hidesTarget: true, hint: 'The target is hidden during the show until this plays: tooltips, answers, pop-up details.' },
  { id: 'hide', label: 'Hide' },
  { id: 'spotlight', label: 'Spotlight', amount: { label: 'Others', def: 0.2, min: 0, max: 1, step: 0.05 }, hint: 'Everything else on the slide fades back.' },
];

export const FOLLOW_EFFECTS: EffectMeta[] = [
  { id: 'tilt3d', label: '3D Tilt (Follows Pointer)', follow: true, amount: { label: 'Tilt', def: 14, min: 1, max: 45, step: 1, unit: '°' }, hint: 'Leans toward the pointer with a light glare, like a card in your hand.' },
  { id: 'magnetic', label: 'Magnetic (Follows Pointer)', follow: true, amount: { label: 'Pull', def: 24, min: 2, max: 300, step: 1, unit: 'px' }, hint: 'Drifts toward the pointer.' },
];

const NO_ONESHOT = new Set(['growShrink', 'transparency']);
export const ONESHOT_EFFECTS: EffectMeta[] = EMPHASIS_EFFECTS.filter((e) => !NO_ONESHOT.has(e.id))
  .map((e) => ({ id: e.id, label: e.id === 'glow' ? 'Glow Pulse' : e.label, amount: e.amount, color: e.id === 'glow' }));

const ALL = new Map([...STATE_EFFECTS, ...FOLLOW_EFFECTS, ...ONESHOT_EFFECTS].map((e) => [e.id, e]));
export const interactMeta = (id: string) => ALL.get(id);
export const isState = (id: string) => STATE_EFFECTS.some((e) => e.id === id);
export const isFollow = (id: string) => FOLLOW_EFFECTS.some((e) => e.id === id);
export const interactLabel = (id: string) => ALL.get(id)?.label ?? id;

export function makeInteraction(trigger: InteractTrigger, effect: string, p: Partial<Interaction> = {}): Interaction {
  const state = isState(effect) || isFollow(effect);
  const ix: Interaction = { id: uid(), trigger, effect, targetId: null, duration: state ? (effect === 'reveal' ? 260 : 320) : 800, ...p };
  if (effect === 'move' && ix.dx == null && ix.dy == null) { ix.dx = 60; ix.dy = 0; }
  return ix;
}

/** Ids of objects on this slide that start hidden because a Reveal interaction shows them. */
export function revealTargets(slide: Slide): Set<string> {
  const out = new Set<string>();
  const visit = (els: SlideElement[]) => els.forEach((e) => {
    for (const ix of e.interactions || []) if (ix.effect === 'reveal') {
      const t = ix.targetId || e.id;
      if (findDeep(slide.elements, t)) out.add(t);
    }
    if (e.type === 'group') visit(e.children);
  });
  visit(slide.elements);
  return out;
}

/** True when clicking this object does something besides advancing. */
export const isClickable = (el: SlideElement) => !!el.link || !!el.interactions?.some((i) => i.trigger === 'click');

const ease = (ix: Interaction, fallback = 'cubic-bezier(0.3, 0.7, 0.4, 1)') => (ix.easing && CSS_EASINGS[ix.easing]) || fallback;

/** Rest and active keyframes for a state effect. */
export function stateFrames(ix: Interaction, el: SlideElement, theme: Theme): [Keyframe, Keyframe] {
  const own = ownTransform(el);
  const TF = (pre: string) => `${pre} ${own}`.trim();
  const op = el.opacity ?? 1;
  const m = interactMeta(ix.effect);
  const a = ix.amount ?? m?.amount?.def ?? 1;
  switch (ix.effect) {
    case 'lift': return [
      { transform: TF('translate(0px, 0px) scale(1)'), filter: 'drop-shadow(0px 0px 0px rgba(0,0,0,0))' },
      { transform: TF(`translate(0px, ${-a}px) scale(1.03)`), filter: `drop-shadow(0px ${Math.round(a * 1.4 + 6)}px ${Math.round(a * 1.6 + 10)}px rgba(0,0,0,0.32))` },
    ];
    case 'grow': case 'shrink': return [{ transform: TF('scale(1)') }, { transform: TF(`scale(${a})`) }];
    case 'move': return [{ transform: TF('translate(0px, 0px)') }, { transform: TF(`translate(${ix.dx ?? 0}px, ${ix.dy ?? 0}px)`) }];
    case 'tilt': return [{ transform: TF('rotate(0deg)') }, { transform: TF(`rotate(${a}deg)`) }];
    case 'turn3d': return [{ transform: TF('perspective(1200px) rotateY(0deg)') }, { transform: TF(`perspective(1200px) rotateY(${a}deg)`) }];
    case 'halo': {
      const c = resolveColor(ix.color || '@accent1', theme);
      return [{ filter: `drop-shadow(0px 0px 0px ${c}) drop-shadow(0px 0px 0px ${c})` }, { filter: `drop-shadow(0px 0px ${a}px ${c}) drop-shadow(0px 0px ${Math.max(1, a / 3)}px ${c})` }];
    }
    case 'brighten': return [{ filter: 'brightness(1) saturate(1)' }, { filter: `brightness(${a}) saturate(1.12)` }];
    case 'dim': return [{ opacity: op }, { opacity: a }];
    case 'blur': return [{ filter: 'blur(0px)' }, { filter: `blur(${a}px)` }];
    case 'grayscale': return [{ filter: 'grayscale(0)' }, { filter: 'grayscale(1)' }];
    case 'reveal': return [{ opacity: 0, transform: TF('translate(0px, 12px) scale(0.96)') }, { opacity: op, transform: TF('translate(0px, 0px) scale(1)') }];
    case 'hide': return [{ opacity: op, transform: TF('scale(1)') }, { opacity: 0, transform: TF('scale(0.96)') }];
    case 'spotlight': return [{ transform: TF('scale(1)') }, { transform: TF('scale(1.04)') }];
  }
  return [{}, {}];
}

interface StateRun { ix: Interaction; srcId: string; anim: Animation; on: boolean; node: HTMLElement; reveal: boolean }
interface FollowRun { ix: Interaction; node: HTMLElement; el: SlideElement; rect: DOMRect; cur: [number, number]; goal: [number, number]; active: boolean; shine?: HTMLDivElement }

interface Entry { el: SlideElement; hover: Interaction[]; click: Interaction[] }

export class InteractionController {
  private byEl = new Map<string, Entry>();
  private states = new Map<string, StateRun>();
  /** Objects faded back by a spotlight: how far, and the animation holding or undoing it. */
  private dimmed = new Map<HTMLElement, { level: number | null; anim: Animation }>();
  private shots = new Map<string, Animation>();
  private follows = new Map<string, FollowRun>();
  private hovered = new Set<string>();
  private raf = 0;

  constructor(
    private root: HTMLElement,
    private slide: Slide,
    private theme: Theme,
    private W: number,
    private H: number,
    private persistOf: (id: string) => Persist = () => NO_PERSIST,
  ) {
    const visit = (els: SlideElement[]) => els.forEach((e) => {
      if (e.interactions?.length) this.byEl.set(e.id, { el: e, hover: e.interactions.filter((i) => i.trigger === 'hover'), click: e.interactions.filter((i) => i.trigger === 'click') });
      if (e.type === 'group') visit(e.children);
    });
    visit(slide.elements);
  }

  get empty() { return this.byEl.size === 0; }
  hasHover(id: string) { return !!this.byEl.get(id)?.hover.length; }
  hasClick(id: string) { return !!this.byEl.get(id)?.click.length; }
  /** Longest click reaction on this object (ms), to let it play before a link is followed. */
  clickDuration(id: string) { return Math.max(0, ...(this.byEl.get(id)?.click.map((i) => i.duration) ?? [])); }

  private node(id: string) { return this.root.querySelector<HTMLElement>(`[data-el="${CSS.escape(id)}"]`); }

  private target(ix: Interaction, srcId: string): { el: SlideElement; node: HTMLElement } | null {
    const id = ix.targetId || srcId;
    const el = findDeep(this.slide.elements, id);
    const node = el && this.node(id);
    return el && node ? { el, node } : null;
  }

  /** Pointer is now over exactly these objects (innermost first, then their groups). */
  setHovered(ids: Iterable<string>) {
    const next = new Set([...ids].filter((id) => this.hasHover(id)));
    for (const id of this.hovered) if (!next.has(id)) this.hover(id, false);
    for (const id of next) if (!this.hovered.has(id)) this.hover(id, true);
  }

  hover(id: string, on: boolean) {
    const e = this.byEl.get(id);
    if (!e?.hover.length) return;
    if (on) this.hovered.add(id); else this.hovered.delete(id);
    for (const ix of e.hover) {
      if (isState(ix.effect)) this.setState(ix, id, on);
      else if (isFollow(ix.effect)) this.setFollow(ix, id, on);
      else if (on) this.shot(ix, id);
    }
  }

  click(id: string): boolean {
    const e = this.byEl.get(id);
    if (!e?.click.length) return false;
    for (const ix of e.click) {
      if (isState(ix.effect)) this.setState(ix, id, !this.states.get(id + '|' + ix.id)?.on);
      else if (!isFollow(ix.effect)) this.shot(ix, id);
    }
    return true;
  }

  private setState(ix: Interaction, srcId: string, on: boolean) {
    const key = srcId + '|' + ix.id; // copies of an object share their reactions' ids
    const r = this.states.get(key);
    if (!r) {
      if (!on) return;
      const t = this.target(ix, srcId);
      if (!t) return;
      const reveal = ix.effect === 'reveal';
      if (reveal) t.node.style.visibility = 'visible';
      const opts: KeyframeAnimationOptions = { duration: Math.max(1, ix.duration), easing: ease(ix), fill: 'both' };
      const anim = t.node.animate(stateFrames(ix, t.el, this.theme), opts);
      const run: StateRun = { ix, srcId, anim, on: true, node: t.node, reveal };
      anim.onfinish = () => {
        if (run.on) return;
        // Back at rest: let go of the object, so nothing is left holding an old pose over builds or other effects.
        if (reveal) run.node.style.visibility = 'hidden';
        anim.cancel();
        if (this.states.get(key) === run) this.states.delete(key);
      };
      this.states.set(key, run);
    } else {
      if (r.on === on) return;
      r.on = on;
      if (r.reveal && on) r.node.style.visibility = 'visible';
      r.anim.reverse();
    }
    if (ix.effect === 'spotlight') this.updateDim(ix);
  }

  /** Fade everything outside the active spotlights. All spotlights share this, so moving from one to
   *  another (even halfway through a fade) always works from the objects' real opacity. */
  private updateDim(cause: Interaction) {
    const runs = [...this.states.values()];
    const spots = runs.filter((r) => r.on && r.ix.effect === 'spotlight');
    const level = spots.length ? Math.min(...spots.map((r) => r.ix.amount ?? 0.2)) : null;
    // lit: the spotlights' objects and what the same object reveals (its tooltip); a tooltip on its way out is left alone
    const lit = [
      ...spots.map((r) => r.node),
      ...runs.filter((r) => r.reveal && (!r.on || spots.some((s) => s.srcId === r.srcId))).map((r) => r.node),
      ...spots.flatMap((s) => { const e = this.byEl.get(s.srcId); return [...(e?.hover ?? []), ...(e?.click ?? [])].filter((i) => i.effect === 'reveal').map((i) => this.target(i, s.srcId)?.node).filter((n) => !!n); }),
    ];
    const todo: { n: HTMLElement; want: number | null; from: number; base: number }[] = [];
    this.root.querySelectorAll<HTMLElement>('.slide > [data-el]').forEach((n) => {
      const want = level == null || lit.some((l) => n.contains(l)) || (n.style.visibility === 'hidden' && !this.dimmed.has(n)) ? null : level;
      if (want !== (this.dimmed.get(n)?.level ?? null)) todo.push({ n, want, from: 0, base: 0 });
    });
    const opacity = (n: HTMLElement) => parseFloat(getComputedStyle(n).opacity);
    for (const t of todo) t.from = opacity(t.n);
    for (const t of todo) this.dimmed.get(t.n)?.anim.cancel();
    for (const t of todo) t.base = opacity(t.n); // without any dimming
    for (const { n, want, from, base } of todo) {
      // Coming back has no end value of its own: it ends at whatever the object's opacity is by then.
      const anim = n.animate(want == null ? [{ opacity: from, offset: 0 }, { offset: 1 }] : [{ opacity: from }, { opacity: base * want }],
        { duration: Math.max(1, cause.duration), easing: ease(cause), fill: want == null ? 'none' : 'forwards' });
      const d = { level: want, anim };
      this.dimmed.set(n, d);
      if (want == null) anim.onfinish = () => { if (this.dimmed.get(n) === d) this.dimmed.delete(n); };
    }
  }

  private shot(ix: Interaction, srcId: string) {
    const key = srcId + '|' + ix.id; // copies of an object share their reactions' ids
    const t = this.target(ix, srcId);
    if (!t) return;
    this.shots.get(key)?.cancel();
    const fake: Build = { id: ix.id, elementId: t.el.id, kind: 'emphasis', effect: ix.effect, trigger: 'click', delay: 0, duration: ix.duration, direction: 'up', amount: ix.amount, easing: ix.easing };
    const spec = effectKeyframes(fake, t.el, this.W, this.H, this.persistOf(t.el.id), resolveColor(ix.color || '@accent1', this.theme));
    const anim = t.node.animate(spec.keyframes, { duration: Math.max(1, ix.duration), easing: spec.easing, fill: 'none' });
    this.shots.set(key, anim);
    anim.onfinish = () => { if (this.shots.get(key) === anim) this.shots.delete(key); };
  }

  // ---------- Pointer-following effects ----------

  private setFollow(ix: Interaction, srcId: string, on: boolean) {
    const key = srcId + '|' + ix.id; // copies of an object share their reactions' ids
    let f = this.follows.get(key);
    if (on) {
      const t = this.target(ix, srcId);
      if (!t) return;
      if (!f) {
        f = { ix, node: t.node, el: t.el, rect: t.node.getBoundingClientRect(), cur: [0, 0], goal: [0, 0], active: true };
        if (ix.effect === 'tilt3d' && (t.el.type === 'image' || t.el.type === 'media' || t.el.type === 'chart')) {
          const s = document.createElement('div');
          s.className = 'ix-shine';
          if (t.el.type === 'image' || t.el.type === 'media') s.style.borderRadius = `${t.el.radius || 0}px`;
          t.node.append(s);
          f.shine = s;
        }
        this.follows.set(key, f);
      } else { f.active = true; f.rect = t.node.getBoundingClientRect(); }
    } else if (f) { f.active = false; f.goal = [0, 0]; }
    this.loop();
  }

  /** Pointer position (client px) — feeds the follow effects. */
  move(cx: number, cy: number) {
    if (!this.follows.size) return;
    for (const f of this.follows.values()) {
      if (!f.active) continue;
      const r = f.rect;
      const nx = Math.max(-1, Math.min(1, ((cx - r.left) / (r.width || 1) - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, ((cy - r.top) / (r.height || 1) - 0.5) * 2));
      f.goal = [nx, ny];
    }
    this.loop();
  }

  private loop() {
    if (this.raf) return;
    const tick = () => {
      this.raf = 0;
      let busy = false;
      for (const [id, f] of this.follows) {
        f.cur[0] += (f.goal[0] - f.cur[0]) * 0.16;
        f.cur[1] += (f.goal[1] - f.cur[1]) * 0.16;
        const settled = Math.abs(f.goal[0] - f.cur[0]) < 0.002 && Math.abs(f.goal[1] - f.cur[1]) < 0.002;
        if (!f.active && settled) { this.endFollow(f); this.follows.delete(id); continue; }
        this.applyFollow(f);
        if (!settled) busy = true;
      }
      if (busy) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private applyFollow(f: FollowRun) {
    const [x, y] = f.cur;
    const own = ownTransform(f.el);
    const a = f.ix.amount ?? interactMeta(f.ix.effect)?.amount?.def ?? 10;
    if (f.ix.effect === 'tilt3d') {
      const mag = Math.min(1, Math.hypot(x, y));
      const lift = f.active ? 1 : Math.min(1, mag * 3);
      f.node.style.transform = `perspective(1000px) rotateX(${(-y * a).toFixed(2)}deg) rotateY(${(x * a).toFixed(2)}deg) scale(${(1 + 0.04 * lift).toFixed(4)}) ${own}`.trim();
      if (f.shine) {
        f.shine.style.opacity = String(0.55 * lift);
        f.shine.style.background = `radial-gradient(circle at ${((x + 1) * 50).toFixed(1)}% ${((y + 1) * 50).toFixed(1)}%, rgba(255,255,255,0.55), rgba(255,255,255,0) 60%)`;
      }
    } else {
      f.node.style.transform = `translate(${(x * a).toFixed(2)}px, ${(y * a).toFixed(2)}px) ${own}`.trim();
    }
  }

  private endFollow(f: FollowRun) {
    f.node.style.transform = ownTransform(f.el);
    f.shine?.remove();
  }

  /** Put every object back the way the slide was designed (before leaving the slide). */
  reset() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const r of this.states.values()) {
      r.anim.cancel();
      if (r.reveal) r.node.style.visibility = 'hidden';
    }
    this.states.clear();
    this.dimmed.forEach((d) => d.anim.cancel());
    this.dimmed.clear();
    this.shots.forEach((a) => a.cancel());
    this.shots.clear();
    this.follows.forEach((f) => this.endFollow(f));
    this.follows.clear();
    this.hovered.clear();
  }
}
