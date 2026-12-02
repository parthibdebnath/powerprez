import { create } from 'zustand';
import { produce, type Draft, setAutoFreeze } from 'immer';
import type { Deck, Slide, SlideElement, GroupElement, ID } from '../model/types';
import { collectIds, findDeep, fitGroup, pathTo } from '../model/groupGeom';

setAutoFreeze(false); // faster; we never mutate outside produce

export type InspectorTab = 'format' | 'animate' | 'document';

interface HistEntry {
  deck: Deck;
  slideId: ID;
  selection: ID[];
  key?: string;
  time: number;
}

export interface EditorState {
  docId: string | null;
  deck: Deck | null;
  slideId: ID;
  /** Selected element ids on the current slide. */
  selection: ID[];
  /** Selected slides in the navigator (for multi-slide ops). */
  slideSelection: ID[];
  /** Element currently in text-edit mode (or "tableId:r:c"). */
  editingId: string | null;
  /** Selected animation in the build list. */
  selectedAnimId: ID | null;
  past: HistEntry[];
  future: HistEntry[];
  saveState: 'saved' | 'saving' | 'unsaved' | 'error';
  inspector: InspectorTab | null;
  navigator: boolean;
  notes: boolean;
  zoom: number | 'fit';
  /** Effective zoom (screen px per slide px) computed by the canvas. */
  scale: number;
  cropId: ID | null;
  /** Bump to make the canvas replay a preview of the selected slide's transition/builds. */
  previewToken: number;
  toast: { msg: string; id: number } | null;
  /** Groups the user has entered to edit their contents (outermost first). */
  groupPath: ID[];
}

const HISTORY_LIMIT = 150;
const COALESCE_MS = 900;

export const useEditor = create<EditorState>(() => ({
  docId: null,
  deck: null,
  slideId: '',
  selection: [],
  slideSelection: [],
  editingId: null,
  selectedAnimId: null,
  past: [],
  future: [],
  saveState: 'saved',
  inspector: 'format',
  navigator: true,
  notes: false,
  zoom: 'fit',
  scale: 0.5,
  cropId: null,
  previewToken: 0,
  toast: null,
  groupPath: [],
}));

const get = useEditor.getState;
const set = useEditor.setState;

// ---------- Gesture handling (drag/resize/slider: one undo step) ----------

let gesture: HistEntry | null = null;

export function beginGesture() {
  const s = get();
  if (!s.deck || gesture) return;
  gesture = { deck: s.deck, slideId: s.slideId, selection: s.selection, time: Date.now() };
  // Lets costly effects (liquid glass refraction / frost) pause while something is dragged or resized.
  document.documentElement.classList.add('pp-gesture');
}

export function endGesture() {
  if (!gesture) return;
  const g = gesture;
  gesture = null;
  document.documentElement.classList.remove('pp-gesture');
  const s = get();
  if (s.deck && s.deck !== g.deck) {
    set({ past: [...s.past, g].slice(-HISTORY_LIMIT), future: [], saveState: 'unsaved' });
  }
}

export function inGesture() { return !!gesture; }

/** Apply an immer recipe to the deck, recording undo history. */
/** Keep slide id / selection / editing pointing at things that still exist. */
function reconcile(next: Deck) {
  const s = get();
  const patch: Partial<EditorState> = {};
  let slide = next.slides.find((x) => x.id === s.slideId);
  if (!slide) {
    const oldIdx = s.deck ? s.deck.slides.findIndex((x) => x.id === s.slideId) : 0;
    slide = next.slides[Math.max(0, Math.min(oldIdx, next.slides.length - 1))];
    patch.slideId = slide?.id ?? '';
    patch.slideSelection = slide ? [slide.id] : [];
  }
  if (slide && s.groupPath.length) {
    // every entered group must still exist and be nested in the previous one
    const path: ID[] = [];
    let els: SlideElement[] = slide.elements;
    for (const gid of s.groupPath) {
      const g = els.find((e) => e.id === gid);
      if (!g || g.type !== 'group') break;
      path.push(gid); els = g.children;
    }
    if (path.length !== s.groupPath.length) patch.groupPath = path;
  }
  if (slide && (s.selection.length || s.editingId || s.cropId || s.selectedAnimId)) {
    const ids = collectIds(slide.elements);
    const sel = s.selection.filter((id) => ids.has(id));
    if (sel.length !== s.selection.length) patch.selection = sel;
    if (s.editingId && !ids.has(s.editingId.split(':')[0])) patch.editingId = null;
    if (s.cropId && !ids.has(s.cropId)) patch.cropId = null;
    if (s.selectedAnimId && !slide.animations.some((a) => a.id === s.selectedAnimId)) patch.selectedAnimId = null;
  }
  const ss = s.slideSelection.filter((id) => next.slides.some((x) => x.id === id));
  if (ss.length !== s.slideSelection.length) patch.slideSelection = ss.length ? ss : slide ? [slide.id] : [];
  return patch;
}

export function update(recipe: (d: Draft<Deck>) => void, opts: { key?: string; history?: boolean } = {}) {
  const s = get();
  if (!s.deck) return;
  const path = s.groupPath, sid = s.slideId;
  const next = produce(s.deck, (d) => {
    recipe(d);
    // While editing inside groups, keep each entered group's bounds fitted to its contents.
    if (path.length) {
      const slide = d.slides.find((x) => x.id === sid);
      if (!slide) return;
      const chain: GroupElement[] = [];
      let els = slide.elements as SlideElement[];
      for (const gid of path) {
        const g = els.find((e) => e.id === gid);
        if (!g || g.type !== 'group') break;
        chain.push(g); els = g.children;
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        if (!chain[i].children.length) continue;
        fitGroup(chain[i]);
      }
    }
  });
  if (next === s.deck) return;
  next.updatedAt = Date.now();
  const fix = reconcile(next);
  if (Object.keys(fix).length) set(fix);
  if (gesture || opts.history === false) {
    set({ deck: next, saveState: 'unsaved' });
    return;
  }
  const now = Date.now();
  const last = s.past[s.past.length - 1];
  if (opts.key && last && last.key === opts.key && now - last.time < COALESCE_MS) {
    last.time = now;
    set({ deck: next, future: [], saveState: 'unsaved' });
    return;
  }
  const entry: HistEntry = { deck: s.deck, slideId: s.slideId, selection: s.selection, key: opts.key, time: now };
  set({ deck: next, past: [...s.past, entry].slice(-HISTORY_LIMIT), future: [], saveState: 'unsaved' });
}

export function undo() {
  const s = get();
  const prev = s.past[s.past.length - 1];
  if (!prev || !s.deck) return;
  const cur: HistEntry = { deck: s.deck, slideId: s.slideId, selection: s.selection, time: Date.now() };
  set({
    deck: prev.deck, past: s.past.slice(0, -1), future: [...s.future, cur],
    slideId: prev.deck.slides.some((x) => x.id === prev.slideId) ? prev.slideId : prev.deck.slides[0].id,
    selection: prev.selection, editingId: null, saveState: 'unsaved',
  });
  const fix = reconcile(prev.deck);
  if (Object.keys(fix).length) set(fix);
}

export function redo() {
  const s = get();
  const nx = s.future[s.future.length - 1];
  if (!nx || !s.deck) return;
  const cur: HistEntry = { deck: s.deck, slideId: s.slideId, selection: s.selection, time: Date.now() };
  set({
    deck: nx.deck, future: s.future.slice(0, -1), past: [...s.past, cur],
    slideId: nx.deck.slides.some((x) => x.id === nx.slideId) ? nx.slideId : nx.deck.slides[0].id,
    selection: nx.selection, editingId: null, saveState: 'unsaved',
  });
  const fix = reconcile(nx.deck);
  if (Object.keys(fix).length) set(fix);
}

export function loadDeck(deck: Deck, docId: string) {
  set({
    deck, docId, slideId: deck.slides[0]?.id ?? '', selection: [], slideSelection: [], editingId: null,
    past: [], future: [], saveState: 'saved', selectedAnimId: null, cropId: null, groupPath: [],
  });
}

export function closeDeck() {
  set({ deck: null, docId: null, past: [], future: [], selection: [], editingId: null });
}

// ---------- Selectors / helpers ----------

export function currentSlide(s: EditorState = get()): Slide | undefined {
  return s.deck?.slides.find((x) => x.id === s.slideId);
}

export function findSlide(d: Deck | Draft<Deck>, id: ID) {
  return d.slides.find((x) => x.id === id);
}

export function findEl<T extends SlideElement | Draft<SlideElement>>(els: T[], id: ID): T | undefined {
  for (const e of els) {
    if (e.id === id) return e;
    if (e.type === 'group') {
      const hit = findEl(e.children as T[], id);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Selected elements (searching inside groups), in selection order. */
export function selectedElements(s: EditorState = get()): SlideElement[] {
  const slide = currentSlide(s);
  if (!slide || !s.selection.length) return [];
  return s.selection.map((id) => findDeep(slide.elements, id)).filter(Boolean) as SlideElement[];
}

/** The element list currently being edited: the entered group's children, or the slide. */
export function activeContainer<T extends SlideElement[] | Draft<SlideElement>[]>(slideEls: T, path: ID[] = get().groupPath): T {
  let els = slideEls as SlideElement[];
  for (const gid of path) {
    const g = els.find((e) => e.id === gid);
    if (!g || g.type !== 'group') break;
    els = g.children;
  }
  return els as T;
}

export function enterGroup(id: ID) {
  set((s) => ({ groupPath: [...s.groupPath, id], selection: [], editingId: null, cropId: null }));
}

/** Leave the innermost entered group, selecting it. */
export function exitGroup() {
  const s = get();
  if (!s.groupPath.length) return;
  const gid = s.groupPath[s.groupPath.length - 1];
  set({ groupPath: s.groupPath.slice(0, -1), selection: [gid], editingId: null, cropId: null });
}

/** Update the given elements on the current slide. */
export function updateElements(ids: ID[], fn: (e: Draft<SlideElement>) => void, opts?: { key?: string; history?: boolean }) {
  const { slideId } = get();
  update((d) => {
    const slide = findSlide(d, slideId);
    if (!slide) return;
    for (const id of ids) {
      const el = findEl(slide.elements, id);
      if (el) fn(el);
    }
  }, opts);
}

export function updateSelected(fn: (e: Draft<SlideElement>) => void, key?: string) {
  updateElements(get().selection, fn, { key });
}

export function updateSlide(fn: (s: Draft<Slide>) => void, opts?: { key?: string; slideId?: ID }) {
  const id = opts?.slideId ?? get().slideId;
  update((d) => {
    const slide = findSlide(d, id);
    if (slide) fn(slide);
  }, opts);
}

/** Select objects; editing depth follows the selection (entering/leaving groups as needed). */
export function select(ids: ID[]) {
  const s = get();
  let groupPath = s.groupPath;
  const slide = currentSlide(s);
  if (slide && ids.length) {
    const chain = pathTo(slide.elements, ids[0]);
    if (chain) {
      const next = chain.map((g) => g.id);
      if (next.length !== groupPath.length || next.some((x, i) => x !== groupPath[i])) groupPath = next;
    }
  }
  set({ selection: ids, editingId: null, cropId: null, groupPath });
}

export function setSlide(id: ID) {
  const s = get();
  if (s.slideId === id) return;
  set({ slideId: id, selection: [], editingId: null, slideSelection: [id], selectedAnimId: null, cropId: null, groupPath: [] });
}

let toastId = 0;
export function toast(msg: string) {
  const id = ++toastId;
  set({ toast: { msg, id } });
  setTimeout(() => { if (get().toast?.id === id) set({ toast: null }); }, 2600);
}
