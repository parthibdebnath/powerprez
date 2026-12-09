import { memo, startTransition, useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { Plus, EyeOff, Sparkles, Blend, FastForward } from 'lucide-react';
import type { Slide, Theme } from '../model/types';
import { useEditor, setSlide } from '../store/editor';
import { SlideThumb } from '../render/SlideView';
import { openContextMenu, openMenu } from '../ui/Menu';
import { slideMenu, layoutSubmenu } from './menus';
import * as C from './commands';

const THUMB_W = 164;

// Thumbnails are mounted only near the viewport: a 500-slide deck keeps a few
// dozen live thumbnails instead of tens of thousands of DOM nodes.
let io: IntersectionObserver | null = null;
const ioCbs = new Map<Element, (v: boolean) => void>();
function observe(el: Element, root: Element | null, cb: (v: boolean) => void) {
  if (!io || (io.root !== root)) {
    io?.disconnect();
    io = new IntersectionObserver((entries) => entries.forEach((en) => ioCbs.get(en.target)?.(en.isIntersecting)), { root, rootMargin: '600px 0px' });
    ioCbs.forEach((_, k) => io!.observe(k));
  }
  ioCbs.set(el, cb);
  io.observe(el);
  return () => { ioCbs.delete(el); io?.unobserve(el); };
}

// Mount at most a couple of thumbnails per frame so fast scrolling never commits
// dozens of full slides in one frame (DOM commit is not interruptible).
const mountQueue: (() => void)[] = [];
let pumping = false;
function scheduleMount(fn: () => void) {
  mountQueue.push(fn);
  if (pumping) return;
  pumping = true;
  const pump = () => {
    for (let i = 0; i < 2 && mountQueue.length; i++) mountQueue.shift()!();
    if (mountQueue.length) requestAnimationFrame(pump); else pumping = false;
  };
  requestAnimationFrame(pump);
}

const LazyThumb = memo(function LazyThumb({ slide, theme, W, H }: { slide: Slide; theme: Theme; W: number; H: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    let alive = true;
    const off = observe(ref.current!, ref.current!.closest('.nav-list'), (v) => {
      if (v) scheduleMount(() => { if (alive) startTransition(() => setVis(true)); });
    });
    return () => { alive = false; off(); };
  }, []);
  return (
    <div ref={ref} style={{ width: THUMB_W, height: (H / W) * THUMB_W }}>
      {vis ? <SlideThumb slide={slide} theme={theme} width={W} height={H} boxWidth={THUMB_W} /> : <div style={{ width: '100%', height: '100%', background: theme.colors.bg }} />}
    </div>
  );
});

const Item = memo(function Item({ slide, index, theme, W, H, height, active, selected, onDown, dropBefore, dropAfter }: {
  slide: Slide; index: number; theme: Theme; W: number; H: number; height: number; active: boolean; selected: boolean;
  onDown: (e: React.PointerEvent, id: string) => void; dropBefore: boolean; dropAfter: boolean;
}) {
  const t = slide.transition.type;
  return (
    <div className={'nav-item' + (active ? ' active' : '') + (selected ? ' selected' : '') + (slide.hidden ? ' skipped' : '')}
      data-slide={slide.id}
      style={{ height }}
      onPointerDown={(e) => onDown(e, slide.id)}
      onContextMenu={(e) => { if (!useEditor.getState().slideSelection.includes(slide.id)) setSlide(slide.id); openContextMenu(e, slideMenu()); }}>
      {dropBefore && <div className="nav-drop before" />}
      <div className="nav-num">
        <span>{index + 1}</span>
        {t === 'morph' && <span className="nav-badge" title="Morph"><Blend size={10} strokeWidth={2.4} /></span>}
        {t !== 'none' && t !== 'morph' && <span className="nav-badge" title={'Transition: ' + t}><Sparkles size={10} strokeWidth={2.4} /></span>}
        {slide.passThrough && <span className="nav-badge" title="In-between slide (plays straight through)"><FastForward size={10} strokeWidth={2.4} /></span>}
        {slide.hidden && <span className="nav-badge" title="Skipped"><EyeOff size={10} strokeWidth={2.4} /></span>}
      </div>
      <div className="nav-thumb">
        <LazyThumb slide={slide} theme={theme} W={W} H={H} />
      </div>
      {dropAfter && <div className="nav-drop after" />}
    </div>
  );
});

export function Navigator() {
  const liveDeck = useEditor((s) => s.deck)!;
  // Thumbnails trail edits at low priority so typing / dragging never waits on them.
  const deck = useDeferredValue(liveDeck);
  const slideId = useEditor((s) => s.slideId);
  const slideSel = useEditor((s) => s.slideSelection);
  const listRef = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const drag = useRef<{ ids: string[]; startY: number; active: boolean } | null>(null);

  // ---- Windowing: only slides near the viewport are rendered (constant cost per edit). ----
  const ITEM_H = Math.round((deck.height / deck.width) * THUMB_W) + 10;
  const PAD_TOP = 10;
  const n = deck.slides.length;
  const [view, setView] = useState({ top: 0, h: 800 });
  useEffect(() => {
    const el = listRef.current!;
    let raf = 0;
    const read = () => { raf = 0; setView((v) => (v.top === el.scrollTop && v.h === el.clientHeight ? v : { top: el.scrollTop, h: el.clientHeight })); };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(read); };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => { el.removeEventListener('scroll', onScroll); ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  const start = Math.max(0, Math.floor((view.top - PAD_TOP) / ITEM_H) - 6);
  const end = Math.min(n, Math.ceil((view.top + view.h) / ITEM_H) + 6);

  // Keep the active slide visible
  useEffect(() => {
    const el = listRef.current;
    const i = liveDeck.slides.findIndex((x) => x.id === slideId);
    if (!el || i < 0) return;
    const top = PAD_TOP + i * ITEM_H, bottom = top + ITEM_H;
    if (top < el.scrollTop) el.scrollTop = top - 4;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight + 4;
  }, [slideId, ITEM_H]); // eslint-disable-line

  const onDownImpl = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    const st = useEditor.getState();
    const ids = deck.slides.map((s) => s.id);
    if (e.shiftKey) {
      const a = ids.indexOf(st.slideId), b = ids.indexOf(id);
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
      useEditor.setState({ slideSelection: range });
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const set = new Set(st.slideSelection);
      if (set.has(id) && set.size > 1) set.delete(id); else set.add(id);
      useEditor.setState({ slideSelection: ids.filter((x) => set.has(x)) });
      return;
    }
    const keepMulti = st.slideSelection.includes(id) && st.slideSelection.length > 1;
    if (!keepMulti) setSlide(id);
    else useEditor.setState({ slideId: id, selection: [], editingId: null, groupPath: [], cropId: null });
    drag.current = { ids: keepMulti ? st.slideSelection : [id], startY: e.clientY, active: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    listRef.current?.focus({ preventScroll: true });
  };

  const downRef = useRef(onDownImpl);
  downRef.current = onDownImpl;
  const onDown = useCallback((e: React.PointerEvent, id: string) => downRef.current(e, id), []);

  const indexAt = (y: number): number => {
    const el = listRef.current!;
    const rel = y - el.getBoundingClientRect().top + el.scrollTop - PAD_TOP;
    return Math.max(0, Math.min(n, Math.round(rel / ITEM_H)));
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.active && Math.abs(e.clientY - d.startY) < 5) return;
    d.active = true;
    setDrop(indexAt(e.clientY));
    // auto-scroll
    const r = listRef.current!.getBoundingClientRect();
    if (e.clientY < r.top + 30) listRef.current!.scrollTop -= 12;
    else if (e.clientY > r.bottom - 30) listRef.current!.scrollTop += 12;
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.active && drop != null) C.moveSlides(d.ids, drop);
    setDrop(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); C.deleteSlides(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.metaKey && !e.ctrlKey) {
      e.preventDefault(); e.stopPropagation();
      const i = deck.slides.findIndex((s) => s.id === slideId);
      const n = deck.slides[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (n) setSlide(n.id);
    }
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); C.addSlide(); }
  };

  const addBtn = useRef<HTMLButtonElement>(null);
  return (
    <aside className="navigator">
      <div ref={listRef} className="nav-list" tabIndex={0} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKeyDown}
        onContextMenu={(e) => { if (e.target === e.currentTarget) openContextMenu(e, [{ label: 'New Slide', action: () => C.addSlide() }, { label: 'Paste', action: () => C.pasteFromMenu() }]); }}>
        <div style={{ paddingTop: start * ITEM_H, paddingBottom: (n - end) * ITEM_H }}>
          {deck.slides.slice(start, end).map((s, k) => {
            const i = start + k;
            return (
              <Item key={s.id} slide={s} index={i} theme={deck.theme} W={deck.width} H={deck.height} height={ITEM_H}
                active={s.id === slideId} selected={slideSel.includes(s.id) && slideSel.length > 1}
                onDown={onDown} dropBefore={drop === i} dropAfter={drop === n && i === n - 1} />
            );
          })}
        </div>
      </div>
      <div className="nav-foot">
        <button ref={addBtn} className="btn plain nav-add" title="Add Slide" onClick={() => C.addSlide()}><Plus size={15} strokeWidth={2} /> Add Slide</button>
        <button className="btn plain icon" title="Choose Layout" onClick={() => { const r = addBtn.current!.getBoundingClientRect(); openMenu(layoutSubmenu(false), r.left, r.top - 8 - 26 * 10); }}>
          <svg width="9" height="6" viewBox="0 0 9 6"><path d="M1 1l3.5 3.5L8 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </aside>
  );
}
