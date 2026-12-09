import type { Draft } from 'immer';
import { GLASS_PRESETS } from '../render/Glass';
import type {
  SlideElement, Slide, ShapeKind, Asset, ChartType, GroupElement, TextStyle, Animation, ID, Theme, DeckSettings,
  Interaction, InteractTrigger, Sound,
} from '../model/types';
import { makeInteraction } from '../engine/interactions';
import {
  useEditor, update, updateSlide, select, currentSlide, findSlide, toast, selectedElements, setSlide, updateElements, activeContainer,
} from '../store/editor';
import { collectIds, findDeep, worldBox, setWorldBox, toParent, worldify } from '../model/groupGeom';
import {
  makeText, makeShape, makeLine, makeImage, makeTable, makeChart, makeMedia, makeSlide, makeAnimation,
  cloneWithNewIds, DEFAULT_TRANSITION, TRANSITION_DEFAULT_DURATION, textBody,
} from '../model/defaults';
import { uid, unionBox, aabb, textToHtml, escapeHtml, htmlToText } from '../model/util';
import { importImage, importMedia, pickFiles } from '../io/images';
import { sanitizeHtml } from '../render/sanitize';
import { stripInline, setListType } from './textOps';
import { mapHtmlSizes, shownStyle, textZoom } from './textFormat';
import { THEMES } from '../model/themes';
import { usedAssets } from '../model/assets';

const S = () => useEditor.getState();
const deck = () => S().deck!;

// ============================================================================
// Insert
// ============================================================================

function allIds(els: readonly SlideElement[], out = new Set<string>()): Set<string> {
  for (const e of els) { out.add(e.id); if (e.type === 'group') allIds(e.children, out); }
  return out;
}

/** Selected objects from back to front (the selection itself is in the order things were clicked). */
function selectedInOrder(): SlideElement[] {
  const els = selectedElements(), s = currentSlide();
  if (!s || els.length < 2) return els;
  const z = new Map([...allIds(s.elements)].map((id, i) => [id, i]));
  return els.sort((a, b) => z.get(a.id)! - z.get(b.id)!);
}

/** Copies with new ids. Reactions aimed at other copied objects follow them; `ids` maps old to new. */
function copyElements(els: SlideElement[]): { els: SlideElement[]; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const note = (a: SlideElement, b: SlideElement) => { ids.set(a.id, b.id); if (a.type === 'group' && b.type === 'group') a.children.forEach((k, i) => note(k, b.children[i])); };
  const out = els.map((e) => { const c = cloneWithNewIds(e); note(e, c); return c; });
  const aim = (e: SlideElement) => {
    e.interactions?.forEach((i) => { i.id = uid(); if (i.targetId) i.targetId = ids.get(i.targetId) ?? i.targetId; });
    if (e.type === 'group') e.children.forEach(aim);
  };
  out.forEach(aim);
  return { els: out, ids };
}

export function insertElements(els: SlideElement[], opts: { select?: boolean; slideId?: ID } = {}) {
  const slideId = opts.slideId ?? S().slideId;
  if (S().groupPath.length) useEditor.setState({ groupPath: [] }); // new objects go on the slide
  // Element ids must be unique per slide (including inside groups); re-id any clash.
  const target = findSlide(S().deck!, slideId);
  const taken = allIds(target?.elements ?? []);
  els = els.map((e) => {
    const ids = allIds([e]);
    const clash = [...ids].some((id) => taken.has(id));
    const out = clash ? cloneWithNewIds(e) : e;
    allIds([out], taken);
    return out;
  });
  update((d) => {
    const s = findSlide(d, slideId);
    if (s) s.elements.push(...(els as Draft<SlideElement>[]));
  });
  if (opts.select !== false) useEditor.setState({ selection: els.map((e) => e.id), editingId: null });
}

function centered<T extends SlideElement>(el: T): T {
  const d = deck();
  el.x = Math.round((d.width - el.w) / 2);
  el.y = Math.round((d.height - el.h) / 2);
  return el;
}

/** Offset new objects so repeated inserts don't stack exactly. */
function cascade<T extends SlideElement>(el: T): T {
  const slide = currentSlide();
  let n = 0;
  while (slide?.elements.some((e) => Math.abs(e.x - el.x) < 2 && Math.abs(e.y - el.y) < 2) && n < 20) { el.x += 30; el.y += 30; n++; }
  return el;
}

export function insertTextBox() {
  const el = cascade(centered(makeText('Text', { w: 600, h: 70 }, { fontSize: 48 })));
  insertElements([el]);
  useEditor.setState({ editingId: el.id });
}

export function insertShape(kind: ShapeKind) {
  const w = kind.startsWith('arrow') || kind === 'chevron' || kind === 'homePlate' ? 420 : 320;
  const h = kind.startsWith('arrow') && kind !== 'arrowUp' && kind !== 'arrowDown' ? 220 : 320;
  const el = makeShape(kind, { w: kind === 'arrowUp' || kind === 'arrowDown' ? 220 : w, h: kind === 'arrowUp' || kind === 'arrowDown' ? 420 : h });
  insertElements([cascade(centered(el))]);
}

/** A round liquid-glass magnifier on top of everything, ready to drag over what it should enlarge. */
export function insertGlassLens() {
  const el = makeShape('ellipse', {
    name: 'Magnifier', w: 360, h: 360, fill: { type: 'none' }, stroke: null,
    glass: { ...GLASS_PRESETS[0].glass },
    shadow: { x: 0, y: 14, blur: 36, color: 'rgba(0,0,0,0.35)' },
  });
  el.text = null;
  insertElements([cascade(centered(el))]);
}

export function insertLine(kind: 'line' | 'arrow' | 'double' | 'curve' = 'line') {
  const el = makeLine({ w: 500, h: 0, endArrow: kind === 'line' || kind === 'curve' ? 'none' : 'arrow', startArrow: kind === 'double' ? 'arrow' : 'none', curve: kind === 'curve' ? 0.4 : 0 });
  insertElements([cascade(centered(el))]);
}

export function insertTable(rows = 4, cols = 4) {
  insertElements([centered(makeTable(rows, cols))]);
}

export function insertChart(type: ChartType = 'column') {
  const el = makeChart(type);
  if (type === 'pie' || type === 'doughnut') {
    el.categories = ['Alpha', 'Beta', 'Gamma', 'Delta'];
    el.series = [{ name: 'Share', values: [42, 26, 18, 14] }];
    el.w = 800; el.h = 700; el.options.legend = 'right'; el.options.dataLabels = true;
  }
  insertElements([centered(el)]);
}

function registerAsset(a: Asset) {
  update((d) => { d.assets[a.id] = a; }, { history: false });
}

/** Fit an image of w×h into at most frac of the slide. */
function fitSize(w: number, h: number, frac = 0.7) {
  const d = deck();
  const s = Math.min(1, (d.width * frac) / w, (d.height * frac) / h);
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

export async function insertImageFiles(files: File[], at?: { x: number; y: number }) {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  const media = files.filter((f) => f.type.startsWith('video/') || f.type.startsWith('audio/'));
  const els: SlideElement[] = [];
  // Big photos take a moment to decode/downscale — tell the user something is happening.
  const slow = setTimeout(() => toast(files.length > 1 ? `Importing ${files.length} files…` : `Importing “${files[0]?.name ?? 'file'}”…`), 350);
  try {
  for (const f of imgs) {
    try {
      const a = await importImage(f, f.name);
      registerAsset(a);
      // Dropping onto a media placeholder replaces it.
      const { w, h } = fitSize(a.width || 800, a.height || 600);
      const el = makeImage(a.id, w, h, { name: f.name.replace(/\.[^.]+$/, '') || 'Image' });
      if (at) { el.x = Math.round(at.x - w / 2); el.y = Math.round(at.y - h / 2); } else centered(el);
      els.push(cascade(el));
    } catch (e) {
      console.error(e);
      toast(`Couldn't import “${f.name}”`);
    }
  }
  for (const f of media) {
    try {
    const a = await importMedia(f);
    registerAsset(a);
    const kind = f.type.startsWith('audio/') ? 'audio' : 'video';
    const size = kind === 'video' ? fitSize(a.width || 1280, a.height || 720, 0.6) : { w: 600, h: 96 };
    const el = makeMedia(kind, { assetId: a.id, name: f.name.replace(/\.[^.]+$/, ''), ...size });
    if (at) { el.x = Math.round(at.x - el.w / 2); el.y = Math.round(at.y - el.h / 2); } else centered(el);
    els.push(cascade(el));
    } catch (e) {
      console.error(e);
      toast(`Couldn't import “${f.name}”`);
    }
  }
  } finally {
    clearTimeout(slow);
  }
  if (els.length) {
    // Replace a selected media placeholder with the first image.
    const ph = selectedElements().find((e) => e.placeholder === 'media');
    if (ph && els[0].type === 'image' && els.length === 1) {
      const img = els[0];
      const a = deck().assets[img.assetId];
      const ar = (a?.width || 1) / (a?.height || 1), par = ph.w / ph.h;
      const crop = ar > par ? { l: (1 - par / ar) / 2, r: (1 - par / ar) / 2, t: 0, b: 0 } : { t: (1 - ar / par) / 2, b: (1 - ar / par) / 2, l: 0, r: 0 };
      const repl = { ...img, x: ph.x, y: ph.y, w: ph.w, h: ph.h, crop, id: ph.id, placeholder: undefined };
      update((d) => {
        const s = findSlide(d, S().slideId)!;
        const i = s.elements.findIndex((e) => e.id === ph.id);
        if (i >= 0) s.elements[i] = repl as Draft<SlideElement>;
      });
      select([repl.id]);
      return;
    }
    insertElements(els);
  }
}

export async function chooseImage() {
  const files = await pickFiles('image/*');
  if (files.length) await insertImageFiles(files);
}

/** Pick an audio file for a build or transition sound; it's stored with the deck like any media. */
export async function chooseSound(): Promise<Sound | null> {
  const [f] = await pickFiles('audio/*');
  if (!f) return null;
  if (!f.type.startsWith('audio/')) { toast(`“${f.name}” isn’t an audio file`); return null; }
  try {
    const a = await importMedia(f);
    registerAsset(a);
    return { assetId: a.id, name: f.name.replace(/\.[^.]+$/, '') || 'Sound', volume: 1, when: 'with' };
  } catch (e) {
    console.error(e);
    toast(`Couldn't import “${f.name}”`);
    return null;
  }
}

/** Sound clips already in this deck (to reuse one without picking the file again). */
export function deckSounds(): Sound[] {
  const seen = new Map<string, Sound>();
  for (const s of deck().slides) for (const x of [s.transition.sound, ...s.animations.map((a) => a.sound)]) if (x?.assetId && !seen.has(x.assetId)) seen.set(x.assetId, x);
  return [...seen.values()];
}

export async function chooseMedia() {
  const files = await pickFiles('video/*,audio/*');
  if (files.length) await insertImageFiles(files);
}

const EMBED_RE = /youtube\.com|youtu\.be|vimeo\.com/i;
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|oga|ogg|opus|flac)(\?|#|$)/i;
export const MEDIA_LINK_RE = /\.(mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|aac|wav|oga|ogg|opus|flac)(\?|#|$)/i;

/** Natural size of a remote video (null if it can't be read in time). Uses no storage. */
function probeVideo(url: string, timeout = 5000): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const done = (r: { w: number; h: number } | null) => { clearTimeout(t); v.removeAttribute('src'); v.load(); resolve(r); };
    const t = setTimeout(() => done(null), timeout);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => done(v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/**
 * Insert a video by link. YouTube/Vimeo become an embedded player; any other link
 * (e.g. a direct .mp4) becomes a native video/audio object that streams from that
 * address — nothing is copied into the deck or uploaded when publishing.
 */
export async function insertEmbed(url: string) {
  if (EMBED_RE.test(url)) {
    insertElements([centered(makeMedia('embed', { url, w: 1280, h: 720, name: 'Online Video' }))]);
    return;
  }
  if (AUDIO_EXT.test(url)) {
    insertElements([centered(makeMedia('audio', { url, name: 'Audio' }))]);
    return;
  }
  const size = await probeVideo(url);
  let w = 1280, h = 720;
  if (size) { const k = Math.min(1280 / size.w, 720 / size.h, 1600 / size.w, 900 / size.h); w = Math.round(size.w * k); h = Math.round(size.h * k); }
  if (!size) toast('Couldn’t load that video yet — it was added anyway and will play if the link works.');
  insertElements([centered(makeMedia('video', { url, w, h, name: 'Video' }))]);
}

export async function insertImageFromUrl(url: string) {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) throw new Error('not an image');
    const f = new File([blob], url.split('/').pop()?.split('?')[0] || 'image', { type: blob.type });
    await insertImageFiles([f]);
  } catch {
    toast('That image could not be downloaded (the site may block it). Try saving it and dragging it in.');
  }
}

// ============================================================================
// Selection-level edits
// ============================================================================

/** The element array being edited on a slide draft: the slide, or the entered group's children. */
function container(sl: Draft<Slide>): Draft<SlideElement>[] {
  return activeContainer(sl.elements as Draft<SlideElement>[]);
}
const replaceAll = <T,>(arr: T[], next: T[]) => { arr.splice(0, arr.length, ...next); };

export function deleteSelection() {
  const { selection, slideId, groupPath } = S();
  if (!selection.length) return;
  const ids = new Set(selection);
  let removedGroup = false;
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const c = container(s);
    replaceAll(c, c.filter((e) => !ids.has(e.id) || e.locked));
    // An entered group that became empty disappears (like PowerPoint).
    if (groupPath.length && !c.length) {
      const gid = groupPath[groupPath.length - 1];
      const parent = activeContainer(s.elements as Draft<SlideElement>[], groupPath.slice(0, -1));
      replaceAll(parent, parent.filter((e) => e.id !== gid));
      removedGroup = true;
    }
    const alive = collectIds(s.elements as SlideElement[]);
    s.animations = s.animations.filter((a) => alive.has(a.elementId));
  });
  if (removedGroup) useEditor.setState({ groupPath: groupPath.slice(0, -1) });
  select([]);
}

export function duplicateSelection(offset = 30) {
  const els = selectedInOrder();
  if (!els.length) return;
  const { slideId, groupPath } = S();
  const copies = copyElements(els).els;
  for (const c of copies) { c.x += offset; c.y += offset; c.locked = false; }
  if (!groupPath.length) { insertElements(copies); return; }
  // inside a group: copies stay in the group
  update((d) => { const s = findSlide(d, slideId); if (s) container(s).push(...(copies as Draft<SlideElement>[])); });
  select(copies.map((c) => c.id));
}

export function selectAll() {
  const s = currentSlide();
  if (s) select(activeContainer(s.elements).filter((e) => !e.locked).map((e) => e.id));
}

/** Move selected objects by a slide-space delta (correct inside rotated/flipped groups). */
export function nudge(dx: number, dy: number) {
  const ids = selectedElements().filter((e) => !e.locked).map((e) => e.id);
  if (!ids.length) return;
  const { slideId } = S();
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const els = s.elements as SlideElement[];
    for (const id of ids) {
      const b = worldBox(els, id);
      if (b) setWorldBox(els, id, { ...b, x: b.x + dx, y: b.y + dy });
    }
  }, { key: 'nudge' });
}

/** Edit geometry in slide coordinates (works for objects nested in groups). */
export function setWorldGeometry(ids: string[], fn: (b: { x: number; y: number; w: number; h: number; rot: number }) => { x: number; y: number; w: number; h: number; rot: number }, key?: string, extra?: (e: Draft<SlideElement>) => void) {
  const { slideId } = S();
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const els = s.elements as SlideElement[];
    for (const id of ids) {
      const b = worldBox(els, id);
      if (!b) continue;
      setWorldBox(els, id, fn(b));
      if (extra) { const el = findDeep(els, id); if (el) extra(el as Draft<SlideElement>); }
    }
  }, { key });
}

export function setLocked(v: boolean) {
  updateElements(S().selection, (e) => { e.locked = v; });
}

export function flip(axis: 'h' | 'v') {
  updateElements(S().selection, (e) => {
    if (e.locked) return;
    if (e.type === 'line') {
      if (axis === 'h') { e.x1 = 1 - e.x1; e.x2 = 1 - e.x2; } else { e.y1 = 1 - e.y1; e.y2 = 1 - e.y2; }
      return;
    }
    if (axis === 'h') e.flipH = !e.flipH; else e.flipV = !e.flipV;
  });
}

export function rotateBy(deg: number) {
  updateElements(S().selection, (e) => { if (!e.locked) e.rot = (((e.rot + deg) % 360) + 360) % 360; });
}

// ---------------- Z-order ----------------

export function arrange(op: 'front' | 'back' | 'forward' | 'backward') {
  const { selection, slideId } = S();
  if (!selection.length) return;
  const sel = new Set(selection);
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const els = container(s);
    if (op === 'front') replaceAll(els, [...els.filter((e) => !sel.has(e.id)), ...els.filter((e) => sel.has(e.id))]);
    else if (op === 'back') replaceAll(els, [...els.filter((e) => sel.has(e.id)), ...els.filter((e) => !sel.has(e.id))]);
    else if (op === 'forward') {
      for (let i = els.length - 2; i >= 0; i--) if (sel.has(els[i].id) && !sel.has(els[i + 1].id)) [els[i], els[i + 1]] = [els[i + 1], els[i]];
    } else {
      for (let i = 1; i < els.length; i++) if (sel.has(els[i].id) && !sel.has(els[i - 1].id)) [els[i], els[i - 1]] = [els[i - 1], els[i]];
    }
  });
}

// ---------------- Align / distribute ----------------

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export function align(op: AlignOp, toSlide?: boolean) {
  const els = selectedElements().filter((e) => !e.locked);
  if (!els.length) return;
  const d = deck();
  const { groupPath } = S();
  // Coordinates are container-local; a single object aligns to the slide (or to its group when editing one).
  let frame = { x: 0, y: 0, w: d.width, h: d.height };
  if (groupPath.length) {
    const sl = currentSlide()!;
    const g = findDeep(sl.elements, groupPath[groupPath.length - 1]);
    if (g?.type === 'group') frame = { x: 0, y: 0, w: g.cw || g.w, h: g.ch || g.h };
  }
  const ref = els.length === 1 || toSlide ? frame : unionBox(els)!;
  updateElements(els.map((e) => e.id), (e) => {
    const b = aabb(e);
    const dx = e.x - b.x, dy = e.y - b.y;
    if (op === 'left') e.x = ref.x + dx;
    if (op === 'right') e.x = ref.x + ref.w - b.w + dx;
    if (op === 'hcenter') e.x = ref.x + (ref.w - b.w) / 2 + dx;
    if (op === 'top') e.y = ref.y + dy;
    if (op === 'bottom') e.y = ref.y + ref.h - b.h + dy;
    if (op === 'vcenter') e.y = ref.y + (ref.h - b.h) / 2 + dy;
    e.x = Math.round(e.x * 10) / 10; e.y = Math.round(e.y * 10) / 10;
  });
}

export function distribute(axis: 'h' | 'v') {
  const els = selectedElements().filter((e) => !e.locked);
  if (els.length < 3) { toast('Select three or more objects to distribute.'); return; }
  const boxes = els.map((e) => ({ e, b: aabb(e) })).sort((a, b) => (axis === 'h' ? a.b.x - b.b.x : a.b.y - b.b.y));
  const first = boxes[0].b, last = boxes[boxes.length - 1].b;
  const total = boxes.reduce((s, x) => s + (axis === 'h' ? x.b.w : x.b.h), 0);
  const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
  const gap = (span - total) / (boxes.length - 1);
  let pos = axis === 'h' ? first.x : first.y;
  const target = new Map<string, number>();
  for (const { e, b } of boxes) {
    target.set(e.id, pos + (axis === 'h' ? e.x - b.x : e.y - b.y));
    pos += (axis === 'h' ? b.w : b.h) + gap;
  }
  updateElements(els.map((e) => e.id), (e) => { if (axis === 'h') e.x = target.get(e.id)!; else e.y = target.get(e.id)!; });
}

export function matchSize(dim: 'w' | 'h' | 'both') {
  const els = selectedElements();
  if (els.length < 2) return;
  const ref = els[0];
  updateElements(els.slice(1).map((e) => e.id), (e) => { if (e.locked) return; if (dim !== 'h') e.w = ref.w; if (dim !== 'w') e.h = ref.h; });
}

// ---------------- Group ----------------

export function group() {
  const { slideId } = S();
  const els = selectedInOrder();
  if (els.length < 2) return;
  const box = unionBox(els.map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot })))!;
  const g: GroupElement = {
    id: uid(), name: 'Group', type: 'group', x: box.x, y: box.y, w: box.w, h: box.h, rot: 0, opacity: 1, shadow: null,
    cw: box.w, ch: box.h,
    children: els.map((e) => ({ ...e, x: e.x - box.x, y: e.y - box.y })),
  };
  const ids = new Set(els.map((e) => e.id));
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const c = container(s);
    const idx = Math.max(...c.map((e, i) => (ids.has(e.id) ? i : -1)));
    const rest = c.filter((e) => !ids.has(e.id));
    const insertAt = idx - (c.length - rest.length) + 1;
    rest.splice(insertAt, 0, g as Draft<GroupElement>);
    replaceAll(c, rest);
    // builds on the grouped objects keep working (they can target objects inside groups)
  });
  select([g.id]);
}

export function ungroup() {
  const { slideId } = S();
  const groups = selectedElements().filter((e): e is GroupElement => e.type === 'group');
  if (!groups.length) return;
  const newSel: string[] = [];
  update((d) => {
    const s = findSlide(d, slideId);
    if (!s) return;
    const c = container(s);
    for (const g of groups) {
      const i = c.findIndex((e) => e.id === g.id);
      if (i < 0) continue;
      const kids = g.children.map((k) => {
        // exact inverse of the group's transform: scale, flip, rotation
        const b = toParent({ x: k.x, y: k.y, w: k.w, h: k.h, rot: k.rot || 0 }, g);
        newSel.push(k.id);
        return {
          ...k, x: b.x, y: b.y, w: b.w, h: b.h, rot: ((b.rot % 360) + 360) % 360, opacity: k.opacity * g.opacity,
          flipH: !!k.flipH !== !!g.flipH, flipV: !!k.flipV !== !!g.flipV,
        };
      });
      c.splice(i, 1, ...(kids as Draft<SlideElement>[]));
      s.animations = s.animations.filter((a) => a.elementId !== g.id);
    }
  });
  select(newSel);
}

// ============================================================================
// Clipboard
// ============================================================================

interface ClipPayload { kind: 'elements' | 'slides'; elements?: SlideElement[]; slides?: Slide[]; assets: Record<string, Asset>; animations?: Animation[]; srcSlide?: string; id: string }
const CLIP_KEY = 'pp.clipboard';
let memClip: ClipPayload | null = null;

function storeClip(p: ClipPayload) {
  memClip = p;
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(p)); } catch { /* too big */ }
}

export function copySelectionTo(dt: DataTransfer | null): boolean {
  const s = S();
  if (s.editingId) return false;
  const d = s.deck!;
  const els = selectedInOrder();
  const id = uid();
  if (els.length) {
    const slide = currentSlide()!;
    const ids = collectIds(els);
    const anims = slide.animations.filter((a) => ids.has(a.elementId));
    // objects copied from inside a group carry their on-slide geometry
    const flat = s.groupPath.length ? els.map((e) => worldify(slide.elements, e)) : els;
    storeClip({ kind: 'elements', elements: flat, assets: usedAssets(d, [els, anims]), animations: anims, srcSlide: slide.id, id });
    const text = els.map((e) => (e.type === 'text' || e.type === 'shape') && e.text ? htmlToText(e.text.html) : '').filter(Boolean).join('\n');
    dt?.setData('text/plain', text || ' ');
    dt?.setData('text/html', `<span data-pp-clip="${id}">${escapeHtml(text)}</span>`);
    return true;
  }
  const slides = (s.slideSelection.length ? s.slideSelection : [s.slideId]).map((sid) => d.slides.find((x) => x.id === sid)!).filter(Boolean);
  storeClip({ kind: 'slides', slides, assets: usedAssets(d, slides), id });
  dt?.setData('text/plain', `${slides.length} slide${slides.length > 1 ? 's' : ''}`);
  dt?.setData('text/html', `<span data-pp-clip="${id}"></span>`);
  return true;
}

function readClip(id?: string | null): ClipPayload | null {
  if (memClip && (!id || memClip.id === id)) return memClip;
  try {
    const p = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null') as ClipPayload | null;
    if (p && (!id || p.id === id)) return p;
  } catch { /* ignore */ }
  return null;
}

export function pastePayload(p: ClipPayload) {
  const s = S();
  update((d) => { for (const [k, a] of Object.entries(p.assets)) if (!d.assets[k]) d.assets[k] = a; }, { history: false });
  if (p.kind === 'slides' && p.slides) {
    const at = s.deck!.slides.findIndex((x) => x.id === s.slideId) + 1;
    const copies = p.slides.map((sl) => ({ ...structuredClone(sl), id: uid() }));
    update((d) => { d.slides.splice(at, 0, ...(copies as Draft<Slide>[])); });
    setSlide(copies[0].id);
    useEditor.setState({ slideSelection: copies.map((c) => c.id) });
    return;
  }
  if (!p.elements?.length) return;
  const slide = currentSlide()!;
  const existing = allIds(slide.elements);
  // Same ids on a different slide are kept so the objects Morph between slides (like PowerPoint).
  const clash = [...allIds(p.elements)].some((id) => existing.has(id));
  const { els, ids } = clash ? copyElements(p.elements) : { els: structuredClone(p.elements), ids: new Map<string, string>() };
  if (clash) for (const e of els) { e.x += 30; e.y += 30; }
  insertElements(els);
  if (p.animations?.length && p.srcSlide !== slide.id) {
    updateSlide((sl) => { for (const a of p.animations!) sl.animations.push({ ...structuredClone(a), id: uid(), elementId: ids.get(a.elementId) ?? a.elementId }); });
  }
}

export async function handlePaste(dt: DataTransfer | null) {
  const s = S();
  if (!s.deck) return;
  const files = Array.from(dt?.files || []);
  if (files.length) { await insertImageFiles(files); return; }
  const html = dt?.getData('text/html') || '';
  const m = html.match(/data-pp-clip="([\w]+)"/);
  if (m) { const p = readClip(m[1]); if (p) { pastePayload(p); return; } }
  const text = dt?.getData('text/plain') || '';
  if (/^https?:\/\/\S+$/i.test(text.trim())) {
    const u = text.trim();
    if (EMBED_RE.test(u) || MEDIA_LINK_RE.test(u)) { await insertEmbed(u); return; }
    if (/\.(png|jpe?g|gif|webp|svg|avif)(\?|$)/i.test(u)) { await insertImageFromUrl(u); return; }
  }
  if (html.trim() || text.trim()) {
    const body = html.trim() ? sanitizeHtml(html, { keepStyles: false }) : textToHtml(text);
    const el = makeText('', { w: 1000, h: 80 }, { fontSize: 40 });
    el.text = textBody(body, { fontSize: 40 });
    insertElements([cascade(centered(el))]);
  }
}

export function pasteFromMenu() {
  // Menu-invoked paste can't read DataTransfer without permission; try the async API, fall back to internal clipboard.
  const p = readClip();
  if (navigator.clipboard?.read) {
    navigator.clipboard.read().then(async (items) => {
      for (const it of items) {
        const img = it.types.find((t) => t.startsWith('image/'));
        if (img) { const b = await it.getType(img); await insertImageFiles([new File([b], 'Pasted Image', { type: img })]); return; }
        if (it.types.includes('text/html')) {
          const html = await (await it.getType('text/html')).text();
          const m = html.match(/data-pp-clip="([\w]+)"/);
          if (m) { const q = readClip(m[1]); if (q) { pastePayload(q); return; } }
        }
      }
      if (p) pastePayload(p);
    }).catch(() => { if (p) pastePayload(p); });
  } else if (p) pastePayload(p);
}

// ============================================================================
// Text formatting for whole boxes
// ============================================================================

export function setTextStyle(patch: Partial<TextStyle>, key?: string) {
  const props = Object.keys(patch);
  updateElements(S().selection, (e) => {
    const apply = (t: Draft<{ html: string; style: TextStyle }>) => {
      Object.assign(t.style, patch);
      t.html = stripInline(t.html, props);
    };
    if (e.type === 'text') apply(e.text);
    else if (e.type === 'shape' && e.text) apply(e.text);
    else if (e.type === 'table') {
      if (patch.fontFamily) e.style.fontFamily = patch.fontFamily;
      if (patch.fontSize) e.style.fontSize = patch.fontSize;
      if (patch.color) e.style.color = patch.color;
      if (patch.align) e.cells.forEach((r) => r.forEach((c) => { c.align = patch.align; }));
    } else if (e.type === 'chart') {
      if (patch.fontFamily) e.options.fontFamily = patch.fontFamily;
      if (patch.fontSize) e.options.fontSize = patch.fontSize;
      if (patch.color) e.options.color = patch.color;
    }
  }, { key });
}

/** Change the size of all selected text, each part from its own size (for text of mixed sizes). */
export function mapFontSizes(step: (n: number) => number, key?: string) {
  const zoom = new Map(S().selection.map((id) => [id, textZoom(id)])); // shrunk text steps from the size it's shown at
  updateElements(S().selection, (e) => {
    const t = e.type === 'text' || e.type === 'shape' ? e.text : null;
    if (!t) return;
    const fn = (n: number) => step(Math.round(n * (zoom.get(e.id) ?? 1) * 10) / 10);
    t.html = mapHtmlSizes(t.html, t.style, fn);
    t.style.fontSize = fn(t.style.fontSize);
  }, { key });
}

export function setList(type: 'none' | 'ul' | 'ol') {
  updateElements(S().selection, (e) => {
    if (e.type === 'text') e.text.html = setListType(e.text.html, type);
    else if (e.type === 'shape' && e.text) e.text.html = setListType(e.text.html, type);
  });
}

/** Google Slides' Clear Formatting (Ctrl+\\) for whole selected boxes: drop inline styling. */
export function clearFormatting() {
  const props = ['fontFamily', 'fontSize', 'fontWeight', 'italic', 'underline', 'strike', 'color', 'letterSpacing', 'textTransform'];
  updateElements(S().selection, (e) => {
    const t = e.type === 'text' ? e.text : e.type === 'shape' ? e.text : null;
    if (t) t.html = stripInline(t.html, props).replace(/<\/?(sup|sub)>/gi, '');
  });
}

// ---------------- Format painter ----------------

let styleClip: Partial<SlideElement> | null = null;
export function copyStyle() {
  const e = selectedElements()[0];
  if (!e) return;
  const st: Record<string, unknown> = { opacity: e.opacity, shadow: e.shadow };
  if (e.type === 'shape' || e.type === 'text') { st.fill = e.fill; st.stroke = e.stroke; st.textStyle = e.text ? shownStyle(e.text) : undefined; }
  if (e.type === 'image') { st.stroke = e.stroke; st.radius = e.radius; st.filters = e.filters; }
  if (e.type === 'line') { st.stroke = e.stroke; st.startArrow = e.startArrow; st.endArrow = e.endArrow; }
  styleClip = st as Partial<SlideElement>;
  toast('Style copied');
}
export function pasteStyle() {
  if (!styleClip) return;
  const st = styleClip as Record<string, unknown>;
  updateElements(S().selection, (e) => {
    e.opacity = st.opacity as number; e.shadow = st.shadow as never;
    if ((e.type === 'shape' || e.type === 'text') && st.fill) {
      e.fill = structuredClone(st.fill) as never;
      e.stroke = structuredClone(st.stroke) as never;
      if (st.textStyle && e.text) { Object.assign(e.text.style, st.textStyle); e.text.html = stripInline(e.text.html, Object.keys(st.textStyle as object)); }
    }
    if (e.type === 'image' && 'radius' in st) { e.stroke = structuredClone(st.stroke) as never; e.radius = st.radius as number; e.filters = st.filters as never; }
    if (e.type === 'line' && st.stroke) { e.stroke = structuredClone(st.stroke) as never; e.startArrow = st.startArrow as never; e.endArrow = st.endArrow as never; }
  });
}
export const hasStyleClip = () => !!styleClip;

// ============================================================================
// Slides
// ============================================================================

export function addSlide(layoutId?: string) {
  const s = S();
  const d = s.deck!;
  const cur = currentSlide();
  const layout = layoutId || (cur?.layout && cur.layout !== 'title' ? cur.layout : 'titleBullets');
  const sl = makeSlide(layout, d.width, d.height, d.theme);
  const at = d.slides.findIndex((x) => x.id === s.slideId) + 1;
  update((dd) => { dd.slides.splice(at, 0, sl as Draft<Slide>); });
  setSlide(sl.id);
}

/** Duplicate slides keeping element ids — the basis for Morph. */
export function duplicateSlides(ids?: string[]) {
  const s = S();
  const list = ids ?? (s.slideSelection.length ? s.slideSelection : [s.slideId]);
  const d = s.deck!;
  const sorted = list.map((id) => d.slides.findIndex((x) => x.id === id)).filter((i) => i >= 0).sort((a, b) => a - b);
  if (!sorted.length) return;
  const copies = sorted.map((i) => ({ ...structuredClone(d.slides[i]), id: uid() }));
  update((dd) => { dd.slides.splice(sorted[sorted.length - 1] + 1, 0, ...(copies as Draft<Slide>[])); });
  setSlide(copies[0].id);
  useEditor.setState({ slideSelection: copies.map((c) => c.id) });
}

export function deleteSlides(ids?: string[]) {
  const s = S();
  const d = s.deck!;
  const list = new Set(ids ?? (s.slideSelection.length ? s.slideSelection : [s.slideId]));
  if (list.size >= d.slides.length) { toast('A presentation needs at least one slide.'); return; }
  const idx = d.slides.findIndex((x) => x.id === s.slideId);
  update((dd) => { dd.slides = dd.slides.filter((x) => !list.has(x.id)); });
  const remaining = deck().slides;
  // stay on this slide, or go to the one that took its place
  if (!list.has(s.slideId)) { useEditor.setState({ slideSelection: [s.slideId] }); return; }
  const at = d.slides.slice(0, idx).filter((x) => !list.has(x.id)).length;
  setSlide(remaining[Math.min(at, remaining.length - 1)].id);
}

export function moveSlides(ids: string[], toIndex: number) {
  const set = new Set(ids);
  update((d) => {
    const moving = d.slides.filter((s) => set.has(s.id));
    const before = d.slides.slice(0, toIndex).filter((s) => !set.has(s.id)).length;
    const rest = d.slides.filter((s) => !set.has(s.id));
    rest.splice(before, 0, ...moving);
    d.slides = rest;
  });
}

export function toggleSlideHidden(ids?: string[]) {
  const s = S();
  const list = new Set(ids ?? (s.slideSelection.length ? s.slideSelection : [s.slideId]));
  const any = s.deck!.slides.some((x) => list.has(x.id) && !x.hidden);
  update((d) => { d.slides.forEach((x) => { if (list.has(x.id)) x.hidden = any; }); });
}

export function applyLayout(layoutId: string) {
  const d = deck();
  const fresh = makeSlide(layoutId, d.width, d.height, d.theme);
  updateSlide((s) => {
    // Keep content of placeholders that exist in both; add new placeholders; keep non-placeholder content.
    const keep = s.elements.filter((e) => !e.placeholder);
    // Queue of existing placeholders per role, in order (two-column layouts have two bodies).
    const byRole = new Map<string, SlideElement[]>();
    for (const e of s.elements) if (e.placeholder) (byRole.get(e.placeholder) || byRole.set(e.placeholder, []).get(e.placeholder)!).push(e as SlideElement);
    const next: SlideElement[] = [];
    for (const f of fresh.elements) {
      const old = f.placeholder ? byRole.get(f.placeholder)?.shift() : undefined;
      if (old && old.type === 'text' && f.type === 'text') next.push({ ...f, id: old.id, text: { ...f.text, html: old.text.html } });
      else if (old && old.type !== 'text') next.push(old); // e.g. a replaced photo placeholder: keep it
      else next.push(f);
    }
    // Leftover placeholders with real content are kept rather than silently deleted.
    for (const rest of byRole.values()) for (const e of rest) if (e.type === 'shape' && e.placeholder === 'media') continue; else if (e.type !== 'text' || e.text.html.replace(/<[^>]+>/g, '').trim()) next.push(e);
    s.elements = [...next, ...(keep as SlideElement[])] as Draft<SlideElement>[];
    const ids = collectIds(s.elements as SlideElement[]); // builds can be on objects inside groups
    s.animations = s.animations.filter((a) => ids.has(a.elementId));
    s.layout = layoutId;
  });
}

export function setTransition(patch: Partial<Slide['transition']>, slideIds?: string[], key?: string) {
  const s = S();
  const ids = slideIds ?? (s.slideSelection.length ? s.slideSelection : [s.slideId]);
  const set = new Set(ids);
  update((d) => {
    d.slides.forEach((sl) => {
      if (!set.has(sl.id)) return;
      if (patch.type && patch.type !== sl.transition.type && patch.duration == null) {
        sl.transition.duration = TRANSITION_DEFAULT_DURATION[patch.type] ?? 1000;
      }
      Object.assign(sl.transition, patch);
    });
  }, { key: key ?? 'transition:' + Object.keys(patch).join() });
}

export function applyTransitionToAll() {
  const t = currentSlide()?.transition ?? DEFAULT_TRANSITION;
  update((d) => { d.slides.forEach((s) => { s.transition = { ...t }; }); });
  toast('Transition applied to all slides');
}

// ============================================================================
// Animations
// ============================================================================

export function addAnimation(kind: Animation['kind'], effect: string) {
  const els = selectedElements();
  if (!els.length) return;
  const added: Animation[] = els.map((e, i) => makeAnimation(e.id, kind, effect, {
    trigger: i === 0 ? 'click' : 'with',
    direction: effect === 'flyIn' || effect === 'flyOut' || effect === 'floatIn' || effect === 'genie' || effect === 'genieOut' ? 'down' : 'left',
    amount: effect === 'spin' ? 360 : effect === 'growShrink' ? 1.5 : effect === 'transparency' ? 0.4 : undefined,
    path: kind === 'motion' ? [{ x: 300, y: 0 }] : undefined,
  }));
  updateSlide((s) => { s.animations.push(...added); });
  useEditor.setState({ selectedAnimId: added[0].id });
}

// ============================================================================
// Interactivity (hover / click reactions, branching)
// ============================================================================

export function addInteraction(elId: string, trigger: InteractTrigger, effect: string) {
  const ix = makeInteraction(trigger, effect);
  updateElements([elId], (x) => { (x.interactions ||= []).push(ix as Draft<Interaction>); });
}

export function updateInteraction(elId: string, ixId: string, patch: Partial<Interaction>, key?: string) {
  updateElements([elId], (x) => { const i = x.interactions?.find((y) => y.id === ixId); if (i) Object.assign(i, patch); }, { key: key ?? 'ix:' + ixId });
}

export function removeInteraction(elId: string, ixId: string) {
  updateElements([elId], (x) => {
    x.interactions = x.interactions?.filter((y) => y.id !== ixId);
    if (!x.interactions?.length) delete x.interactions;
  });
}

/** A small "Back" button that returns to the slide that linked here (branch slides). */
export function insertBackButton() {
  const d = deck();
  const el = makeShape('roundRect', {
    name: 'Back Button', x: 60, y: d.height - 150, w: 220, h: 84, adj: 0.5,
    fill: { type: 'solid', color: '@accent1' },
    text: textBody('← Back', { fontSize: 34, fontWeight: 600, color: '#ffffff', align: 'center' }, { vAlign: 'middle', autofit: 'none' }),
    link: { kind: 'back' },
    interactions: [makeInteraction('hover', 'lift')],
  });
  insertElements([el]);
}

export function updateAnimation(id: string, patch: Partial<Animation>, key?: string) {
  updateSlide((s) => { const a = s.animations.find((x) => x.id === id); if (a) Object.assign(a, patch); }, { key: key ?? 'anim:' + id });
}

export function removeAnimation(id: string) {
  updateSlide((s) => { s.animations = s.animations.filter((a) => a.id !== id); });
  if (S().selectedAnimId === id) useEditor.setState({ selectedAnimId: null });
}

export function moveAnimation(id: string, toIndex: number) {
  updateSlide((s) => {
    const i = s.animations.findIndex((a) => a.id === id);
    if (i < 0) return;
    const [a] = s.animations.splice(i, 1);
    s.animations.splice(Math.max(0, Math.min(toIndex, s.animations.length)), 0, a);
  });
}

// ============================================================================
// Theme
// ============================================================================

export function setTheme(themeId: string) {
  const t = THEMES.find((x) => x.id === themeId);
  if (!t) return;
  update((d) => { d.theme = structuredClone(t) as Draft<Theme>; });
}

export function setSlideSize(ratio: '16:9' | '4:3') {
  const W = ratio === '16:9' ? 1920 : 1440;
  const d = deck();
  if (d.width === W) return;
  const dx = (W - d.width) / 2;
  update((dd) => {
    dd.width = W;
    dd.slides.forEach((s) => s.elements.forEach((e) => { e.x += dx; }));
  });
}

export function setDeckSetting<K extends keyof DeckSettings>(k: K, v: DeckSettings[K]) {
  update((d) => { d.settings[k] = v; });
}

export const updateDeck = update;

export function renameSelection(name: string) {
  updateElements(S().selection, (e) => { e.name = name; });
}
