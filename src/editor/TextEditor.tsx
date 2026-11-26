import { useEffect, useLayoutEffect, useRef } from 'react';
import type { SlideElement, TextBody, Theme } from '../model/types';
import { textBoxStyle, textContentStyle } from '../render/TextView';
import { textInset } from '../model/shapes';
import { elementTransform } from '../render/ElementView';
import { updateElements, useEditor, findSlide, update } from '../store/editor';
import { sanitizeHtml } from '../render/sanitize';
import { htmlToText } from '../model/util';
import { promptDialog } from '../ui/Dialog';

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

/** Run a formatting command on the current text selection. */
export function execFormat(cmd: string, value?: string) {
  if (!restoreFocus()) return;
  document.execCommand('styleWithCSS', false, 'true');
  document.execCommand(cmd, false, value);
  active?.dispatchEvent(new Event('input', { bubbles: true }));
  emit();
}

/** Apply an inline CSS property to the selection (font size, family, letter spacing…). */
export function applyInlineStyle(prop: 'font-size' | 'font-family' | 'letter-spacing' | 'font-weight', value: string) {
  if (!restoreFocus() || !active) return;
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return;
  if (sel.isCollapsed) {
    // Nothing selected: apply to the whole paragraph at the caret? Apply to whole box for predictability.
    const range = document.createRange();
    range.selectNodeContents(active);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  document.execCommand('styleWithCSS', false, 'true');
  // Use a marker size, then replace with our value.
  document.execCommand('fontSize', false, '7');
  active.querySelectorAll<HTMLElement>('font[size="7"], span[style*="xxx-large"], span[style*="-webkit-xxx-large"]').forEach((n) => {
    let span: HTMLElement = n;
    if (n.tagName === 'FONT') { span = document.createElement('span'); span.append(...Array.from(n.childNodes)); n.replaceWith(span); }
    span.style.removeProperty('font-size');
    span.style.setProperty(prop, value);
    // clear conflicting nested overrides
    span.querySelectorAll<HTMLElement>('[style]').forEach((c) => c.style.removeProperty(prop));
  });
  active.dispatchEvent(new Event('input', { bubbles: true }));
  emit();
}

export interface SelFormat { bold: boolean; italic: boolean; underline: boolean; strike: boolean; fontSize: number | null; fontFamily: string | null; color: string | null; align: string | null; list: 'ul' | 'ol' | 'none' }

export function selectionFormat(): SelFormat | null {
  if (!active) return null;
  const sel = getSelection();
  let node: Node | null = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  if (!node || !active.contains(node)) node = lastRange && active.contains(lastRange.startContainer) ? lastRange.startContainer : active;
  const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement;
  const cs = getComputedStyle(el);
  const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
  const zoom = 1;
  const li = el.closest('li');
  return {
    bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
    fontSize: Math.round(parseFloat(cs.fontSize) * zoom * 10) / 10,
    fontFamily: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
    color: cs.color,
    align: cs.textAlign === 'start' ? 'left' : cs.textAlign,
    list: li ? (li.parentElement?.tagName === 'OL' ? 'ol' : 'ul') : 'none',
  };
}

export async function insertLinkAtSelection() {
  const sel = getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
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

interface Props { el: SlideElement; body: TextBody; theme: Theme }

export function TextEditor({ el, body, theme }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const id = el.id;
  const inset = el.type === 'shape' ? textInset(el.shape) : undefined;

  useLayoutEffect(() => {
    const n = ref.current!;
    n.innerHTML = body.html;
    active = n;
    n.focus({ preventScroll: true });
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* ignore */ }
    const sel = getSelection()!;
    const caret = pendingCaret;
    pendingCaret = null;
    let placed = false;
    if (caret && caret.x === -1) {
      const r = document.createRange(); r.selectNodeContents(n); sel.removeAllRanges(); sel.addRange(r); placed = true;
    } else if (caret) {
      const doc = document as Document & { caretRangeFromPoint?(x: number, y: number): Range | null; caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
      let r: Range | null = null;
      if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(caret.x, caret.y);
      else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(caret.x, caret.y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); } }
      if (r && n.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); placed = true; }
    }
    if (!placed) {
      const r = document.createRange();
      r.selectNodeContents(n);
      // New default text gets fully selected so typing replaces it.
      const txt = htmlToText(body.html).trim();
      if (!(txt === 'Text' || txt === '')) r.collapse(false);
      sel.removeAllRanges(); sel.addRange(r);
    }
    emit();
    return () => {
      if (active === n) { active = null; lastRange = null; }
      // Final commit with sanitized HTML; remove empty plain text boxes.
      const html = sanitizeHtml(n.innerHTML);
      const empty = !htmlToText(html).trim();
      const st = useEditor.getState();
      const slide = st.deck && findSlide(st.deck, st.slideId);
      const cur = slide?.elements.find((e) => e.id === id);
      if (cur?.type === 'text' && empty && !cur.placeholder) {
        update((d) => {
          const s = findSlide(d, st.slideId);
          if (s) { s.elements = s.elements.filter((e) => e.id !== id); s.animations = s.animations.filter((a) => a.elementId !== id); }
        }, { key: 'text:' + id });
        useEditor.setState({ selection: st.selection.filter((x) => x !== id) });
      } else if (cur) {
        updateElements([id], (e) => { if (e.type === 'text') e.text.html = html; else if (e.type === 'shape' && e.text) e.text.html = html; }, { key: 'text:' + id });
      }
      emit();
    };
  }, [id]); // eslint-disable-line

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

  const onInput = () => {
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
    updateElements([id], (e) => { if (e.type === 'text') e.text.html = html; else if (e.type === 'shape' && e.text) e.text.html = html; }, { key: 'text:' + id });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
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
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); insertLinkAtSelection(); }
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

  const box = textBoxStyle(body, el.w, el.h, inset);
  const content = textContentStyle(body, theme);

  return (
    <div className="text-editor-host" style={{ position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, transform: elementTransform({ rot: el.rot, flipH: false, flipV: false }), zIndex: 5 }}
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
