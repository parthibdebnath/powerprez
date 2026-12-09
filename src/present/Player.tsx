import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Deck, Slide } from '../model/types';
import { SlideView } from '../render/SlideView';
import { GifCtx } from '../render/ElementView';
import { preloadAnimated, playbackUrlSync } from '../render/animatedImages';
import type { SlideElement } from '../model/types';
import { MorphStage, CATCH_UP_MS } from '../engine/MorphStage';
import { SoundBoard } from '../engine/sounds';
import { buildSteps, stateAfter, effectKeyframes, applyPersist, NO_PERSIST, type Step, type Persist } from '../engine/animations';
import { transitionSpec } from '../engine/transitions';
import { findDeep } from '../model/groupGeom';
import { isTyping, runTyping } from '../engine/typing';
import { isGenie, runGenie, prepareGenie } from '../engine/genie';
import { syncAnimate, syncFade, syncPersist } from '../engine/glassSync';
import { isLetters, runLetters } from '../engine/letters';
import { InteractionController, revealTargets } from '../engine/interactions';
import { resolveColor } from '../model/util';

import { QA } from './qa';
import { ScreenChart } from './ScreenChart';
import { FrameMeter, testName, alwaysMoving } from './frameMeter';
import { LiveProvider, useLiveVersion } from '../render/live';
import { deckHasFormulas, inputFields } from '../engine/live';
import { answerFields, startAnswer, swallowAnswerClick, NUMBER_START } from '../render/AnswerField';

// ============================================================================
// Slideshow player.
//
// Slides are rendered as keyed, persistent layers: the next slide is always
// pre-rendered (hidden), and during a transition the very same DOM becomes the
// incoming layer — nothing is mounted at the moment you click. For Morph, the
// whole morph stage is pre-built ("armed") while the presenter is idle, so a
// click only flips visibility and starts the clock.
// ============================================================================

export interface PlayerState { index: number; step: number; steps: number; total: number; slideId: string; ended: boolean; screen: 'none' | 'black' | 'white' }

/** Something the viewer did on an object, replayed on mirrors (presenter → audience window). */
export type PlayerAction =
  | { type: 'click'; id: string }
  | { type: 'hover'; id: string; on: boolean };

export interface PlayerControl {
  next(): void;
  prev(): void;
  goto(index: number, step?: number): void;
  getState(): PlayerState;
  setScreen(s: PlayerState['screen']): void;
  /** Replay a viewer action (from a mirrored player). */
  act(a: PlayerAction): void;
}

interface Props {
  /** Called on every render with the slide being shown (or about to be): lets ShowGuard resume there. */
  onIndex?: (index: number) => void;
  deck: Deck;
  startIndex?: number;
  onExit?: () => void;
  onState?: (s: PlayerState) => void;
  /** Keyboard + click navigation (false for mirrors driven externally). */
  interactive?: boolean;
  /** Hover / click on objects (links, interactive effects). Defaults to `interactive`. */
  pointer?: boolean;
  /** Called when the viewer clicks or hovers an interactive object (to mirror it elsewhere). */
  onAction?: (a: PlayerAction) => void;
  children?: ReactNode;
  /** Skip transitions + builds. */
  instant?: boolean;
  /** Play the sound clips of transitions and builds (default true; off for a silent mirror). */
  sounds?: boolean;
  /** An editing preview: live values show their previews instead of the show's answers. */
  preview?: boolean;
  className?: string;
}

interface Rect { x: number; y: number; w: number; h: number }
/** Zoom jump: the new slide grows out of `rect` (or, `out`, shrinks back into it on return). */
interface ZoomSpec { rect: Rect; out: boolean }
interface TransitionRun {
  from: number; to: number; fromHidden: Set<string>; toHidden: Set<string>; key: number; zoom?: ZoomSpec;
  /** Easing actually used (the slide's, or a flowing half of it at an in-between join). */
  easing?: string;
  /** Timeline start (performance.now clock) for a transition chained on from an in-between slide. */
  startAt?: number;
}
/** A link jump, remembered so "Back" (and the end of a branch) can return to it. */
interface HistEntry { from: number; step: number; to: number; zoom?: Rect }
const ZOOM_MS = 950;

const EMPTY = new Set<string>();

/** Run fn when the main thread is idle (after the next paint). Returns a canceller. */
function whenIdle(fn: () => void): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  let h = 0, t: ReturnType<typeof setTimeout> | null = null;
  const raf = requestAnimationFrame(() => {
    if (w.requestIdleCallback) h = w.requestIdleCallback(fn, { timeout: 400 });
    else t = setTimeout(fn, 50);
  });
  return () => { cancelAnimationFrame(raf); if (h && w.cancelIdleCallback) w.cancelIdleCallback(h); if (t) clearTimeout(t); };
}

export const Player = forwardRef<PlayerControl, Props>(function Player({ deck, startIndex = 0, onExit, onState, onIndex, interactive = true, pointer, onAction, children, instant, className, sounds = true, preview }, ref) {
  const W = deck.width, H = deck.height, theme = deck.theme;
  const usePointer = pointer ?? interactive;
  const N = deck.slides.length;
  const order = useMemo(() => deck.slides.map((s, i) => (s.hidden ? -1 : i)).filter((i) => i >= 0), [deck.slides]);
  const stepsBySlide = useMemo(() => new Map(deck.slides.map((s) => [s.id, buildSteps(s)])), [deck.slides]);
  // Objects that a Reveal interaction shows stay hidden until then (like a pending build).
  const ixHidden = useMemo(() => new Map(deck.slides.map((s) => [s.id, revealTargets(s)])), [deck.slides]);
  const withIx = useCallback((sid: string, set: Set<string>) => {
    const r = ixHidden.get(sid);
    if (!r?.size) return set;
    const h = new Set(set);
    r.forEach((x) => h.add(x));
    return h;
  }, [ixHidden]);
  // Stable "initial" hidden sets so layers don't re-render when roles change.
  const initHidden = useMemo(() => new Map(deck.slides.map((s) => [s.id, withIx(s.id, stateAfter(s, stepsBySlide.get(s.id) || [], 0).hidden)])), [deck.slides, stepsBySlide, withIx]);

  // `cur` is a deck index (skipped slides can be visited through links); N = ended.
  const [cur, setCur] = useState(() => (order.length ? (order.includes(startIndex) ? startIndex : order.find((i) => i > startIndex) ?? order[0]) : N));
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState<{ step: number; key: number } | null>(null);
  const [trans, setTrans] = useState<TransitionRun | null>(null);
  const [screen, setScreen] = useState<PlayerState['screen']>('none');
  const [hist, setHist] = useState<HistEntry[]>([]);
  const ended = cur >= N || !order.length;

  const slideIdx = ended ? (order[order.length - 1] ?? 0) : cur;
  onIndex?.(slideIdx);
  // Test hook (dev, or ?qa): window.__ppFailAt = slide index (or 'all') makes the player fail there,
  // to check that the show recovers (ShowGuard).
  if (import.meta.env.DEV || QA) { const f = (window as unknown as { __ppFailAt?: number | 'all' }).__ppFailAt; if (f === 'all' || (f === slideIdx && !ended)) throw new Error(`test failure on slide ${slideIdx + 1}`); }
  const slide: Slide | undefined = deck.slides[slideIdx];
  const slideRef = useRef(slide);
  slideRef.current = slide;
  const steps: Step[] = slide ? stepsBySlide.get(slide.id) || [] : [];

  const rootRef = useRef<HTMLDivElement>(null);
  // ---- GIF playback: one URL (= one animation clock) per GIF per slide appearance ----
  // Created the moment a slide appears (i.e. when its transition starts) and shared by
  // the incoming layer, the morph stage and the settled slide, so playback is continuous.
  // A GIF also on the previous slide keeps that slide's URL and simply plays on.
  const gifIdsBySlide = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of deck.slides) {
      const ids: string[] = [];
      const walk = (els: SlideElement[]) => els.forEach((e) => {
        if (e.type === 'image' && deck.assets[e.assetId]?.mime === 'image/gif') ids.push(e.assetId);
        else if (e.type === 'group') walk(e.children);
      });
      walk(s.elements);
      if (ids.length) m.set(s.id, [...new Set(ids)]);
    }
    return m;
  }, [deck.slides, deck.assets]);
  const gifMaps = useRef(new Map<string, Map<string, string>>());
  const gifShown = useRef<string | null>(null);
  const [, setGifTick] = useState(0);
  const buildGifMap = (slideId: string, prevId: string | null) => {
    const prev = prevId ? gifMaps.current.get(prevId) : undefined;
    const m = new Map<string, string>();
    for (const id of gifIdsBySlide.get(slideId) || []) {
      const u = prev?.get(id) ?? playbackUrlSync(id);
      if (u) m.set(id, u);
    }
    return m;
  };
  if (slide && !ended && gifShown.current !== slide.id) {
    gifMaps.current.set(slide.id, buildGifMap(slide.id, gifShown.current));
    gifShown.current = slide.id;
  }
  if (ended) gifShown.current = null;
  // Preload GIF bytes so URLs can be minted synchronously at transition start.
  useEffect(() => {
    const all = new Set([...gifIdsBySlide.values()].flat());
    if (!all.size) return;
    let alive = true;
    preloadAnimated(all).then(() => {
      if (!alive || !gifShown.current) return;
      // fill in GIFs that weren't loaded when the current slide appeared
      const cur = gifMaps.current.get(gifShown.current);
      const want = gifIdsBySlide.get(gifShown.current) || [];
      if (cur && want.some((id) => !cur.has(id))) {
        const m = new Map(cur);
        for (const id of want) if (!m.has(id)) { const u = playbackUrlSync(id); if (u) m.set(id, u); }
        gifMaps.current.set(gifShown.current, m);
        setGifTick((t) => t + 1);
      }
    });
    return () => { alive = false; };
  }, [gifIdsBySlide]);
  const roots = useRef(new Map<string, HTMLDivElement>());
  const refCbs = useRef(new Map<string, (n: HTMLDivElement | null) => void>());
  const layerRef = (id: string) => {
    let cb = refCbs.current.get(id);
    if (!cb) { cb = (n) => { if (n) roots.current.set(id, n); else roots.current.delete(id); }; refCbs.current.set(id, cb); }
    return cb;
  };
  const runningAnims = useRef<Animation[]>([]);
  const board = useRef<SoundBoard | null>(null);
  const loopAnims = useRef<{ anim: Animation; step: number; slideId: string }[]>([]);
  const keySeq = useRef(0);
  const ixCtl = useRef<InteractionController | null>(null);
  const hovered = useRef(new Set<string>());
  const accent = resolveColor('@accent1', theme);

  // Slide order helpers (deck indices).
  const nextOf = useCallback((i: number) => { for (let j = i + 1; j < N; j++) if (!deck.slides[j].hidden) return j; return N; }, [deck.slides, N]);
  /** Previous stop: the slide before, skipping skipped slides and in-between slides. */
  const prevStop = useCallback((i: number) => {
    const before = (k: number) => { let j = k - 1; while (j >= 0 && deck.slides[j].hidden) j--; return j; };
    let j = before(i);
    while (j > (order[0] ?? 0) && deck.slides[j].passThrough) j = before(j);
    return j;
  }, [deck.slides, order]);

  // ---------- In-between chains ----------
  /** Slide has nothing to wait for: plays straight on to the next slide the moment it's shown. */
  const flowsOn = useCallback((i: number) => {
    const s = deck.slides[i];
    if (!s?.passThrough || (s.advanceAfter ?? 0) > 0 || (stepsBySlide.get(s.id) || []).length) return false;
    const n = deck.slides[nextOf(i)];
    return !!n && n.transition.type !== 'none' && n.transition.duration > 0;
  }, [deck.slides, stepsBySlide, nextOf]);
  /** Final look of each in-between slide (after its builds), and whether that can be prepared
   *  ahead: nothing its builds leave moved, turned or resized. */
  const passEnd = useMemo(() => new Map(deck.slides.filter((s) => s.passThrough).map((s) => {
    const st = stepsBySlide.get(s.id) || [];
    const end = stateAfter(s, st, st.length);
    return [s.id, { hidden: withIx(s.id, end.hidden), still: end.persist.size === 0 }];
  })), [deck.slides, stepsBySlide, withIx]);
  /** In-between slide that plays on by itself (builds allowed) to a next slide with a transition. */
  const passesOn = useCallback((i: number) => {
    const s = deck.slides[i];
    if (!s?.passThrough || (s.advanceAfter ?? 0) > 0 || !passEnd.get(s.id)?.still) return false;
    const n = deck.slides[nextOf(i)];
    return !!n && n.transition.type !== 'none' && n.transition.duration > 0;
  }, [deck.slides, passEnd, nextOf]);
  /** The slides an in-between chain leads through after slide i, up to the next normal slide. */
  const chainAfter = useCallback((i: number) => {
    const out: number[] = [];
    for (let j = nextOf(i); j < N && out.length < 8; j = nextOf(j)) { out.push(j); if (!deck.slides[j].passThrough) break; }
    return out;
  }, [deck.slides, N, nextOf]);
  /** The Morphs an in-between chain plays from slide i on ([from, to] deck indices), while each
   *  slide hands straight on to the next. */
  const morphsFrom = useCallback((i: number) => {
    const out: [number, number][] = [];
    for (let j = i; j >= 0 && j < N && passesOn(j) && out.length < 8; ) {
      const n = nextOf(j);
      if (deck.slides[n].transition.type === 'morph') out.push([j, n]);
      j = n;
    }
    return out;
  }, [deck.slides, N, passesOn, nextOf]);
  /** When the current in-between slide's own transition / builds ended (timeline time). */
  const chainEnd = useRef<{ slideId: string; t: number } | null>(null);
  /** Start time handed to the next transition when an in-between slide moves on by itself. */
  const pendingStart = useRef<number | null>(null);

  // ---------- Fit ----------
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fitNow = () => { const r = el.getBoundingClientRect(); setScale(Math.min(r.width / W, r.height / H) || 1); };
    fitNow();
    const ro = new ResizeObserver(fitNow);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  // ---------- Build state ----------
  const baseState = useMemo(() => {
    if (!slide) return { hidden: EMPTY, persist: new Map<string, Persist>() };
    if (step === 0) return { hidden: initHidden.get(slide.id) || EMPTY, persist: new Map<string, Persist>() };
    const st = stateAfter(slide, steps, step);
    return { hidden: withIx(slide.id, st.hidden), persist: st.persist };
  }, [slide, steps, step, initHidden, withIx]);
  const hiddenNow = useMemo(() => {
    if (!playing || !slide) return baseState.hidden;
    const after = stateAfter(slide, steps, playing.step + 1);
    const h = new Set(after.hidden);
    for (const it of steps[playing.step].items) if (it.anim.kind === 'exit') h.delete(it.anim.elementId);
    return withIx(slide.id, h);
  }, [playing, baseState, slide, steps, withIx]);
  const persistRef = useRef(baseState.persist);
  persistRef.current = baseState.persist;

  const curRoot = () => (slide ? roots.current.get(slide.id) : undefined);

  // Apply persisted emphasis state (spin / grow / transparency / motion) when idle.
  useLayoutEffect(() => {
    const root = curRoot();
    if (!root || playing || trans) return;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((n) => {
      const p = baseState.persist.get(n.dataset.el!);
      applyPersist(n, p);
      syncPersist(root, n, n.dataset.el!, p);
    });
  });

  // ---------- Step playback ----------
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const finishStep = useCallback(() => {
    const anims = runningAnims.current;
    runningAnims.current = [];
    const p = playingRef.current;
    if (p) setStep(p.step + 1);
    let end = 0;
    for (const a of anims) { const t = a.effect?.getComputedTiming().endTime; if (typeof a.startTime === 'number' && typeof t === 'number' && Number.isFinite(t)) end = Math.max(end, a.startTime + t); }
    chainEnd.current = p && slideRef.current ? { slideId: slideRef.current.id, t: end || performance.now() } : null;
    setPlaying(null);
    // Cancel after React commits the new hidden set / persist (next frame) to avoid a flash.
    requestAnimationFrame(() => anims.forEach((a) => a.cancel()));
    // Last build of an in-between slide: go straight on in this same update (no frame between).
    const h = handOffRef.current;
    if (p && h && !h.instant && h.slide.passThrough && !h.slide.returnAfter && (h.slide.advanceAfter ?? 0) === 0 && p.step + 1 >= h.steps && h.next < h.N) {
      pendingStart.current = chainEnd.current?.t ?? performance.now();
      startSlideRef.current(h.next, true, 0, undefined, passEndRef.current.get(h.slide.id)?.hidden);
      pendingStart.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    if (!playing || !slide) return;
    const root = curRoot();
    if (!root) return;
    const st = steps[playing.step];
    const before = stateAfter(slide, steps, playing.step);
    const persist = new Map(before.persist);
    const anims: Animation[] = [];
    for (const { anim, start, duration } of [...st.items].sort((a, b) => a.start - b.start)) {
      const node = root.querySelector<HTMLElement>(`[data-el="${CSS.escape(anim.elementId)}"]`);
      const el = findDeep(slide.elements, anim.elementId);
      if (!node || !el) continue;
      if (anim.sound) board.current?.play(anim.sound, slide.id, anim.sound.when === 'after' ? start + (anim.loop ? anim.duration : duration) : start);
      const base = persist.get(el.id) || NO_PERSIST;
      const spec = effectKeyframes(anim, el, W, H, base, accent);
      if (spec.persist) persist.set(el.id, { ...base, ...spec.persist });
      applyPersist(node, base);
      syncPersist(root, node, el.id, base);
      const op = base.opacity ?? el.opacity ?? 1;
      // Builds drawn by special code: copies of the object inside glass lenses fade along.
      const special = (a: Animation | null) => {
        if (!a) return false;
        anims.push(a);
        if (anim.kind !== 'emphasis') anims.push(...syncFade(root, el.id, anim.kind === 'exit' ? 'out' : 'in', op, start, duration));
        return true;
      };
      if (isTyping(anim) && special(runTyping(node, anim, op, start, duration))) continue;
      if (isGenie(anim) && special(runGenie(node, anim, el, W, H, op, start, duration))) continue;
      if (isLetters(anim) && special(runLetters(node, anim, op, start, duration))) continue;
      if (anim.kind === 'emphasis' && anim.loop) {
        // Ambient loop: runs until the slide is left and doesn't hold up the next click.
        const lo: KeyframeAnimationOptions = { duration: Math.max(1, anim.duration), delay: start, easing: spec.easing, iterations: Infinity };
        for (const a of [node.animate(spec.keyframes, lo), ...syncAnimate(root, node, el.id, spec.keyframes, lo)]) loopAnims.current.push({ step: playing.step, slideId: slide.id, anim: a });
        continue;
      }
      const ao: KeyframeAnimationOptions = {
        duration: Math.max(1, anim.duration), delay: start, fill: 'both', easing: spec.easing,
        iterations: Math.max(1, anim.repeat || 1),
      };
      anims.push(node.animate(spec.keyframes, ao), ...syncAnimate(root, node, el.id, spec.keyframes, ao));
    }
    // On an in-between slide the builds run on from its transition (or the build before) without
    // losing the frame or two it took to get here.
    const c = chainEnd.current;
    if (slide.passThrough && c && c.slideId === slide.id) {
      const now = performance.now();
      const t0 = Math.min(now, Math.max(c.t, now - CATCH_UP_MS));
      for (const a of [...anims, ...loopAnims.current.filter((l) => l.step === playing.step && l.slideId === slide.id).map((l) => l.anim)]) a.startTime = t0;
    }
    runningAnims.current = anims;
    let cancelled = false;
    Promise.all(anims.map((a) => a.finished.catch(() => null))).then(() => { if (!cancelled) finishStep(); });
    return () => { cancelled = true; };
  }, [playing]); // eslint-disable-line

  const skipRunning = useCallback(() => {
    runningAnims.current.forEach((a) => { try { a.finish(); } catch { /* ignore */ } });
  }, []);

  // ---------- Transitions ----------
  const startSlide = useCallback((toIdx: number, withTransition: boolean, toStep: number | 'end' = 0, zoom?: ZoomSpec, fromHiddenNow?: Set<string>) => {
    if (toIdx < 0) return;
    ixCtl.current?.reset();
    hovered.current.clear();
    if (toIdx >= N) { setTrans(null); setCur(N); setStep(0); return; }
    const to = deck.slides[toIdx];
    const toSteps = stepsBySlide.get(to.id) || [];
    const t = to.transition;
    const st = toStep === 'end' ? toSteps.length : Math.min(toStep, toSteps.length);
    // Its transition sound plays whenever the show moves on to it (even with no visible effect).
    if (withTransition && !ended && slide && slide.id !== to.id && t.sound) {
      const runs = !instant && (zoom || (t.type !== 'none' && t.duration > 0));
      const late = pendingStart.current != null ? Math.max(0, performance.now() - pendingStart.current) : 0;
      board.current?.play(t.sound, to.id, Math.max(0, (t.sound.when === 'after' && runs ? (zoom ? ZOOM_MS : t.duration) : 0) - late));
    }
    if (withTransition && !instant && (zoom || (t.type !== 'none' && t.duration > 0)) && !ended && slide && slide.id !== to.id) {
      const toHidden = st === 0 ? initHidden.get(to.id) || EMPTY : withIx(to.id, stateAfter(to, toSteps, st).hidden);
      // Through an in-between slide the motion flows on instead of stopping and starting again
      // (only for the default "smooth" easing; others are kept as chosen).
      const auto = pendingStart.current != null;
      let easing: string | undefined = t.easing;
      if (!zoom && (t.easing ?? 'smooth') === 'smooth' && t.type !== 'fade') {
        const arrive = auto && flowsOn(slideIdx);
        const leave = toIdx === nextOf(slideIdx) && flowsOn(toIdx);
        easing = arrive && leave ? 'linear' : arrive ? 'flowIn' : leave ? 'flowOut' : t.easing;
      }
      setTrans({ from: slideIdx, to: toIdx, fromHidden: fromHiddenNow ?? baseState.hidden, toHidden, key: ++keySeq.current, zoom, easing, startAt: pendingStart.current ?? undefined });
    } else setTrans(null);
    pendingStart.current = null;
    chainEnd.current = null;
    setCur(toIdx);
    setStep(st);
    setPlaying(null);
  }, [N, deck.slides, stepsBySlide, instant, ended, slide, slideIdx, baseState, initHidden, withIx, flowsOn, nextOf]);

  // What finishStep needs to hand an in-between slide straight on after its last build.
  const handOffRef = useRef<{ slide: Slide; steps: number; next: number; N: number; instant?: boolean } | null>(null);
  handOffRef.current = slide && !ended ? { slide, steps: steps.length, next: nextOf(slideIdx), N, instant } : null;
  const passEndRef = useRef(passEnd);
  passEndRef.current = passEnd;
  const transRef = useRef(trans);
  transRef.current = trans;
  /** A transition finished; `endedAt` is when its timeline ended (for chaining on without a gap). */
  const startSlideRef = useRef(startSlide);
  startSlideRef.current = startSlide;
  const endTransition = useCallback((endedAt?: number) => {
    const tr = transRef.current;
    const t = endedAt ?? performance.now();
    if (tr) chainEnd.current = { slideId: deck.slides[tr.to].id, t };
    // Into an in-between slide with nothing to wait for: go straight on, in this same update, so
    // no frame passes between the two transitions.
    if (tr && !tr.zoom && !instant && flowsOn(tr.to) && !deck.slides[tr.to].returnAfter && nextOf(tr.to) < N) {
      pendingStart.current = t;
      startSlideRef.current(nextOf(tr.to), true);
      pendingStart.current = null;
      return;
    }
    setTrans(null);
  }, [deck.slides, instant, flowsOn, nextOf, N]);

  // Release playback URLs of slides that are no longer on screen (keeping shared ones).
  useEffect(() => {
    if (trans) return;
    const curId = gifShown.current;
    const keep = new Set(curId ? gifMaps.current.get(curId)?.values() ?? [] : []);
    for (const [sid, m] of [...gifMaps.current]) {
      if (sid === curId) continue;
      m.forEach((u) => { if (!keep.has(u)) setTimeout(() => URL.revokeObjectURL(u), 1000); });
      gifMaps.current.delete(sid);
    }
  }, [trans, slideIdx]); // eslint-disable-line
  useEffect(() => () => { gifMaps.current.forEach((m) => m.forEach((u) => URL.revokeObjectURL(u))); gifMaps.current.clear(); }, []);

  // Capture objects with a Genie build ahead of time (while idle) so the click plays instantly.
  useEffect(() => {
    if (trans || !slide || instant) return;
    const pending = steps.slice(step).flatMap((s) => s.items).filter((it) => isGenie(it.anim));
    if (!pending.length) return;
    return whenIdle(() => {
      const root = roots.current.get(slide.id);
      if (!root) return;
      for (const { anim } of pending) {
        const node = root.querySelector<HTMLElement>(`[data-el="${CSS.escape(anim.elementId)}"]`);
        const el = findDeep(slide.elements, anim.elementId);
        if (node && el) prepareGenie(node, el);
      }
    });
  }, [slide, step, steps, trans, instant]);

  // Auto-play first step (with/after previous at slide start) once the slide is shown.
  useEffect(() => {
    if (trans || playing || !slide || instant) return;
    if ((step === 0 && steps[0]?.auto) || (slide.passThrough && step < steps.length)) setPlaying({ step, key: ++keySeq.current });
  }, [trans, playing, slide, step, steps, instant]);

  // WAAPI transitions on the persistent layers.
  useLayoutEffect(() => {
    if (!trans) return;
    const from = deck.slides[trans.from], to = deck.slides[trans.to];
    if (to.transition.type === 'morph' && !trans.zoom) return;
    const z = trans.zoom ? zoomFrames(trans.zoom, W, H) : null;
    const spec = z ?? transitionSpec(to.transition.type, to.transition.direction, trans.easing ?? to.transition.easing);
    const duration = z ? ZOOM_MS : to.transition.duration;
    const opts: KeyframeAnimationOptions = { duration, easing: spec.easing, fill: 'both' };
    const list: Animation[] = [];
    const fromEl = roots.current.get(from.id), toEl = roots.current.get(to.id);
    if (spec.out && fromEl) list.push(fromEl.animate(spec.out, opts));
    if (spec.in && toEl) list.push(toEl.animate(spec.in, opts));
    // Chained on from an in-between slide: run on its timeline (catching up a frame or two).
    const now = performance.now();
    const start = trans.startAt != null ? Math.min(now, Math.max(trans.startAt, now - CATCH_UP_MS)) : null;
    if (start != null) for (const a of list) a.startTime = start;
    runningAnims.current = list;
    let cancelled = false;
    Promise.all(list.map((a) => a.finished.catch(() => null))).then(() => {
      if (cancelled) return;
      runningAnims.current = [];
      const st = list[0]?.startTime;
      endTransition(typeof st === 'number' ? st + duration : undefined);
    });
    if (!list.length) setTrans(null);
    return () => { cancelled = true; list.forEach((a) => a.cancel()); };
  }, [trans]); // eslint-disable-line

  // ---------- Prefetch + morph arming (done in idle time, in separate tasks) ----------
  const histTop = hist[hist.length - 1];
  const returning = !!slide?.returnAfter && !!histTop && histTop.to === slideIdx;
  const nextIdx = returning ? histTop.from : nextOf(slideIdx) < N ? nextOf(slideIdx) : deck.settings.loop ? (order[0] ?? -1) : -1;
  const nextSlide = !ended && nextIdx >= 0 ? deck.slides[nextIdx] : null;
  const [prefetchFor, setPrefetchFor] = useState<string | null>(null);
  useEffect(() => {
    if (trans || !slide) return;
    return whenIdle(() => setPrefetchFor(slide.id));
  }, [slide?.id, trans]); // eslint-disable-line
  // An in-between slide's next slides were already put in place (hidden) by the slide before it.
  const prefetched = !!slide && (prefetchFor === slide.id || !!slide.passThrough);
  const canArm = !instant && prefetched && !trans && !playing && !ended && !!slide && !!nextSlide && nextSlide.id !== slide.id &&
    step >= steps.length && nextSlide.transition.type === 'morph' && nextSlide.transition.duration > 0 && !(returning && histTop.zoom);
  // A Morph is built from the slides as they look; a new answer means building it again.
  const liveVer = useLiveVersion(useMemo(() => deckHasFormulas(deck) || inputFields(deck).size > 0, [deck]));
  const [mver, setMver] = useState(liveVer);
  useEffect(() => {
    if (trans || liveVer === mver) return;
    const t = setTimeout(() => setMver(liveVer), 120); // settle while typing
    return () => clearTimeout(t);
  }, [liveVer, mver, trans]);
  const armKey = canArm ? `${slide!.id}>${nextSlide!.id}#${mver}` : null;
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armKey) { setArmed(null); return; }
    // Build while idle so the click is instant.
    return whenIdle(() => setArmed(armKey));
  }, [armKey]);
  // An in-between slide builds the Morph to its next slide straight away (no waiting for idle).
  const armedNow = !!armKey && (armed === armKey || !!slide?.passThrough);
  // Morphs further along an in-between chain are built ahead too, one per idle moment while the
  // slide before the chain is shown, and kept until they've played, so no hand-off builds anything.
  const [parked, setParked] = useState<string[]>([]);
  useEffect(() => { if (!trans) setParked([]); }, [mver]); // eslint-disable-line
  const chainStart = !instant && !ended && slide && !slide.passThrough && nextSlide?.passThrough && !returning && prefetched ? nextIdx : -1;
  const parkWant = useMemo(() => (chainStart >= 0 ? morphsFrom(chainStart).map(([a, b]) => `${deck.slides[a].id}>${deck.slides[b].id}`) : null), [chainStart, morphsFrom, deck.slides]);
  useEffect(() => {
    if (trans || playing || !parkWant) return;
    const missing = parkWant.find((k) => !parked.includes(k));
    if (!missing) { if (parked.some((k) => !parkWant.includes(k))) setParked(parked.filter((k) => parkWant.includes(k))); return; }
    return whenIdle(() => setParked((p) => [...p.filter((k) => parkWant.includes(k)), missing]));
  }, [parkWant, parked, trans, playing]);
  useEffect(() => { if (!slide?.passThrough && !trans && !parkWant && parked.length) setParked([]); }, [slide, trans, parkWant, parked]);

  // ---------- Navigation ----------
  /** Return to the slide the last link jump came from (zooming back out if it zoomed in). */
  const back = useCallback(() => {
    const h = hist[hist.length - 1];
    if (!h || h.from >= N) return false;
    setHist(hist.slice(0, -1));
    startSlide(h.from, true, h.step, h.zoom ? { rect: h.zoom, out: true } : undefined);
    return true;
  }, [hist, N, startSlide]);

  /** Follow a link to another slide (skipped slides included), remembering where we came from. */
  const jump = useCallback((index: number, zoom?: Rect) => {
    if (index < 0 || index >= N || index === slideIdx || ended) return;
    setHist([...hist.slice(-49), { from: slideIdx, step, to: index, zoom }]);
    startSlide(index, true, 0, zoom ? { rect: zoom, out: false } : undefined);
  }, [N, slideIdx, ended, hist, step, startSlide]);

  const next = useCallback(() => {
    if (screen !== 'none') { setScreen('none'); return; }
    if (trans) { skipRunning(); if (deck.slides[trans.to].transition.type === 'morph' && !trans.zoom) setTrans(null); return; }
    if (playing) { skipRunning(); return; }
    if (ended) { onExit?.(); return; }
    if (step < steps.length) { setPlaying({ step, key: ++keySeq.current }); return; }
    if (returning && back()) return; // end of a branch
    const nx = nextOf(slideIdx);
    if (nx >= N && deck.settings.loop && order.length) { startSlide(order[0], true); return; }
    startSlide(nx, true);
  }, [screen, trans, playing, ended, step, steps.length, slideIdx, N, nextOf, order, deck, startSlide, skipRunning, onExit, returning, back]);

  const prev = useCallback(() => {
    if (screen !== 'none') { setScreen('none'); return; }
    if (trans) { skipRunning(); setTrans(null); return; }
    if (playing) { skipRunning(); return; }
    if (ended) { const p = prevStop(N); if (p >= 0) startSlide(p, false, 'end'); return; }
    const firstClick = steps[0]?.auto ? 1 : 0;
    if (step > firstClick && !slide?.passThrough) { setStep(step - 1); return; }
    // On a slide reached through a link, going back returns along the link.
    if (histTop && histTop.to === slideIdx && back()) return;
    const p = prevStop(slideIdx);
    if (p >= 0) startSlide(p, false, 'end');
  }, [screen, trans, playing, ended, steps, step, slideIdx, N, prevStop, slide, startSlide, skipRunning, histTop, back]);

  const goto = useCallback((index: number, st = 0) => {
    if (index < 0 || index >= N) return;
    ixCtl.current?.reset();
    hovered.current.clear();
    setTrans(null); setPlaying(null);
    setCur(index);
    setStep(Math.min(st, (stepsBySlide.get(deck.slides[index].id) || []).length));
  }, [N, stepsBySlide, deck.slides]);

  // ---------- Interactive objects ----------
  useLayoutEffect(() => {
    if (!slide || trans || ended) return;
    const root = roots.current.get(slide.id);
    if (!root) return;
    const ctl = new InteractionController(root, slide, theme, W, H, (id) => persistRef.current.get(id) || NO_PERSIST);
    if (ctl.empty) return;
    ixCtl.current = ctl;
    return () => { ctl.reset(); if (ixCtl.current === ctl) ixCtl.current = null; hovered.current.clear(); };
  }, [slide, trans, ended, theme, W, H]);

  /** Where an object is on the slide (slide px), as drawn right now. */
  const rectOf = (id: string): Rect | undefined => {
    const root = curRoot();
    const node = root?.querySelector<HTMLElement>(`[data-el="${CSS.escape(id)}"]`);
    if (!root || !node) return undefined;
    const rr = root.getBoundingClientRect(), nr = node.getBoundingClientRect();
    const k = rr.width / W || 1;
    return { x: (nr.left - rr.left) / k, y: (nr.top - rr.top) / k, w: nr.width / k, h: nr.height / k };
  };

  /** Click on an object: play its click reactions, then follow its link (if any). */
  const activate = (id: string, remote: boolean) => {
    if (!slide) return;
    const el = findDeep(slide.elements, id);
    if (!el) return;
    const ctl = ixCtl.current;
    const reacted = !!ctl?.click(id);
    const l = el.link;
    if (!l) return;
    const go = () => api.current.follow(l, id, remote);
    if (reacted && l.kind !== 'url') setTimeout(go, Math.min(450, ctl!.clickDuration(id)));
    else go();
  };

  const follow = (l: NonNullable<SlideElement['link']>, id: string, remote: boolean) => {
    switch (l.kind) {
      case 'url': if (!remote) window.open(l.url, '_blank', 'noopener'); return;
      case 'slide': { const i = deck.slides.findIndex((s) => s.id === l.slideId); if (i >= 0) jump(i, l.zoom ? rectOf(id) : undefined); return; }
      case 'back': if (!back()) prev(); return;
      case 'next': return next();
      case 'prev': return prev();
      case 'first': if (order.length) jump(order[0]); return;
      case 'last': if (order.length) jump(order[order.length - 1]); return;
      case 'end': if (!remote) onExit?.(); return;
    }
  };
  const api = useRef({ follow });
  api.current.follow = follow;

  const act = (a: PlayerAction) => {
    if (a.type === 'click') activate(a.id, true);
    else { ixCtl.current?.hover(a.id, a.on); if (a.on) hovered.current.add(a.id); else hovered.current.delete(a.id); }
  };
  const actRef = useRef(act);
  actRef.current = act;

  const stateObj: PlayerState = { index: slideIdx, step, steps: steps.length, total: deck.slides.length, slideId: slide?.id ?? '', ended, screen };
  const stateRef = useRef(stateObj);
  stateRef.current = stateObj;
  useImperativeHandle(ref, () => ({ next, prev, goto, getState: () => stateRef.current, setScreen, act: (a) => actRef.current(a) }), [next, prev, goto]);
  useEffect(() => { onState?.(stateObj); }, [slideIdx, step, ended, screen, steps.length]); // eslint-disable-line
  // Test hook (dev, or ?qa): where the show is and whether anything is still in motion.
  useEffect(() => {
    if (import.meta.env.DEV || QA) (window as unknown as { __ppPlayer?: unknown }).__ppPlayer = { ...stateObj, busy: !!(trans || playing) };
  });

  // Decks with a report chart measure how smoothly they run.
  const [meter] = useState(() => (deck.slides.some((s) => s.screenChart === 'report') ? new FrameMeter() : null));
  useEffect(() => { if (!meter) return; meter.start(); return () => meter.stop(); }, [meter]);
  useLayoutEffect(() => {
    if (!meter) return;
    const on = trans ? deck.slides[trans.to] : slide;
    const moving = !ended && screen === 'none' && !!on && (!!trans || !!playing || alwaysMoving(on));
    meter.watch(moving ? testName(on) : null, !trans && !playing && !!slide?.screenChart);
  }, [meter, deck, slide, trans, playing, ended, screen]);

  // Ambient loops stop when their slide is left or their build is stepped back over.
  useEffect(() => {
    loopAnims.current = loopAnims.current.filter((l) => {
      if (trans || ended || l.slideId !== slide?.id || l.step >= step + (playing ? 1 : 0)) { l.anim.cancel(); return false; }
      return true;
    });
  }, [slideIdx, step, trans, ended, playing]);
  useEffect(() => () => { loopAnims.current.forEach((l) => l.anim.cancel()); loopAnims.current = []; }, []);

  // ---------- Sounds ----------
  useEffect(() => {
    if (!sounds || instant) return;
    const b = new SoundBoard();
    board.current = b;
    // The first slide's transition sound plays as the show starts.
    const first = deck.slides[cur]; // the start slide may be a skipped one
    if (first) b.play(first.transition.sound, first.id, 0);
    if (import.meta.env.DEV || QA) (window as unknown as { __ppSounds?: SoundBoard }).__ppSounds = b;
    return () => { b.dispose(); if (board.current === b) board.current = null; };
  }, [sounds, instant]); // eslint-disable-line
  // Leaving a slide cancels its clips that haven't started and stops its loops.
  useEffect(() => {
    const id = slide?.id;
    return () => { if (id) board.current?.leave(id); };
  }, [slide?.id]);
  // Load the clips this slide and the next ones can play, so they start at once.
  useEffect(() => {
    if (!slide) return;
    board.current?.prepare([slide, nextSlide, ...(nextSlide?.passThrough ? chainAfter(nextIdx).map((j) => deck.slides[j]) : [])]);
  }, [slide, nextSlide]); // eslint-disable-line

  // ---------- Auto advance ----------
  useEffect(() => {
    if (!slide || trans || playing || ended || step < steps.length || screen !== 'none') return; // blacked out: wait
    const ms = slide.passThrough ? (slide.advanceAfter ?? 0) : slide.advanceAfter;
    if (ms == null || ms < 0) return;
    // In-between slides hand off immediately: wait only until the next slide (or its Morph)
    // is pre-built, so the hand-off is as smooth as a click.
    if (slide.passThrough && nextSlide && (!prefetched || (canArm && !armedNow))) return;
    if (slide.passThrough) {
      // Move on at the exact moment the hold ends, measured from when the slide finished playing.
      const c = chainEnd.current;
      const at = (c && c.slideId === slide.id ? c.t : performance.now()) + ms;
      const go = () => { pendingStart.current = at; next(); pendingStart.current = null; };
      const wait = at - performance.now();
      if (wait <= 1) { go(); return; }
      const t = setTimeout(go, wait);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => next(), ms);
    return () => clearTimeout(t);
  }, [slide, trans, playing, ended, step, steps.length, next, prefetched, canArm, armedNow, nextSlide, screen]);

  // ---------- Keyboard ----------
  const typed = useRef('');
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const k = e.key;
      if (/^[0-9]$/.test(k)) { typed.current += k; return; }
      if (k === 'Enter' && typed.current) { goto(order[Math.min(order.length - 1, Math.max(0, Number(typed.current) - 1))] ?? 0); typed.current = ''; e.preventDefault(); return; }
      typed.current = '';
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown' || k === 'Enter' || k === 'n' || k === 'N') { e.preventDefault(); next(); }
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace' || k === 'p' || k === 'P') { e.preventDefault(); prev(); }
      else if (k === 'Home') goto(order[0]);
      else if (k === 'End') goto(order[order.length - 1], 999);
      else if (k === 'Escape') onExit?.();
      else if (k === 'b' || k === 'B' || k === '.') setScreen((s) => (s === 'black' ? 'none' : 'black'));
      else if (k === 'w' || k === 'W' || k === ',') setScreen((s) => (s === 'white' ? 'none' : 'white'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interactive, next, prev, goto, order, onExit]);

  // ---------- Answer fields: Tab, or just start typing a number ----------
  const busyRef = useRef(false);
  busyRef.current = !!trans || ended;
  const rootNow = useRef(curRoot);
  rootNow.current = curRoot;
  useEffect(() => {
    if (!usePointer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key !== 'Tab' && !NUMBER_START.test(e.key)) return;
      if (busyRef.current) return;
      const root = rootNow.current();
      const fields = answerFields(root, e.key === 'Tab' ? undefined : 'number');
      if (!fields.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Tab') startAnswer(fields[0]);
      else startAnswer(fields.find((f) => !f.classList.contains('filled')) ?? fields[0], e.key);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [usePointer]); // eslint-disable-line

  // ---------- Media autoplay / pause ----------
  useEffect(() => {
    const root = curRoot();
    if (!root || trans) return;
    root.querySelectorAll<HTMLMediaElement>('video[data-autoplay], audio[data-autoplay]').forEach((m) => {
      const host = m.closest<HTMLElement>('[data-el]');
      if (host && host.style.visibility === 'hidden') return;
      m.play().catch(() => {});
    });
    return () => { root.querySelectorAll<HTMLMediaElement>('video, audio').forEach((m) => m.pause()); };
  }, [slideIdx, trans, step]); // eslint-disable-line

  // ---------- Pointer ----------
  /** Objects under this DOM node on the current slide, innermost first (then enclosing groups). */
  const chainAt = (t: EventTarget | null): string[] => {
    const root = curRoot();
    const out: string[] = [];
    if (!root || !(t instanceof Element) || !root.contains(t)) return out;
    let n = t.closest<HTMLElement>('[data-el]');
    while (n && root.contains(n)) { out.push(n.dataset.el!); n = n.parentElement?.closest<HTMLElement>('[data-el]') ?? null; }
    return out;
  };

  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('video, audio, iframe, a, .player-controls, .live-field')) return;
    if (swallowAnswerClick()) { e.stopPropagation(); return; } // this click just ended typing an answer
    if (usePointer && slide && !trans && !ended) {
      // innermost object with a link or click reaction wins; otherwise its enclosing group's
      const id = chainAt(t).find((x) => { const el = findDeep(slide.elements, x); return !!el && (!!el.link || !!ixCtl.current?.hasClick(x)); });
      if (id) { e.stopPropagation(); activate(id, false); onAction?.({ type: 'click', id }); return; }
    }
    if (interactive) next();
  };

  const setHover = (ids: string[]) => {
    const ctl = ixCtl.current;
    if (!ctl) return;
    const want = new Set(ids.filter((id) => ctl.hasHover(id)));
    for (const id of [...hovered.current]) if (!want.has(id)) { hovered.current.delete(id); ctl.hover(id, false); onAction?.({ type: 'hover', id, on: false }); }
    for (const id of want) if (!hovered.current.has(id)) { hovered.current.add(id); ctl.hover(id, true); onAction?.({ type: 'hover', id, on: true }); }
  };
  const onPointerOver = (e: React.PointerEvent) => { if (usePointer && !trans && e.pointerType !== 'touch') setHover(chainAt(e.target)); };
  const onPointerLeave = () => { if (usePointer) setHover([]); };
  const onPointerMove = (e: React.PointerEvent) => { if (usePointer && e.pointerType !== 'touch') ixCtl.current?.move(e.clientX, e.clientY); };
  const onContext = (e: React.MouseEvent) => { if (interactive) { e.preventDefault(); prev(); } };

  // ---------- Render ----------
  const stageStyle: React.CSSProperties = {
    position: 'absolute', left: '50%', top: '50%', width: W, height: H,
    transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: '50% 50%',
  };
  const slideNo = (s: Slide) => (deck.settings.showSlideNumbers ? deck.slides.indexOf(s) + 1 : undefined);

  type L = { s: Slide; hidden: Set<string>; z: number; visible: boolean };
  const layers: L[] = [];
  const morphs: ReactNode[] = [];
  /** A Morph built ahead and parked at its first frame (hidden) until its slide hands on to it. */
  const parkedMorph = (a: number, b: number) => {
    const from = deck.slides[a], to = deck.slides[b];
    const key = `${from.id}>${to.id}`;
    if (!parked.includes(key) || morphs.some((m) => (m as { key?: string }).key === 'm:' + key + '#' + mver)) return;
    morphs.push(
      <MorphLayer key={'m:' + key + '#' + mver} from={from} to={to} deck={deck} running={false}
        fromRoot={() => roots.current.get(from.id) || null} toRoot={() => roots.current.get(to.id) || null}
        fromHidden={passEnd.get(from.id)?.hidden || EMPTY} toHidden={initHidden.get(to.id) || EMPTY} onDone={endTransition}
        fromGifs={gifMaps.current.get(from.id) ?? null} toGifs={null} />,
    );
  };
  let spec: ReturnType<typeof transitionSpec> | null = null;
  if (!ended && trans) {
    const from = deck.slides[trans.from], to = deck.slides[trans.to];
    const t = to.transition;
    const isMorph = t.type === 'morph' && !trans.zoom;
    spec = trans.zoom ? zoomFrames(trans.zoom, W, H) : isMorph ? null : transitionSpec(t.type, t.direction, t.easing);
    layers.push({ s: from, hidden: trans.fromHidden, z: spec?.inBelow ? 2 : 1, visible: true });
    layers.push({ s: to, hidden: trans.toHidden, z: spec?.inBelow ? 1 : 2, visible: !isMorph });
    // Into an in-between slide: keep the slides it leads on to in place, so it can hand off at once.
    if (to.passThrough) for (const j of chainAfter(trans.to)) if (j !== trans.from && j !== trans.to) layers.push({ s: deck.slides[j], hidden: initHidden.get(deck.slides[j].id) || EMPTY, z: 0, visible: false });
    if (isMorph) {
      morphs.push(
        <MorphLayer key={`m:${from.id}>${to.id}#${mver}`} from={from} to={to} deck={deck} running easingName={trans.easing ?? t.easing} startAt={trans.startAt}
          fromRoot={() => roots.current.get(from.id) || null} toRoot={() => roots.current.get(to.id) || null}
          fromHidden={trans.fromHidden} toHidden={trans.toHidden} onDone={endTransition}
          fromGifs={gifMaps.current.get(from.id) ?? null} toGifs={gifMaps.current.get(to.id) ?? null} />,
      );
    }
    if (to.passThrough) for (const [a, b] of morphsFrom(trans.to)) parkedMorph(a, b);
  } else if (!ended && slide) {
    layers.push({ s: slide, hidden: hiddenNow, z: 1, visible: true });
    if (nextSlide && nextSlide.id !== slide.id && (prefetched || trans)) {
      layers.push({ s: nextSlide, hidden: initHidden.get(nextSlide.id) || EMPTY, z: 0, visible: false });
      // Next up is an in-between slide: also have the slides it plays on to ready.
      if (nextSlide.passThrough && !returning) for (const j of chainAfter(nextIdx)) if (j !== slideIdx && deck.slides[j].id !== nextSlide.id && !layers.some((l) => l.s.id === deck.slides[j].id)) layers.push({ s: deck.slides[j], hidden: initHidden.get(deck.slides[j].id) || EMPTY, z: 0, visible: false });
    }
    if (armedNow && nextSlide) {
      morphs.push(
        <MorphLayer key={`m:${slide.id}>${nextSlide.id}#${mver}`} from={slide} to={nextSlide} deck={deck} running={false}
          fromRoot={() => roots.current.get(slide.id) || null} toRoot={() => roots.current.get(nextSlide.id) || null}
          fromHidden={baseState.hidden} toHidden={initHidden.get(nextSlide.id) || EMPTY} onDone={endTransition}
          fromGifs={gifMaps.current.get(slide.id) ?? null} toGifs={null} />,
      );
    }
    if (slide.passThrough) for (const [a, b] of morphsFrom(slideIdx)) parkedMorph(a, b);
    else if (chainStart >= 0) for (const [a, b] of morphsFrom(chainStart)) parkedMorph(a, b);
  }

  return (
    <div ref={rootRef} className={'player ' + (usePointer ? 'player-live ' : '') + (className || '')} onClick={onClick} onContextMenu={onContext}
      onPointerOver={onPointerOver} onPointerLeave={onPointerLeave} onPointerMove={onPointerMove}>
      <LiveProvider deck={deck} show={!preview} canEdit={usePointer && !preview}>
      <div className="player-stage" style={stageStyle}>
        {spec?.black && <div className="player-black" />}
        <div className="player-3d" style={spec?.perspective ? { perspective: W * 1.6 } : undefined}>
          {layers.map((l) => (
            <div key={l.s.id} ref={layerRef(l.s.id)} className={'player-layer' + (l.visible ? '' : ' player-prefetch')} style={{ zIndex: l.z }} aria-hidden={!l.visible}>
              <GifCtx.Provider value={gifMaps.current.get(l.s.id) ?? null}>
                <SlideView slide={l.s} theme={theme} width={W} height={H} mode="present" hiddenIds={l.hidden} slideNumber={slideNo(l.s)} />
              </GifCtx.Provider>
            </div>
          ))}
        </div>
        {morphs}
        {ended && <div className="player-end">End of slideshow. Click to exit.</div>}
      </div>
      </LiveProvider>
      {slide?.screenChart && !trans && !ended && !preview && <ScreenChart key={slide.id} deck={deck} slide={slide} meter={meter} />}
      {screen !== 'none' && <div className={'player-screen ' + screen} />}
      {children}
    </div>
  );
});

/** Layer keyframes for a zoom jump into (or back out of) an object's rectangle. */
function zoomFrames(z: ZoomSpec, W: number, H: number): ReturnType<typeof transitionSpec> {
  const r = z.rect;
  const s = Math.max(0.03, Math.min(1, Math.min(r.w / W, r.h / H)));
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const k = Math.min(10, 1 / s);
  const o = { transformOrigin: '0 0' };
  const small = { ...o, translate: `${cx - (W * s) / 2}px ${cy - (H * s) / 2}px`, scale: `${s}` };
  const full = { ...o, translate: '0px 0px', scale: '1' };
  const big = { ...o, translate: `${W / 2 - cx * k}px ${H / 2 - cy * k}px`, scale: `${k}` };
  const easing = 'cubic-bezier(0.65, 0, 0.25, 1)';
  if (!z.out) return {
    easing, black: true,
    out: [{ ...full, opacity: 1 }, { opacity: 1, offset: 0.3 }, { ...big, opacity: 0 }],
    in: [{ ...small, opacity: 0, borderRadius: '24px' }, { opacity: 1, offset: 0.35 }, { ...full, opacity: 1, borderRadius: '0px' }],
  };
  return {
    easing, black: true, inBelow: true,
    out: [{ ...full, opacity: 1, borderRadius: '0px' }, { opacity: 1, offset: 0.65 }, { ...small, opacity: 0, borderRadius: '24px' }],
    in: [{ ...big, opacity: 0 }, { opacity: 1, offset: 0.7 }, { ...full, opacity: 1 }],
  };
}

const MorphLayer = memo(function MorphLayer({ from, to, deck, running, fromRoot, toRoot, fromHidden, toHidden, onDone, fromGifs, toGifs, easingName, startAt }: {
  fromGifs: Map<string, string> | null; toGifs: Map<string, string> | null;
  from: Slide; to: Slide; deck: Deck; running: boolean; fromRoot: () => HTMLElement | null; toRoot: () => HTMLElement | null;
  fromHidden: Set<string>; toHidden: Set<string>; onDone: (endedAt?: number) => void; easingName?: string; startAt?: number;
}) {
  const t = to.transition;
  return (
    <div className="player-layer" style={{ zIndex: 5, visibility: running ? 'visible' : 'hidden' }}>
      <MorphStage from={from} to={to} theme={deck.theme} width={deck.width} height={deck.height}
        duration={t.duration} easingName={easingName ?? t.easing} mode={t.morphMode} startAt={startAt}
        fromRoot={fromRoot} toRoot={toRoot} fromHidden={fromHidden} toHidden={toHidden} fromGifs={fromGifs} toGifs={toGifs}
        running={running} onDone={onDone} />
    </div>
  );
});
