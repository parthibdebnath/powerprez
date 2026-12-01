import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Deck, Slide } from '../model/types';
import { SlideView } from '../render/SlideView';
import { GifCtx } from '../render/ElementView';
import { preloadAnimated, playbackUrlSync } from '../render/animatedImages';
import type { SlideElement } from '../model/types';
import { MorphStage } from '../engine/MorphStage';
import { buildSteps, stateAfter, effectKeyframes, applyPersist, NO_PERSIST, type Step, type Persist } from '../engine/animations';
import { transitionSpec } from '../engine/transitions';
import { findDeep } from '../model/groupGeom';
import { isTyping, runTyping } from '../engine/typing';
import { isGenie, runGenie, prepareGenie } from '../engine/genie';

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

export interface PlayerControl {
  next(): void;
  prev(): void;
  goto(index: number, step?: number): void;
  getState(): PlayerState;
  setScreen(s: PlayerState['screen']): void;
}

interface Props {
  deck: Deck;
  startIndex?: number;
  onExit?: () => void;
  onState?: (s: PlayerState) => void;
  /** Keyboard + click navigation (false for mirrors driven externally). */
  interactive?: boolean;
  children?: ReactNode;
  /** Skip transitions + builds. */
  instant?: boolean;
  className?: string;
}

interface TransitionRun { from: number; to: number; fromHidden: Set<string>; key: number }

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

export const Player = forwardRef<PlayerControl, Props>(function Player({ deck, startIndex = 0, onExit, onState, interactive = true, children, instant, className }, ref) {
  const W = deck.width, H = deck.height, theme = deck.theme;
  const order = useMemo(() => deck.slides.map((s, i) => (s.hidden ? -1 : i)).filter((i) => i >= 0), [deck.slides]);
  const stepsBySlide = useMemo(() => new Map(deck.slides.map((s) => [s.id, buildSteps(s)])), [deck.slides]);
  // Stable "initial" hidden sets so layers don't re-render when roles change.
  const initHidden = useMemo(() => new Map(deck.slides.map((s) => [s.id, stateAfter(s, stepsBySlide.get(s.id) || [], 0).hidden])), [deck.slides, stepsBySlide]);

  const [pos, setPos] = useState(() => Math.max(0, order.indexOf(startIndex) >= 0 ? order.indexOf(startIndex) : 0));
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState<{ step: number; key: number } | null>(null);
  const [trans, setTrans] = useState<TransitionRun | null>(null);
  const [screen, setScreen] = useState<PlayerState['screen']>('none');
  const ended = pos >= order.length;

  const slideIdx = order[Math.min(pos, order.length - 1)] ?? 0;
  const slide: Slide | undefined = deck.slides[slideIdx];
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
  const keySeq = useRef(0);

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
    return stateAfter(slide, steps, step);
  }, [slide, steps, step, initHidden]);
  const hiddenNow = useMemo(() => {
    if (!playing || !slide) return baseState.hidden;
    const after = stateAfter(slide, steps, playing.step + 1);
    const h = new Set(after.hidden);
    for (const it of steps[playing.step].items) if (it.anim.kind === 'exit') h.delete(it.anim.elementId);
    return h;
  }, [playing, baseState, slide, steps]);

  const curRoot = () => (slide ? roots.current.get(slide.id) : undefined);

  // Apply persisted emphasis state (spin / grow / transparency / motion) when idle.
  useLayoutEffect(() => {
    const root = curRoot();
    if (!root || playing || trans) return;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((n) => applyPersist(n, baseState.persist.get(n.dataset.el!)));
  });

  // ---------- Step playback ----------
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const finishStep = useCallback(() => {
    const anims = runningAnims.current;
    runningAnims.current = [];
    const p = playingRef.current;
    if (p) setStep(p.step + 1);
    setPlaying(null);
    // Cancel after React commits the new hidden set / persist (next frame) to avoid a flash.
    requestAnimationFrame(() => anims.forEach((a) => a.cancel()));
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
      const base = persist.get(el.id) || NO_PERSIST;
      const spec = effectKeyframes(anim, el, W, H, base);
      if (spec.persist) persist.set(el.id, { ...base, ...spec.persist });
      applyPersist(node, base);
      if (isTyping(anim)) {
        const ta = runTyping(node, anim, base.opacity ?? el.opacity ?? 1, start, duration);
        if (ta) { anims.push(ta); continue; }
      }
      if (isGenie(anim)) {
        const ga = runGenie(node, anim, el, W, H, base.opacity ?? el.opacity ?? 1, start, duration);
        if (ga) { anims.push(ga); continue; }
      }
      anims.push(node.animate(spec.keyframes, {
        duration: Math.max(1, anim.duration), delay: start, fill: 'both', easing: spec.easing,
        iterations: Math.max(1, anim.repeat || 1),
      }));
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
  const startSlide = useCallback((newPos: number, withTransition: boolean, atEnd = false) => {
    if (newPos < 0) return;
    if (newPos >= order.length) { setTrans(null); setPos(order.length); setStep(0); return; }
    const toIdx = order[newPos];
    const to = deck.slides[toIdx];
    const toSteps = stepsBySlide.get(to.id) || [];
    const t = to.transition;
    if (withTransition && !instant && t.type !== 'none' && t.duration > 0 && pos < order.length && slide && slide.id !== to.id) {
      setTrans({ from: slideIdx, to: toIdx, fromHidden: baseState.hidden, key: ++keySeq.current });
    } else setTrans(null);
    setPos(newPos);
    setStep(atEnd ? toSteps.length : 0);
    setPlaying(null);
  }, [order, deck.slides, stepsBySlide, instant, pos, slide, slideIdx, baseState]);

  const endTransition = useCallback(() => setTrans(null), []);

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
    if (to.transition.type === 'morph') return;
    const spec = transitionSpec(to.transition.type, to.transition.direction, to.transition.easing);
    const opts: KeyframeAnimationOptions = { duration: to.transition.duration, easing: spec.easing, fill: 'both' };
    const list: Animation[] = [];
    const fromEl = roots.current.get(from.id), toEl = roots.current.get(to.id);
    if (spec.out && fromEl) list.push(fromEl.animate(spec.out, opts));
    if (spec.in && toEl) list.push(toEl.animate(spec.in, opts));
    runningAnims.current = list;
    let cancelled = false;
    Promise.all(list.map((a) => a.finished.catch(() => null))).then(() => { if (!cancelled) { runningAnims.current = []; setTrans(null); } });
    if (!list.length) setTrans(null);
    return () => { cancelled = true; list.forEach((a) => a.cancel()); };
  }, [trans]); // eslint-disable-line

  // ---------- Prefetch + morph arming (done in idle time, in separate tasks) ----------
  const nextPos = pos + 1 < order.length ? pos + 1 : deck.settings.loop ? 0 : -1;
  const nextSlide = nextPos >= 0 ? deck.slides[order[nextPos]] : null;
  const [prefetchFor, setPrefetchFor] = useState<string | null>(null);
  useEffect(() => {
    if (trans || !slide) return;
    return whenIdle(() => setPrefetchFor(slide.id));
  }, [slide?.id, trans]); // eslint-disable-line
  const prefetched = !!slide && prefetchFor === slide.id;
  const canArm = !instant && prefetched && !trans && !playing && !ended && !!slide && !!nextSlide && nextSlide.id !== slide.id &&
    step >= steps.length && nextSlide.transition.type === 'morph' && nextSlide.transition.duration > 0;
  const armKey = canArm ? `${slide!.id}>${nextSlide!.id}` : null;
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armKey) { setArmed(null); return; }
    // Build while idle so the click is instant.
    return whenIdle(() => setArmed(armKey));
  }, [armKey]);

  // ---------- Navigation ----------
  const next = useCallback(() => {
    if (screen !== 'none') { setScreen('none'); return; }
    if (trans) { skipRunning(); if (deck.slides[trans.to].transition.type === 'morph') setTrans(null); return; }
    if (playing) { skipRunning(); return; }
    if (ended) { onExit?.(); return; }
    if (step < steps.length) { setPlaying({ step, key: ++keySeq.current }); return; }
    if (pos + 1 >= order.length && deck.settings.loop) { startSlide(0, true); return; }
    startSlide(pos + 1, true);
  }, [screen, trans, playing, ended, step, steps.length, pos, order.length, deck, startSlide, skipRunning, onExit]);

  const prev = useCallback(() => {
    if (screen !== 'none') { setScreen('none'); return; }
    if (trans) { skipRunning(); setTrans(null); return; }
    if (playing) { skipRunning(); return; }
    if (ended) { let p = order.length - 1; while (p > 0 && deck.slides[order[p]].passThrough) p--; startSlide(p, false, true); return; }
    const firstClick = steps[0]?.auto ? 1 : 0;
    if (step > firstClick && !slide?.passThrough) { setStep(step - 1); return; }
    let p = pos - 1;
    while (p > 0 && deck.slides[order[p]].passThrough) p--; // in-between slides aren't stops
    if (p >= 0) startSlide(p, false, true);
  }, [screen, trans, playing, ended, steps, step, pos, order, deck.slides, slide, startSlide, skipRunning]);

  const goto = useCallback((index: number, st = 0) => {
    const p = order.indexOf(index);
    if (p < 0) return;
    setTrans(null); setPlaying(null);
    setPos(p);
    setStep(Math.min(st, (stepsBySlide.get(deck.slides[index].id) || []).length));
  }, [order, stepsBySlide, deck.slides]);

  const stateObj: PlayerState = { index: slideIdx, step, steps: steps.length, total: deck.slides.length, slideId: slide?.id ?? '', ended, screen };
  const stateRef = useRef(stateObj);
  stateRef.current = stateObj;
  useImperativeHandle(ref, () => ({ next, prev, goto, getState: () => stateRef.current, setScreen }), [next, prev, goto]);
  useEffect(() => { onState?.(stateObj); }, [slideIdx, step, ended, screen, steps.length]); // eslint-disable-line

  // ---------- Auto advance ----------
  useEffect(() => {
    if (!slide || trans || playing || ended || step < steps.length) return;
    const ms = slide.passThrough ? (slide.advanceAfter ?? 0) : slide.advanceAfter;
    if (ms == null || ms < 0) return;
    // In-between slides hand off immediately: wait only until the next slide (or its Morph)
    // is pre-built, so the hand-off is as smooth as a click.
    if (slide.passThrough && nextSlide && (!prefetched || (canArm && armed !== armKey))) return;
    const t = setTimeout(() => next(), ms);
    return () => clearTimeout(t);
  }, [slide, trans, playing, ended, step, steps.length, next, prefetched, canArm, armed, armKey, nextSlide]);

  // ---------- Keyboard ----------
  const typed = useRef('');
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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
  const onClick = (e: React.MouseEvent) => {
    if (!interactive) return;
    const t = e.target as HTMLElement;
    if (t.closest('video, audio, iframe, a, .player-controls')) return;
    let host = t.closest<HTMLElement>('[data-el]');
    // innermost object with a link wins; otherwise its enclosing group's link
    while (host && slide && !findDeep(slide.elements, host.dataset.el!)?.link) host = host.parentElement?.closest<HTMLElement>('[data-el]') ?? null;
    if (host && slide) {
      const el = findDeep(slide.elements, host.dataset.el!);
      const l = el?.link;
      if (l) {
        if (l.kind === 'url') { window.open(l.url, '_blank', 'noopener'); return; }
        if (l.kind === 'slide') { const i = deck.slides.findIndex((s) => s.id === l.slideId); if (i >= 0) goto(i); return; }
        if (l.kind === 'next') return next();
        if (l.kind === 'prev') return prev();
        if (l.kind === 'first') return goto(order[0]);
        if (l.kind === 'last') return goto(order[order.length - 1]);
        if (l.kind === 'end') return onExit?.();
      }
    }
    next();
  };
  const onContext = (e: React.MouseEvent) => { if (interactive) { e.preventDefault(); prev(); } };

  // ---------- Render ----------
  const stageStyle: React.CSSProperties = {
    position: 'absolute', left: '50%', top: '50%', width: W, height: H,
    transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: '50% 50%',
  };
  const slideNo = (s: Slide) => (deck.settings.showSlideNumbers ? deck.slides.indexOf(s) + 1 : undefined);

  type L = { s: Slide; hidden: Set<string>; z: number; visible: boolean };
  const layers: L[] = [];
  let morph: ReactNode = null;
  let spec: ReturnType<typeof transitionSpec> | null = null;
  if (!ended && trans) {
    const from = deck.slides[trans.from], to = deck.slides[trans.to];
    const t = to.transition;
    spec = t.type === 'morph' ? null : transitionSpec(t.type, t.direction, t.easing);
    layers.push({ s: from, hidden: trans.fromHidden, z: spec?.inBelow ? 2 : 1, visible: true });
    layers.push({ s: to, hidden: initHidden.get(to.id) || EMPTY, z: spec?.inBelow ? 1 : 2, visible: t.type !== 'morph' });
    if (t.type === 'morph') {
      morph = (
        <MorphLayer key={`m:${from.id}>${to.id}`} from={from} to={to} deck={deck} running
          fromRoot={() => roots.current.get(from.id) || null} toRoot={() => roots.current.get(to.id) || null}
          fromHidden={trans.fromHidden} toHidden={initHidden.get(to.id) || EMPTY} onDone={endTransition}
          fromGifs={gifMaps.current.get(from.id) ?? null} toGifs={gifMaps.current.get(to.id) ?? null} />
      );
    }
  } else if (!ended && slide) {
    layers.push({ s: slide, hidden: hiddenNow, z: 1, visible: true });
    if (nextSlide && nextSlide.id !== slide.id && (prefetched || trans)) layers.push({ s: nextSlide, hidden: initHidden.get(nextSlide.id) || EMPTY, z: 0, visible: false });
    if (armed && armed === armKey && nextSlide) {
      morph = (
        <MorphLayer key={`m:${slide.id}>${nextSlide.id}`} from={slide} to={nextSlide} deck={deck} running={false}
          fromRoot={() => roots.current.get(slide.id) || null} toRoot={() => roots.current.get(nextSlide.id) || null}
          fromHidden={baseState.hidden} toHidden={initHidden.get(nextSlide.id) || EMPTY} onDone={endTransition}
          fromGifs={gifMaps.current.get(slide.id) ?? null} toGifs={null} />
      );
    }
  }

  return (
    <div ref={rootRef} className={'player ' + (className || '')} onClick={onClick} onContextMenu={onContext}>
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
        {morph}
        {ended && <div className="player-end">End of slideshow. Click to exit.</div>}
      </div>
      {screen !== 'none' && <div className={'player-screen ' + screen} />}
      {children}
    </div>
  );
});

const MorphLayer = memo(function MorphLayer({ from, to, deck, running, fromRoot, toRoot, fromHidden, toHidden, onDone, fromGifs, toGifs }: {
  fromGifs: Map<string, string> | null; toGifs: Map<string, string> | null;
  from: Slide; to: Slide; deck: Deck; running: boolean; fromRoot: () => HTMLElement | null; toRoot: () => HTMLElement | null;
  fromHidden: Set<string>; toHidden: Set<string>; onDone: () => void;
}) {
  const t = to.transition;
  return (
    <div className="player-layer" style={{ zIndex: 5, visibility: running ? 'visible' : 'hidden' }}>
      <MorphStage from={from} to={to} theme={deck.theme} width={deck.width} height={deck.height}
        duration={t.duration} easingName={t.easing} mode={t.morphMode}
        fromRoot={fromRoot} toRoot={toRoot} fromHidden={fromHidden} toHidden={toHidden} fromGifs={fromGifs} toGifs={toGifs}
        running={running} onDone={onDone} />
    </div>
  );
});
