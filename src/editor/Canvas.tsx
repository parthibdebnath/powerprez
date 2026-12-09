import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SlideElement, LineElement, ImageElement } from '../model/types';
import {
  useEditor, beginGesture, endGesture, updateElements, select, findSlide, update, activeContainer, enterGroup,
} from '../store/editor';
import { worldify, setWorldBox, findDeep, pathTo, fitGroup, bakeScale, worldBox, type RB } from '../model/groupGeom';
import { SlideView } from '../render/SlideView';
import { textInset } from '../model/shapes';
import { ElementView, TableView, elementBoxStyle, EditingTextCtx } from '../render/ElementView';
import { TextEditor, setPendingCaret } from './TextEditor';
import { fieldBody, sliderMinWidth, sliderOf } from '../engine/slider';
import { TableCellEditor } from './TableCellEditor';
import { resizeBox, snapTargets, snapMove, guidesFor, snapValue, HANDLE_DIR, type Handle, type Guide, type RBox } from './geometry';
import { aabb, unionBox, boxesIntersect, rotatePt, clamp, type Box, type Pt } from '../model/util';
import { insertImageFiles, duplicateSelection } from './commands';
import { Overlay } from './Overlay';
import { CropOverlay } from './CropOverlay';
import { openContextMenu } from '../ui/Menu';
import { elementMenu, canvasMenu } from './menus';
import { useUI, GRID } from '../store/ui';
import { ownTextBlock } from '../render/ownText';

const PAD = 56; // canvas margin around the slide (screen px)

type Op =
  | { kind: 'move'; start: Pt; orig: Map<string, RBox>; ids: string[]; started: boolean; dup: boolean; pointerId: number }
  | { kind: 'resize'; handle: Handle; start: Pt; orig: Map<string, RBox>; ids: string[]; box: RBox; started: boolean }
  | { kind: 'rotate'; center: Pt; startAngle: number; orig: Map<string, RBox>; ids: string[]; groupCenter: boolean }
  | { kind: 'line'; id: string; end: 1 | 2; orig: LineElement }
  | { kind: 'marquee'; start: Pt; additive: string[] }
  | { kind: 'adj'; id: string; start: Pt; orig: number; axis: 'x' | 'y'; scale: number };

export interface DragInfo { text: string; x: number; y: number }

/** Editor-only: let objects extend past the slide edge instead of being cut off. */
const UNCLIPPED = { overflow: 'visible', contain: 'layout style' } as const;

/** Text body whose box follows its text (Resize Box to Fit Text / Fit Box Tightly Around Text). */
function fitBody(e: SlideElement) {
  const t = e.type === 'text' ? e.text : e.type === 'shape' ? e.text : null;
  return t && (t.autofit === 'resize' || t.autofit === 'hug') ? t : null;
}

export function Canvas() {
  const deck = useEditor((s) => s.deck)!;
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const selection = useEditor((s) => s.selection);
  const editingId = useEditor((s) => s.editingId);
  const cropId = useEditor((s) => s.cropId);
  const groupPath = useEditor((s) => s.groupPath);
  const zoom = useEditor((s) => s.zoom);
  const showGrid = useUI((s) => s.grid);
  const snapGrid = useUI((s) => s.snapGrid);
  const offSlide = useUI((s) => s.offSlide);
  const W = deck.width, H = deck.height;

  const scrollRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 800, h: 600 });
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [info, setInfo] = useState<DragInfo | null>(null);
  const [dropHint, setDropHint] = useState(false);
  const op = useRef<Op | null>(null);
  const raf = useRef(0);

  // ---------- Fit / zoom ----------
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setView({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const fitScale = Math.max(0.05, Math.min((view.w - PAD * 2) / W, (view.h - PAD * 2) / H));
  const scale = zoom === 'fit' ? fitScale : zoom;
  useEffect(() => { useEditor.setState({ scale }); }, [scale]);
  // Room for objects parked off the slide (kept symmetric so the slide stays centred), capped at one slide each way.
  const offSlideExt = useMemo(() => {
    if (!offSlide || !slide) return { x: 0, y: 0 };
    let x = 0, y = 0;
    for (const e of slide.elements) {
      const b = aabb({ x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot || 0 } as Box);
      x = Math.max(x, -b.x, b.x + b.w - W);
      y = Math.max(y, -b.y, b.y + b.h - H);
    }
    return { x: Math.min(x, W), y: Math.min(y, H) };
  }, [offSlide, slide, W, H]);
  const innerW = Math.max(view.w, (W + offSlideExt.x * 2) * scale + PAD * 2), innerH = Math.max(view.h, (H + offSlideExt.y * 2) * scale + PAD * 2);
  // Whole pixels: a fractional offset left a hairline of the backing showing at the slide's right edge.
  const left = Math.round((innerW - W * scale) / 2), top = Math.round((innerH - H * scale) / 2);

  // When the room for off-slide objects changes (at the same zoom), scroll by the same amount so the
  // slide stays put on screen; on first layout this centres the slide in the view.
  const extPrev = useRef<{ x: number; y: number; scale: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const p = extPrev.current;
    extPrev.current = { ...offSlideExt, scale, w: view.w, h: view.h };
    if (!el || (p && (p.scale !== scale || p.w !== view.w || p.h !== view.h))) return;
    const dx = Math.round(((offSlideExt.x - (p?.x ?? 0)) * scale)), dy = Math.round(((offSlideExt.y - (p?.y ?? 0)) * scale));
    if (dx) el.scrollLeft += dx;
    if (dy) el.scrollTop += dy;
  }, [offSlideExt, scale, view.w, view.h]);

  // Ctrl/⌘ + wheel / pinch zoom around the cursor
  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const s0 = useEditor.getState().scale;
      const s1 = clamp(s0 * Math.exp(-e.deltaY * 0.01), 0.1, 4);
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left + el.scrollLeft, my = e.clientY - r.top + el.scrollTop;
      useEditor.setState({ zoom: s1 });
      requestAnimationFrame(() => {
        el.scrollLeft = mx * (s1 / s0) - (e.clientX - r.left);
        el.scrollTop = my * (s1 / s0) - (e.clientY - r.top);
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---------- Coordinates ----------
  const toSlide = useCallback((cx: number, cy: number): Pt => {
    const r = slideRef.current!.getBoundingClientRect();
    return { x: (cx - r.left) / scale, y: (cy - r.top) / scale };
  }, [scale]);

  const slideEls = slide?.elements ?? [];
  // The objects being edited: the slide's, or the entered group's children — expressed
  // in slide coordinates so every tool (overlay, drag, resize, rotate, snap) is depth-agnostic.
  const container = useMemo(() => activeContainer(slideEls, groupPath), [slideEls, groupPath]);
  const elements = useMemo(() => (groupPath.length ? container.map((e) => worldify(slideEls, e)) : container), [container, slideEls, groupPath.length]);
  const elById = useMemo(() => new Map(elements.map((e) => [e.id, e])), [elements]);
  const snapEls = useMemo(() => (groupPath.length ? [...slideEls.filter((e) => e.id !== groupPath[0]), ...elements] : elements), [slideEls, elements, groupPath]);
  const groupOutline = useMemo(() => (groupPath.length ? worldBox(slideEls, groupPath[groupPath.length - 1]) : null), [slideEls, groupPath]);

  /** Write slide-space boxes back to elements at any group depth. */
  const applyBoxes = (boxes: Map<string, RB>, extra?: (el: SlideElement) => void) => {
    const sid = useEditor.getState().slideId;
    update((d) => {
      const sl = findSlide(d, sid);
      if (!sl) return;
      boxes.forEach((b, id) => {
        setWorldBox(sl.elements as SlideElement[], id, b);
        if (extra) { const el = findDeep(sl.elements as SlideElement[], id); if (el) extra(el); }
      });
    });
  };

  /** Resolve a DOM target to the object the user means at the current editing depth. */
  const resolveHit = (t: Element | null): { id: string | null; outside: boolean } => {
    const chain: string[] = [];
    let n = t?.closest<HTMLElement>('[data-el]') ?? null;
    while (n && stageRef.current?.contains(n)) { chain.push(n.dataset.el!); n = n.parentElement?.closest<HTMLElement>('[data-el]') ?? null; }
    if (!chain.length) return { id: null, outside: false };
    if (!groupPath.length) return { id: chain[chain.length - 1], outside: false };
    const gid = groupPath[groupPath.length - 1];
    const i = chain.indexOf(gid);
    if (i > 0) return { id: chain[i - 1], outside: false };
    if (i === 0) return { id: null, outside: false };
    return { id: chain[chain.length - 1], outside: true };
  };

  // ---------- Auto-height text boxes ----------
  // Only re-measure when something that affects text height changed (not on moves).
  const textSig = useMemo(() => {
    if (!slide) return '';
    let sig = editingId || '';
    const walk = (els: SlideElement[]) => { for (const e of els) { const t = fitBody(e); if (t) sig += `|${e.id}:${t.autofit}:${e.w}:${e.h}:${sliderOf(e.input) ? 's' : ''}`; else if (e.type === 'group') walk(e.children); } };
    walk(slide.elements);
    return sig;
  }, [slide, editingId]);
  const textBodies = useMemo(() => {
    const out: unknown[] = [];
    const walk = (els: SlideElement[]) => { for (const e of els) { if (e.type === 'text') out.push(e.text); else if (e.type === 'shape' && e.text) out.push(e.text); else if (e.type === 'group') walk(e.children); } };
    if (slide) walk(slide.elements);
    return out;
  }, [slide]);
  const lastBodies = useRef<unknown[] | undefined>(undefined);
  const bodiesChanged = !lastBodies.current || !textBodies || lastBodies.current.length !== textBodies.length || textBodies.some((b, i) => b !== lastBodies.current![i]);
  if (bodiesChanged) lastBodies.current = textBodies;
  const bodiesVersion = useRef(0);
  if (bodiesChanged) bodiesVersion.current++;
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !slide) return;
    const measure = () => {
      const fixes: [string, { x: number; w: number; h: number }][] = [];
      const all: SlideElement[] = [];
      const walk = (els: SlideElement[]) => { for (const e of els) { all.push(e); if (e.type === 'group') walk(e.children); } };
      walk(slide.elements);
      for (const e of all) {
        const t = fitBody(e);
        if (!t) continue;
        const host = ownTextBlock(stage.querySelector(`[data-el="${CSS.escape(e.id)}"]`)) ||
          (editingId === e.id ? stage.querySelector<HTMLElement>('.text-editor-host .tb') : null);
        const node = editingId === e.id ? stage.querySelector<HTMLElement>('.text-editor-host .tb') : host;
        if (!node) continue;
        // a shape's text sits in an inset area (e.g. inside an oval): size the shape so that area fits
        const [it, ir, ib, il] = e.type === 'shape' ? textInset(e.shape) : [0, 0, 0, 0];
        const [pt, pr, pb, pl] = fieldBody(e)!.padding; // with room for a slider
        const hh = Math.ceil((node.offsetHeight + pt + pb) / Math.max(0.2, 1 - it - ib));
        let w = e.w, x = e.x;
        if (t.autofit === 'hug') {
          w = Math.max(sliderOf(e.input) ? sliderMinWidth(t) : 8, Math.ceil((node.offsetWidth + pl + pr) / Math.max(0.2, 1 - il - ir)));
          // keep the side the text is aligned to where it was
          const a = t.style.align;
          x = a === 'center' ? e.x + (e.w - w) / 2 : a === 'right' ? e.x + e.w - w : e.x;
        }
        if (Math.abs(hh - e.h) > 0.5 || Math.abs(w - e.w) > 0.5) fixes.push([e.id, { x, w, h: hh }]);
      }
      if (fixes.length) {
        const st = useEditor.getState();
        update((d) => {
          const s = findSlide(d, st.slideId);
          if (!s) return;
          for (const [id, f] of fixes) {
            const els = s.elements as SlideElement[];
            const el = findDeep(els, id);
            if (!el) continue;
            el.h = f.h; el.w = f.w; el.x = f.x;
            const chain = pathTo(els, id) || [];
            for (let i = chain.length - 1; i >= 0; i--) fitGroup(chain[i]); // keep enclosing groups tight
          }
        }, { history: false });
      }
    };
    measure();
    const ro = new ResizeObserver(() => measure());
    stage.querySelectorAll('.tb').forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  }, [textSig, bodiesVersion.current, slide?.id]); // eslint-disable-line

  // ---------- Pointer handling ----------

  const selectedEls = useMemo(() => selection.map((id) => elById.get(id)).filter(Boolean) as SlideElement[], [selection, elById]);

  const nextMove = useRef<(() => void) | null>(null);
  const flush = (fn: () => void) => {
    cancelAnimationFrame(raf.current);
    nextMove.current = fn;
    raf.current = requestAnimationFrame(() => { nextMove.current = null; fn(); });
  };

  const lastDown = useRef<{ t: number; x: number; y: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('.handle, .rot-handle, .adj-handle, .line-handle, .crop-ui')) return;
    // Our own double-click detection: native dblclick is unreliable with pointer capture.
    const now = performance.now();
    const ld = lastDown.current;
    if (ld && now - ld.t < 450 && Math.hypot(e.clientX - ld.x, e.clientY - ld.y) < 6) {
      lastDown.current = null;
      e.preventDefault(); // keep focus in the editor we're about to open
      onDoubleClick(e);
      return;
    }
    lastDown.current = { t: now, x: e.clientX, y: e.clientY };
    const st = useEditor.getState();
    if (st.editingId) useEditor.setState({ editingId: null });
    if (st.cropId) useEditor.setState({ cropId: null });
    (document.activeElement as HTMLElement | null)?.blur?.();
    const p = toSlide(e.clientX, e.clientY);
    const res = resolveHit(t);
    let hit = res.id ? elById.get(res.id) ?? null : null;
    if (res.outside) {
      // Clicked outside the group being edited: leave group editing and select normally.
      useEditor.setState({ groupPath: [] });
      hit = res.id ? (slideEls.find((x) => x.id === res.id) ?? null) : null;
    }
    const byId = res.outside ? new Map(slideEls.map((x) => [x.id, x])) : elById;
    // Allow clicking through to an element under the selection box
    const multi = e.shiftKey || e.metaKey || e.ctrlKey;
    if (hit) {
      let sel = st.selection;
      if (multi) sel = sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id];
      else if (!sel.includes(hit.id)) sel = [hit.id];
      select(sel);
      const ids = sel.filter((id) => { const el = byId.get(id); return el && !el.locked; });
      if (!ids.length || (multi && !sel.includes(hit.id))) return;
      const orig = new Map(ids.map((id) => { const el = byId.get(id)!; return [id, { x: el.x, y: el.y, w: el.w, h: el.h, rot: el.rot }]; }));
      op.current = { kind: 'move', start: p, orig, ids, started: false, dup: e.altKey, pointerId: e.pointerId };
    } else {
      if (!multi) select([]);
      // empty canvas click while inside a group leaves the group
      if (!multi && !res.id && groupPath.length && !res.outside) {
        const gb = groupOutline;
        const inside = gb && p.x >= gb.x && p.y >= gb.y && p.x <= gb.x + gb.w && p.y <= gb.y + gb.h && !gb.rot;
        if (!inside) useEditor.setState({ groupPath: [] });
      }
      op.current = { kind: 'marquee', start: p, additive: multi ? st.selection : [] };
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const startHandle = (kind: 'resize' | 'rotate' | 'line1' | 'line2' | 'adj', e: React.PointerEvent, handle?: Handle) => {
    e.stopPropagation();
    e.preventDefault();
    const p = toSlide(e.clientX, e.clientY);
    const els = selectedEls.filter((x) => !x.locked);
    if (!els.length) return;
    const orig = new Map(els.map((el) => [el.id, { x: el.x, y: el.y, w: el.w, h: el.h, rot: el.rot }]));
    if (kind === 'resize') {
      const box: RBox = els.length === 1 ? { ...orig.get(els[0].id)! } : { ...unionBox(els)!, rot: 0 };
      op.current = { kind: 'resize', handle: handle!, start: p, orig, ids: els.map((x) => x.id), box, started: false };
    } else if (kind === 'rotate') {
      const b = els.length === 1 ? els[0] : unionBox(els)!;
      const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      op.current = { kind: 'rotate', center: c, startAngle: Math.atan2(p.y - c.y, p.x - c.x), orig, ids: els.map((x) => x.id), groupCenter: els.length > 1 };
      beginGesture();
    } else if (kind === 'line1' || kind === 'line2') {
      op.current = { kind: 'line', id: els[0].id, end: kind === 'line1' ? 1 : 2, orig: els[0] as LineElement };
      beginGesture();
    } else if (kind === 'adj') {
      const el = els[0];
      if (el.type !== 'shape') return;
      op.current = { kind: 'adj', id: el.id, start: p, orig: el.adj, axis: 'x', scale: Math.min(el.w, el.h) };
      beginGesture();
    }
    scrollRef.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const o = op.current;
    if (!o) return;
    const p = toSlide(e.clientX, e.clientY);
    const noSnap = e.metaKey || e.ctrlKey;
    const thr = 6 / scale;
    const shift = e.shiftKey, alt = e.altKey;
    const cx = e.clientX, cy = e.clientY;

    if (o.kind === 'move') {
      let dx = p.x - o.start.x, dy = p.y - o.start.y;
      if (!o.started) {
        if (Math.hypot(dx * scale, dy * scale) < 3) return;
        o.started = true;
        beginGesture();
        if (o.dup) {
          duplicateSelection(0);
          const ns = useEditor.getState().selection;
          const st = useEditor.getState();
          const sl = findSlide(st.deck!, st.slideId)!;
          o.ids = ns;
          o.orig = new Map(ns.map((id) => [id, worldBox(sl.elements, id)!] as [string, RB]).filter(([, b]) => !!b));
        }
      }
      if (shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      flush(() => {
        const exclude = new Set(o.ids);
        const moved = [...o.orig.values()].map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
        const u = unionBox(moved)!;
        let sdx = 0, sdy = 0, gs: Guide[] = [];
        if (!noSnap) {
          const tg = snapTargets(snapEls, exclude, W, H);
          const r = snapMove(u, tg, thr);
          sdx = shift && dx === 0 ? 0 : r.dx; sdy = shift && dy === 0 ? 0 : r.dy;
          gs = guidesFor({ ...u, x: u.x + sdx, y: u.y + sdy }, tg, 0.5);
          if (snapGrid) {
            if (!r.dx) sdx = Math.round(u.x / GRID) * GRID - u.x;
            if (!r.dy) sdy = Math.round(u.y / GRID) * GRID - u.y;
          }
        }
        const boxes = new Map<string, RB>();
        o.orig.forEach((b, id) => boxes.set(id, { ...b, x: Math.round((b.x + dx + sdx) * 10) / 10, y: Math.round((b.y + dy + sdy) * 10) / 10 }));
        applyBoxes(boxes);
        setGuides(gs);
        setInfo({ text: `x ${Math.round(u.x + sdx)}  y ${Math.round(u.y + sdy)}`, x: cx, y: cy });
      });
    } else if (o.kind === 'resize') {
      if (!o.started) { o.started = true; beginGesture(); }
      flush(() => {
        const single = o.ids.length === 1 ? elById.get(o.ids[0]) : null;
        const keep = shift !== (single?.type === 'image' && o.handle.length === 2) || (single?.type === 'group' && !shift && o.handle.length === 2);
        let nb = resizeBox(o.box, o.handle, p, { keepAspect: keep, fromCenter: alt, min: 4 });
        let gs: Guide[] = [];
        // Snap moving edges for unrotated boxes
        if (!noSnap && !o.box.rot && !keep) {
          const tg = snapTargets(snapEls, new Set(o.ids), W, H);
          const [hx, hy] = HANDLE_DIR[o.handle];
          if (hx) {
            const edge = hx > 0 ? nb.x + nb.w : nb.x;
            const s = snapValue(edge, tg.xs, thr);
            if (s != null) { if (hx > 0) nb.w = s - nb.x; else { nb.w += nb.x - s; nb.x = s; } }
          }
          if (hy) {
            const edge = hy > 0 ? nb.y + nb.h : nb.y;
            const s = snapValue(edge, tg.ys, thr);
            if (s != null) { if (hy > 0) nb.h = s - nb.y; else { nb.h += nb.y - s; nb.y = s; } }
          }
          gs = guidesFor(nb, tg, 0.5);
        }
        nb = { ...nb, w: Math.max(4, nb.w), h: Math.max(4, nb.h) };
        const ob = o.box;
        const sx = ob.w ? nb.w / ob.w : 1, sy = ob.h ? nb.h / ob.h : 1; // a row of lines has no height
        const boxes = new Map<string, RB>();
        o.orig.forEach((b, id) => {
          if (o.ids.length === 1) boxes.set(id, { ...nb, rot: b.rot });
          else {
            const w = b.w * sx, h = b.h * sy;
            const ccx = nb.x + (b.x + b.w / 2 - ob.x) * sx, ccy = nb.y + (b.y + b.h / 2 - ob.y) * sy;
            boxes.set(id, { x: ccx - w / 2, y: ccy - h / 2, w, h, rot: b.rot });
          }
        });
        const vertical = HANDLE_DIR[o.handle][1] !== 0;
        applyBoxes(boxes, (el) => {
          const t = el.type === 'text' ? el.text : el.type === 'shape' ? el.text : null;
          if (!t) return;
          // dragging a size takes over: height → no autofit; width of a hugging box → wrap at that width
          if (t.autofit === 'resize' && vertical) t.autofit = 'none';
          if (t.autofit === 'hug') t.autofit = vertical ? 'none' : 'resize';
        });
        setGuides(gs);
        setInfo({ text: `w ${Math.round(nb.w)}  h ${Math.round(nb.h)}`, x: cx, y: cy });
      });
    } else if (o.kind === 'rotate') {
      flush(() => {
        const a = Math.atan2(p.y - o.center.y, p.x - o.center.x);
        let d = ((a - o.startAngle) * 180) / Math.PI;
        const single = o.ids.length === 1 ? o.orig.get(o.ids[0])! : null;
        if (single) {
          let r = single.rot + d;
          if (shift) r = Math.round(r / 15) * 15;
          else { const near = Math.round(r / 90) * 90; if (Math.abs(r - near) < 3) r = near; }
          d = r - single.rot;
        } else if (shift) d = Math.round(d / 15) * 15;
        const boxes = new Map<string, RB>();
        o.orig.forEach((b, id) => {
          const rot = Math.round((((b.rot + d) % 360) + 360) % 360 * 10) / 10;
          if (o.groupCenter) {
            const c1 = rotatePt({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, o.center, d);
            boxes.set(id, { x: c1.x - b.w / 2, y: c1.y - b.h / 2, w: b.w, h: b.h, rot });
          } else boxes.set(id, { ...b, rot });
        });
        applyBoxes(boxes);
        const r0 = single ? (((single.rot + d) % 360) + 360) % 360 : d;
        setInfo({ text: `${Math.round(r0)}°`, x: cx, y: cy });
      });
    } else if (o.kind === 'line') {
      flush(() => {
        const L = o.orig;
        const A = { x: L.x + L.x1 * L.w, y: L.y + L.y1 * L.h };
        const B = { x: L.x + L.x2 * L.w, y: L.y + L.y2 * L.h };
        let q = { ...p };
        const fixed = o.end === 1 ? B : A;
        if (shift) {
          const ang = Math.atan2(q.y - fixed.y, q.x - fixed.x);
          const sn = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(q.x - fixed.x, q.y - fixed.y);
          q = { x: fixed.x + Math.cos(sn) * len, y: fixed.y + Math.sin(sn) * len };
        } else if (!noSnap) {
          const tg = snapTargets(snapEls, new Set([L.id]), W, H);
          const sx2 = snapValue(q.x, tg.xs, thr), sy2 = snapValue(q.y, tg.ys, thr);
          if (sx2 != null) q.x = sx2;
          if (sy2 != null) q.y = sy2;
        }
        const P1 = o.end === 1 ? q : A, P2 = o.end === 2 ? q : B;
        const x = Math.min(P1.x, P2.x), y = Math.min(P1.y, P2.y), w = Math.abs(P1.x - P2.x), h = Math.abs(P1.y - P2.y);
        applyBoxes(new Map([[L.id, { x, y, w, h, rot: 0 }]]), (el) => {
          if (el.type !== 'line') return;
          el.x1 = w ? (P1.x - x) / w : 0.5; el.y1 = h ? (P1.y - y) / h : 0.5;
          el.x2 = w ? (P2.x - x) / w : 0.5; el.y2 = h ? (P2.y - y) / h : 0.5;
        });
        setInfo({ text: `${Math.round(Math.hypot(w, h))} pt  ${Math.round((Math.atan2(P2.y - P1.y, P2.x - P1.x) * 180) / Math.PI)}°`, x: cx, y: cy });
      });
    } else if (o.kind === 'adj') {
      flush(() => {
        const el = elById.get(o.id);
        if (!el || el.type !== 'shape') return;
        const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
        const q = rotatePt(p, c, -el.rot);
        const s = rotatePt(o.start, c, -el.rot);
        const d = (q.x - s.x) / Math.max(1, el.w);
        updateElements([o.id], (x) => { if (x.type === 'shape') x.adj = clamp(o.orig + d * (x.shape === 'roundRect' ? 1 : 1), 0, 1); });
      });
    } else if (o.kind === 'marquee') {
      flush(() => {
        const b = { x: Math.min(o.start.x, p.x), y: Math.min(o.start.y, p.y), w: Math.abs(p.x - o.start.x), h: Math.abs(p.y - o.start.y) };
        setMarquee(b);
        if (b.w * scale < 3 && b.h * scale < 3) return;
        const ids = elements.filter((el) => !el.locked && !el.hidden && boxesIntersect(aabb(el), b)).map((el) => el.id);
        const set = new Set([...o.additive, ...ids]);
        const cur = useEditor.getState().selection;
        if (cur.length !== set.size || cur.some((x) => !set.has(x))) useEditor.setState({ selection: [...set] });
      });
    }
  };

  const onPointerUp = () => {
    const o = op.current;
    op.current = null;
    cancelAnimationFrame(raf.current);
    // the last movement may still be waiting for its frame
    const last = nextMove.current;
    nextMove.current = null;
    if (o) last?.();
    setGuides([]); setMarquee(null); setInfo(null);
    if (!o) return;
    if (o.kind === 'resize' && o.started) {
      // Bake group scaling into children so text never stays stretched.
      const st = useEditor.getState();
      const sl = findSlide(st.deck!, st.slideId)!;
      const groups = o.ids.map((id) => findDeep(sl.elements, id)).filter((x) => x?.type === 'group');
      if (groups.length) updateElements(groups.map((g) => g!.id), (g) => { if (g.type === 'group') bakeScale(g); });
    }
    if (o.kind !== 'marquee') endGesture();
  };

  function onDoubleClick(e: { clientX: number; clientY: number; target: EventTarget }) {
    // Pointer capture retargets dblclick to the scroll container — hit-test by coordinates instead.
    const t = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null) ?? (e.target as HTMLElement);
    if (t.closest('.text-editor-host, .tb.editing')) return;
    const res = resolveHit(t);
    if (res.outside) return;
    const el = res.id ? elById.get(res.id) : null;
    if (!el || el.locked) return;
    if (el.type === 'group') {
      // Enter the group and select the object under the pointer (PowerPoint/Keynote behaviour).
      enterGroup(el.id);
      const chain: string[] = [];
      let n = t.closest<HTMLElement>('[data-el]');
      while (n && stageRef.current?.contains(n)) { chain.push(n.dataset.el!); n = n.parentElement?.closest<HTMLElement>('[data-el]') ?? null; }
      const i = chain.indexOf(el.id);
      if (i > 0) useEditor.setState({ selection: [chain[i - 1]] });
      return;
    }
    if (el.type === 'text' || (el.type === 'shape' && el.text)) {
      setPendingCaret({ x: e.clientX, y: e.clientY });
      useEditor.setState({ selection: [el.id], editingId: el.id });
    } else if (el.type === 'image') {
      useEditor.setState({ selection: [el.id], cropId: el.id });
    } else if (el.type === 'table') {
      const td = t.closest<HTMLElement>('td[data-rc]');
      const rc = td?.dataset.rc || '0:0';
      useEditor.setState({ selection: [el.id], editingId: `${el.id}:${rc}` });
    } else if (el.type === 'shape' && !el.text) {
      updateElements([el.id], (x) => { if (x.type === 'shape') x.text = { html: '<p><br></p>', style: { fontFamily: '@body', fontSize: 36, fontWeight: 400, italic: false, underline: false, strike: false, color: '#ffffff', align: 'center', lineHeight: 1.2, letterSpacing: 0, paragraphSpacing: 0, textTransform: 'none' }, vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' }; });
      useEditor.setState({ selection: [el.id], editingId: el.id });
    }
  }

  const onContextMenu = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('.text-editor-host, .tb.editing')) return; // native menu for spelling
    const res = resolveHit(t);
    if (res.outside) useEditor.setState({ groupPath: [] });
    const el = res.id ? (res.outside ? slideEls.find((x) => x.id === res.id) : elById.get(res.id)) : null;
    if (el && !useEditor.getState().selection.includes(el.id)) select([el.id]);
    if (el || useEditor.getState().selection.length) openContextMenu(e, elementMenu());
    else openContextMenu(e, canvasMenu(toSlide(e.clientX, e.clientY)));
  };

  // ---------- Drag & drop files ----------
  const onDragOver = (e: React.DragEvent) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropHint(true); }
  };
  const onDrop = (e: React.DragEvent) => {
    setDropHint(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    e.preventDefault();
    const p = toSlide(e.clientX, e.clientY);
    // Dropping on a media placeholder replaces it
    const host = (e.target as HTMLElement).closest<HTMLElement>('[data-el]');
    const el = host ? elById.get(host.dataset.el!) : null;
    if (el?.placeholder === 'media') select([el.id]);
    insertImageFiles(files, el?.placeholder === 'media' ? undefined : p);
  };

  // ---------- Render ----------
  if (!slide) return <div className="canvas-scroll" ref={scrollRef} />;

  const editingEl = editingId ? elById.get(editingId.split(':')[0]) : null;
  const tableCell = editingId && editingId.includes(':') ? editingId.split(':') : null;
  const cropEl = cropId ? (elById.get(cropId) as ImageElement | undefined) : undefined;

  const renderOverride = (el: SlideElement): ReactNode | undefined => {
    if (editingEl && el.id === editingEl.id) {
      if (el.type === 'table' && tableCell) {
        return (
          <div key={el.id} className="el" data-el={el.id} style={elementBoxStyle(el)}>
            <TableView el={el} theme={deck.theme} hideCell={`${tableCell[1]}:${tableCell[2]}`} />
          </div>
        );
      }
      return <ElementView key={el.id} el={el} theme={deck.theme} mode="edit" hideText />;
    }
    if (cropEl && el.id === cropEl.id) return <div key={el.id} />;
    if (el.hidden) return <div key={el.id} className="el" data-el={el.id} style={{ ...elementBoxStyle(el), opacity: 0.25 }}><ElementView el={{ ...el, hidden: false }} theme={deck.theme} mode="edit" /></div>;
    return undefined;
  };

  return (
    <div
      ref={scrollRef}
      className={'canvas-scroll' + (dropHint ? ' drop' : '')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDragLeave={() => setDropHint(false)}
      onDrop={onDrop}
    >
      <div className="canvas-inner" style={{ width: innerW, height: innerH }}>
        <div ref={slideRef} className="canvas-slide" style={{ left, top, width: W * scale, height: H * scale }}>
          <div ref={stageRef} className="canvas-stage" style={{ width: W, height: H, transform: `scale(${scale})` }}>
            <EditingTextCtx.Provider value={editingId}>
            <SlideView slide={slide} theme={deck.theme} width={W} height={H} mode="edit" renderOverride={renderOverride} style={offSlide ? UNCLIPPED : undefined}>
              {editingEl && !tableCell && (editingEl.type === 'text' || editingEl.type === 'shape') && (editingEl.type === 'text' ? editingEl.text : editingEl.text) && (
                <TextEditor key={editingEl.id} el={editingEl} body={editingEl.type === 'text' ? editingEl.text : editingEl.text!} theme={deck.theme} />
              )}
              {editingEl && tableCell && editingEl.type === 'table' && (
                <TableCellEditor key={editingId!} el={editingEl} r={Number(tableCell[1])} c={Number(tableCell[2])} theme={deck.theme} stage={stageRef.current} />
              )}
            </SlideView>
            </EditingTextCtx.Provider>
          </div>
          {/* Dims whatever lies outside the slide: visible for placing, but clearly not part of the show. */}
          {offSlide && <div className="offslide-mask" />}
          {cropEl && <CropOverlay el={cropEl} scale={scale} toSlide={toSlide} />}
          {!cropEl && (
            <Overlay
              selected={selectedEls}
              editing={!!editingId}
              scale={scale}
              guides={guides}
              marquee={marquee}
              grid={showGrid ? GRID : 0}
              groupBox={groupOutline}
              onHandle={startHandle}
            />
          )}
        </div>
      </div>
      {info && <div className="drag-info" style={{ left: info.x + 14, top: info.y + 18 }}>{info.text}</div>}
    </div>
  );
}
