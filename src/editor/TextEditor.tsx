import { useEffect, useLayoutEffect, useRef } from 'react';
import type { SlideElement, TextAlign, TextBody, TextStyle, Theme } from '../model/types';
import { alignSelf, fitZoom, textBoxStyle, textContentStyle } from '../render/TextView';
import { textInset } from '../model/shapes';
import { fieldBody, sliderOf } from '../engine/slider';
import { elementTransform } from '../render/ElementView';
import { updateElements, useEditor, findSlide, update } from '../store/editor';
import { sanitizeHtml } from '../render/sanitize';
import { htmlToText, resolveColor, resolveFont } from '../model/util';
import { useFontEpoch } from '../render/fontLoad';
import { stripInline } from './textOps';
import { alignRange, blocksToRuns, coversAll, decorateRuns, mapHtmlSizes, pointAt, posOf, rangeFormat, styleRange, textZoom, type CharKey, type TextFormat } from './textFormat';
import { promptDialog } from '../ui/Dialog';
import { findDeep } from '../model/groupGeom';

// ---------------- Active editor bridge (for the inspector / toolbar) ----------------

let active: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
export const getActiveEditor = () => active;
export function onEditorSelection(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
let emitQueued = false;
const emit = () => {
  if (emitQueued) return;
  emitQueued = true;
  requestAnimationFrame(() => { emitQueued = false; listeners.forEach((f) => f()); });
};

let pendingCaret: { x: number; y: number } | null = null;
export function setPendingCaret(p: { x: number; y: number } | null) { pendingCaret = p; }

let formatting = false; // execCommand fires input events of its own
let lastRange: Range | null = null;

function restoreFocus() {
  if (!active) return false;
  if (document.activeElement !== active) {
    active.focus({ preventScroll: true });
    if (lastRange && active.contains(lastRange.startContainer)) {
      const sel = getSelection()!;
      sel.removeAllRanges();
      sel.addRange(lastRange);
    }
  }
  return true;
}

/** The box being edited. */
function editedBody(): { id: string; body: TextBody; theme: Theme } | null {
  const st = useEditor.getState();
  const slide = st.deck && findSlide(st.deck, st.slideId);
  const el = active && st.editingId && slide ? findDeep(slide.elements, st.editingId) : undefined;
  const body = el && (el.type === 'text' || el.type === 'shape') ? el.text : null;
  return body && st.deck ? { id: el!.id, body, theme: st.deck.theme } : null;
}

/** The selection in the text, also while a field in the inspector has the focus. */
function currentRange(): Range | null {
  if (!active) return null;
  // while the focus is elsewhere the page's own selection may have been reset
  const kept = lastRange && active.contains(lastRange.startContainer) ? lastRange : null;
  if (kept && document.activeElement !== active) return kept;
  const sel = getSelection();
  if (sel?.rangeCount) {
    const r = sel.getRangeAt(0);
    if (active.contains(r.startContainer) && active.contains(r.endContainer)) return r.cloneRange();
  }
  if (kept) return kept;
  const r = document.createRange();
  r.selectNodeContents(active);
  r.collapse(false);
  return r;
}

type Span = [number, number];
const savePos = (): Span | null => {
  const r = currentRange();
  return r && active ? [posOf(active, r.startContainer, r.startOffset), posOf(active, r.endContainer, r.endOffset)] : null;
};
function restorePos(p: Span | null) {
  if (!active || !p) return;
  const r = document.createRange();
  r.setStart(...pointAt(active, p[0]));
  if (p[1] > p[0]) r.setEnd(...pointAt(active, p[1])); else r.collapse(true);
  lastRange = r;
  // leave the focus where it is (e.g. in the size field)
  if (document.activeElement === active) { const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(r.cloneRange()); }
}

const changed = () => { active?.dispatchEvent(new Event('input', { bubbles: true })); emit(); };

/** Change the base style of the box being edited; the editor picks the new text up from the store. */
function setBoxStyle(patch: Partial<TextStyle>) {
  const cur = editedBody();
  if (!cur) return;
  updateElements([cur.id], (e) => {
    const t = e.type === 'text' || e.type === 'shape' ? e.text : null;
    if (t) { Object.assign(t.style, patch); t.html = stripInline(t.html, Object.keys(patch)); }
  }, { key: 'text:' + cur.id });
  emit();
}

const TOGGLES: Record<string, 'bold' | 'italic' | 'underline' | 'strike'> = { bold: 'bold', italic: 'italic', underline: 'underline', strikeThrough: 'strike' };

/** Run a formatting command on the current text selection. */
export function execFormat(cmd: string, value?: string) {
  if (!restoreFocus() || !active) return;
  const cur = editedBody(), range = currentRange(), t = TOGGLES[cmd];
  if (t && cur && range && !range.collapsed) {
    if (coversAll(active, range)) {
      const f = rangeFormat(active, range, cur.body.style);
      setBoxStyle(t === 'bold' ? { fontWeight: (f.fontWeight ?? 0) >= 600 ? 400 : 700 } : { [t]: !f[t] });
      return;
    }
    if ((t === 'underline' || t === 'strike') && cur.body.style[t]) {
      // the whole box is underlined: that can only be switched off for part of it once the text carries it
      const pos = savePos();
      decorateRuns(active, t === 'underline' ? 'underline' : 'line-through');
      active.style.textDecoration = (t === 'underline' ? cur.body.style.strike && 'line-through' : cur.body.style.underline && 'underline') || 'none';
      restorePos(pos);
      const html = active.innerHTML;
      updateElements([cur.id], (e) => { const b = e.type === 'text' || e.type === 'shape' ? e.text : null; if (b) { b.style[t] = false; b.html = html; } }, { key: 'text:' + cur.id });
    }
  }
  formatting = true;
  try {
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(cmd, false, value);
    changed();
  } finally { formatting = false; }
}

function styleSelection(key: CharKey, value: (f: TextFormat) => string, whole: () => void) {
  const cur = editedBody(), range = currentRange();
  if (!active || !cur || !range) return;
  const pos = savePos();
  if (!styleRange(active, range, key, cur.body.style, value)) { whole(); return; }
  restorePos(pos);
  changed();
}

/** Set size, font, weight or colour of the selected text (with just a caret: of the text it is in). */
// Sizes are the ones shown: in shrunk text a part is set relative to the rest, while one size for the
// whole box is set as is and shrinks further only if it still doesn't fit.
export function applyTextStyle<K extends CharKey>(key: K, value: TextStyle[K]) {
  const theme = editedBody()?.theme;
  if (!theme) return;
  const css = key === 'fontSize' ? `${(value as number) / textZoom(editedBody()!.id)}px` : key === 'fontFamily' ? resolveFont(value as string, theme) : key === 'color' ? resolveColor(value as string, theme) : String(value);
  styleSelection(key, () => css, () => setBoxStyle({ [key]: value }));
}

/** Change the selected text's size, each part from its own size. */
export function mapTextSizes(step: (n: number) => number) {
  const id = editedBody()?.id;
  if (!id) return;
  const zoom = textZoom(id);
  const fn = (n: number) => step(Math.round(n * zoom * 10) / 10);
  styleSelection('fontSize', (f) => `${fn(f.fontSize!) / zoom}px`, () => {
    const cur = editedBody()!;
    updateElements([cur.id], (e) => {
      const t = e.type === 'text' || e.type === 'shape' ? e.text : null;
      if (t) { t.html = mapHtmlSizes(t.html, t.style, fn); t.style.fontSize = fn(t.style.fontSize); }
    }, { key: 'text:' + cur.id });
    emit();
  });
}

export function alignText(align: TextAlign) {
  const range = currentRange();
  if (!active || !range) return;
  if (alignRange(active, range, align)) changed(); else setBoxStyle({ align });
}

export function clearTextFormat() {
  if (!restoreFocus() || !active) return;
  const range = currentRange();
  if (range && !range.collapsed) { const pos = savePos(); blocksToRuns(active, range); restorePos(pos); }
  execFormat('removeFormat');
}

export function focusEditor() { restoreFocus(); }

export type SelFormat = TextFormat & { list: 'ul' | 'ol' | 'none' };

export function selectionFormat(): SelFormat | null {
  const cur = editedBody(), range = currentRange();
  if (!active || !cur || !range) return null;
  const f = rangeFormat(active, range, cur.body.style);
  if (range.collapsed && document.activeElement === active) {
    // formatting switched on at the caret for what is typed next
    const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
    const bold = q('bold');
    if (bold !== (f.fontWeight! >= 600)) f.fontWeight = bold ? 700 : 400;
    f.italic = q('italic'); f.underline = q('underline'); f.strike = q('strikeThrough');
  }
  const at = range.startContainer;
  const li = ((at.nodeType === 1 ? at : at.parentElement) as HTMLElement).closest('li');
  return { ...f, list: li && active.contains(li) ? (li.parentElement?.tagName === 'OL' ? 'ol' : 'ul') : 'none' };
}

export async function insertLinkAtSelection() {
  const range = currentRange()?.cloneRange() ?? null;
  const url = await promptDialog('Add Link', 'https://', 'https://example.com', 'Viewers can click the selected text during the presentation.');
  if (!url || !range || !active) return;
  active.focus({ preventScroll: true });
  const s2 = getSelection()!;
  s2.removeAllRanges(); s2.addRange(range);
  const href = /^(https?:|mailto:)/i.test(url) ? url : 'https://' + url;
  if (range.collapsed) execFormat('insertHTML', `<a href="${href.replace(/"/g, '&quot;')}">${href.replace(/</g, '&lt;')}</a>`);
  else execFormat('createLink', href);
}

// ---------------- Component ----------------

interface Snap { html: string; style: TextStyle; pos: Span | null }
interface Props { el: SlideElement; body: TextBody; theme: Theme }

export function TextEditor({ el, body, theme }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Captured per instance so StrictMode's double effect run doesn't lose the click position.
  const caretRef = useRef(pendingCaret);
  const id = el.id;
  // The slide this text is on: by the time the editor closes, another slide (often a duplicate with the same ids) may be showing.
  const sid = useRef(useEditor.getState().slideId).current;
  const inset = el.type === 'shape' ? textInset(el.shape) : undefined;

  const fontEpoch = useFontEpoch();
  const shown = useRef(body.html); // the HTML the editable holds
  // Undo inside the text. The browser's own undo doesn't know about formatting applied from the inspector.
  const hist = useRef<{ past: Snap[]; now: Snap; future: Snap[]; time: number; kind: string }>({ past: [], now: { html: body.html, style: body.style, pos: null }, future: [], time: 0, kind: '' });
  const typing = useRef(false);
  const fit = () => { if (body.autofit === 'shrink') fitZoom(ref.current!, fieldBody(el) ?? body, el.h, inset); else ref.current!.style.zoom = ''; };

  useLayoutEffect(() => {
    const n = ref.current!;
    n.innerHTML = body.html;
    shown.current = body.html;
    fit(); // before placing the caret where it was clicked
    active = n;
    lastRange = null;
    n.focus({ preventScroll: true });
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* ignore */ }
    const sel = getSelection()!;
    const caret = caretRef.current;
    pendingCaret = null;
    let placed = false;
    if (caret && caret.x === -1) {
      const r = document.createRange(); r.selectNodeContents(n); sel.removeAllRanges(); sel.addRange(r); placed = true;
    } else if (caret) {
      const doc = document as Document & { caretRangeFromPoint?(x: number, y: number): Range | null; caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
      let r: Range | null = null;
      if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(caret.x, caret.y);
      else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(caret.x, caret.y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); } }
      // Clicked beside the text (e.g. left of centered text): snap to the nearest line of glyphs.
      if (!r || !n.contains(r.startContainer) || r.startContainer.nodeType !== 3) {
        const blocks = Array.from(n.querySelectorAll('p, li')).filter((b) => !b.querySelector('p, li'));
        let best: { rect: DOMRect; el: Element } | null = null, bestD = Infinity;
        for (const el of blocks) {
          const rr = document.createRange(); rr.selectNodeContents(el);
          for (const rect of Array.from(rr.getClientRects())) {
            const dy = caret.y < rect.top ? rect.top - caret.y : caret.y > rect.bottom ? caret.y - rect.bottom : 0;
            if (dy < bestD) { bestD = dy; best = { rect, el }; }
          }
        }
        if (best) {
          const x = Math.max(best.rect.left + 1, Math.min(best.rect.right - 1, caret.x));
          const y = best.rect.top + best.rect.height / 2;
          let r2: Range | null = null;
          if (doc.caretRangeFromPoint) r2 = doc.caretRangeFromPoint(x, y);
          else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); if (p) { r2 = document.createRange(); r2.setStart(p.offsetNode, p.offset); } }
          if (r2 && n.contains(r2.startContainer)) r = r2;
          else { r = document.createRange(); r.selectNodeContents(best.el); r.collapse(caret.x < best.rect.left + best.rect.width / 2); }
        }
      }
      if (r && n.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); placed = true; }
    }
    if (!placed) {
      const r = document.createRange();
      // New default text gets fully selected so typing replaces it; otherwise caret at the end of the last line.
      const txt = htmlToText(body.html).trim();
      if (txt === 'Text' || txt === '') r.selectNodeContents(n);
      else {
        const blocks = n.querySelectorAll('p, li');
        const last = blocks[blocks.length - 1] || n;
        r.selectNodeContents(last);
        r.collapse(false);
      }
      sel.removeAllRanges(); sel.addRange(r);
    }
    emit();
    return () => {
      if (active === n) { active = null; lastRange = null; }
      // Final commit with sanitized HTML; remove empty plain text boxes.
      const html = sanitizeHtml(n.innerHTML);
      const empty = !htmlToText(html).trim();
      const st = useEditor.getState();
      const slide = st.deck && findSlide(st.deck, sid);
      const cur = slide ? findDeep(slide.elements, id) : undefined;
      const stored = cur?.type === 'text' || cur?.type === 'shape' ? cur.text?.html : undefined;
      if (stored !== shown.current) { emit(); return; } // changed from outside as the editor closed (Undo): that wins
      const topLevel = !!slide?.elements.some((e) => e.id === id);
      if (cur?.type === 'text' && empty && !cur.placeholder && !sliderOf(cur.input) && topLevel) {
        update((d) => {
          const s = findSlide(d, sid);
          if (s) { s.elements = s.elements.filter((e) => e.id !== id); s.animations = s.animations.filter((a) => a.elementId !== id); }
        }, { key: 'text:' + id });
        useEditor.setState({ selection: st.selection.filter((x) => x !== id) });
      } else if (cur && html !== stored) {
        update((d) => { const s = findSlide(d, sid), e = s && findDeep(s.elements as SlideElement[], id); if ((e?.type === 'text' || e?.type === 'shape') && e.text) e.text.html = html; }, { key: 'text:' + id });
      }
      emit();
    };
  }, [id]); // eslint-disable-line

  // The text was changed from outside (inspector, menus, undo): show it, keeping the selection.
  useLayoutEffect(() => {
    const n = ref.current!;
    if (body.html !== shown.current) {
      const pos = (hist.current.now.html === body.html && hist.current.now.pos) || savePos();
      n.innerHTML = body.html;
      shown.current = body.html;
      restorePos(pos);
      emit();
    }
    const h = hist.current;
    if (body.html === h.now.html && body.style === h.now.style) return;
    const now = performance.now();
    // a burst of typing is one step, and so is dragging a colour or slider
    const kind = typing.current ? 'typing' : 'format';
    typing.current = false;
    if (now - h.time > 500 || !h.past.length || kind !== h.kind) h.past = [...h.past, h.now].slice(-200);
    h.time = now; h.kind = kind;
    h.now = { html: body.html, style: body.style, pos: savePos() };
    h.future = [];
  }, [body.html, body.style]);

  useLayoutEffect(fit, [body, el.h, el.w, body.autofit === 'shrink' && fontEpoch]); // eslint-disable-line

  const timeTravel = (dir: 'past' | 'future') => {
    const h = hist.current;
    const to = h[dir][h[dir].length - 1];
    if (!to) return;
    h[dir] = h[dir].slice(0, -1);
    const other = dir === 'past' ? 'future' : 'past';
    h[other] = [...h[other], h.now];
    h.now = to; h.time = 0;
    updateElements([id], (e) => { const t = e.type === 'text' || e.type === 'shape' ? e.text : null; if (t) { t.html = to.html; t.style = to.style; } }, { key: 'text:' + id });
    emit();
  };
  const travel = useRef(timeTravel);
  travel.current = timeTravel;
  useEffect(() => {
    const n = ref.current!;
    const before = (e: InputEvent) => {
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
      e.preventDefault();
      travel.current(e.inputType === 'historyUndo' ? 'past' : 'future');
    };
    n.addEventListener('beforeinput', before);
    return () => n.removeEventListener('beforeinput', before);
  }, []);

  useEffect(() => {
    const onSel = () => {
      if (active && document.activeElement === active) {
        const sel = getSelection();
        if (sel && sel.rangeCount && active.contains(sel.getRangeAt(0).startContainer)) lastRange = sel.getRangeAt(0).cloneRange();
        emit();
      }
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);

  const onInput = (ev: React.FormEvent) => {
    typing.current = ev.nativeEvent.isTrusted && !formatting;
    const n = ref.current!;
    // Normalize stray top-level text/divs that browsers sometimes create.
    if (!n.firstElementChild || n.firstChild?.nodeType === 3) {
      const html = n.innerHTML;
      if (!/^<(p|ul|ol)/i.test(html.trim())) {
        const sel = getSelection();
        const off = sel?.anchorOffset ?? 0;
        n.innerHTML = `<p>${html || '<br>'}</p>`;
        const t = n.querySelector('p')!.firstChild;
        if (t && sel) { const r = document.createRange(); r.setStart(t, Math.min(off, t.textContent?.length ?? 0)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
      }
    }
    const html = n.innerHTML;
    shown.current = html;
    updateElements([id], (e) => { if (e.type === 'text') e.text.html = html; else if (e.type === 'shape' && e.text) e.text.html = html; }, { key: 'text:' + id });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Shortcuts not handled here (size, alignment, lists, save…) go on to the app's own list, which knows what is safe while typing.
    const own = ['z', 'y', 'k'].includes(e.key.toLowerCase()) || ['KeyB', 'KeyI', 'KeyU'].includes(e.code);
    if (own || !(e.metaKey || e.ctrlKey || (e.altKey && e.shiftKey))) e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      useEditor.setState({ editingId: null, selection: [id] });
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const inList = (getSelection()?.anchorNode?.parentElement as HTMLElement | null)?.closest?.('li');
      if (inList) execFormat(e.shiftKey ? 'outdent' : 'indent');
      else execFormat('insertText', '\t');
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || (e.key.toLowerCase() === 'y' && !e.shiftKey))) { e.preventDefault(); timeTravel(e.key.toLowerCase() === 'z' && !e.shiftKey ? 'past' : 'future'); return; }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); insertLinkAtSelection(); }
    // Consistent B / I / U across browsers & platforms (not all map these natively).
    if (mod && !e.altKey && !e.shiftKey) {
      const k = e.code === 'KeyB' ? 'bold' : e.code === 'KeyI' ? 'italic' : e.code === 'KeyU' ? 'underline' : null;
      if (k) { e.preventDefault(); execFormat(k); }
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    if (html && !/data-pp-clip/.test(html)) {
      // keep basic structure + bold/italic, drop foreign fonts/colors
      document.execCommand('insertHTML', false, sanitizeHtml(html, { keepStyles: false }));
    } else document.execCommand('insertText', false, text);
  };

  const box = textBoxStyle(fieldBody(el) ?? body, el.w, el.h, inset);
  // a tight box can be wider than its text when it has a slider: keep the text where it's shown
  if (body.autofit === 'hug' && sliderOf(el.input)) box.alignItems = alignSelf(body.style.align);
  const content = textContentStyle(body, theme);

  return (
    <div className="text-editor-host" data-edit={id} style={{ position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, transform: elementTransform({ rot: el.rot, flipH: false, flipV: false }), zIndex: 5 }}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div style={box}>
        <div
          ref={ref}
          className="tb editing"
          style={{ ...content, minHeight: '1.2em', cursor: 'text', caretColor: 'auto' }}
          contentEditable
          suppressContentEditableWarning
          spellCheck
          onInput={onInput}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onCopy={(e) => e.stopPropagation()}
          onCut={(e) => e.stopPropagation()}
        />
      </div>
    </div>
  );
}
