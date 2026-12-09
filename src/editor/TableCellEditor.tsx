import { useLayoutEffect, useRef, useState } from 'react';
import type { SlideElement, TableElement, Theme } from '../model/types';
import { elementTransform } from '../render/ElementView';
import { findSlide, update, updateElements, useEditor } from '../store/editor';
import { findDeep } from '../model/groupGeom';
import { sanitizeHtml } from '../render/sanitize';
import { resolveColor, resolveFont } from '../model/util';

// Edits one table cell in place: a contentEditable positioned exactly over the
// cell (measured from the rendered <td>), so wrapping and row growth match.

export function TableCellEditor({ el, r, c, theme, stage }: { el: TableElement; r: number; c: number; theme: Theme; stage: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const cell = el.cells[r]?.[c];
  const sid = useRef(useEditor.getState().slideId).current; // another slide may be showing when the editor closes
  const shown = useRef('');

  const measure = () => {
    const td = stage?.querySelector<HTMLElement>(`[data-el="${el.id}"] td[data-rc="${r}:${c}"]`);
    if (!td) return;
    const n = { x: td.offsetLeft, y: td.offsetTop, w: td.offsetWidth, h: td.offsetHeight };
    setRect((r) => (r && r.x === n.x && r.y === n.y && r.w === n.w && r.h === n.h ? r : n));
  };

  useLayoutEffect(() => {
    measure();
    const n = ref.current;
    if (!n || !cell) return;
    n.innerHTML = cell.html;
    shown.current = cell.html;
    n.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(n);
    range.collapse(false);
    const sel = getSelection()!;
    sel.removeAllRanges(); sel.addRange(range);
    return () => {
      const html = sanitizeHtml(n.innerHTML);
      const find = (els: SlideElement[]) => { const e = findDeep(els, el.id); return e?.type === 'table' ? e.cells[r]?.[c] : undefined; };
      const deck = useEditor.getState().deck, s = deck && findSlide(deck, sid);
      // changed from outside as the editor closed (Undo, a deleted row): leave it
      if (!s || find(s.elements)?.html !== shown.current || html === shown.current) return;
      update((d) => { const ds = findSlide(d, sid), x = ds && find(ds.elements as SlideElement[]); if (x) x.html = html; }, { key: `cell:${el.id}` });
    };
  }, [el.id, r, c]); // eslint-disable-line

  useLayoutEffect(() => { measure(); });

  if (!cell) return null;
  const st = el.style;
  const header = (st.headerRow && r === 0) || (st.headerCol && c === 0);

  const go = (dr: number, dc: number) => {
    let nr = r, nc = c;
    do {
      nc += dc; nr += dr;
      if (nc >= el.cols.length) { nc = 0; nr++; }
      if (nc < 0) { nc = el.cols.length - 1; nr--; }
    } while (nr >= 0 && nr < el.rows.length && el.cells[nr]?.[nc]?.merged);
    if (nr < 0 || nr >= el.rows.length) return;
    useEditor.setState({ editingId: `${el.id}:${nr}:${nc}` });
  };

  return (
    <div style={{ position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, transform: elementTransform(el), zIndex: 5, pointerEvents: 'none' }}>
      {(
        <div style={{
          position: 'absolute', left: rect?.x ?? 0, top: rect?.y ?? 0, width: rect?.w ?? 10, minHeight: rect?.h ?? 10, padding: st.cellPadding,
          opacity: rect ? 1 : 0,
          display: 'flex', flexDirection: 'column', justifyContent: cell.vAlign === 'top' ? 'flex-start' : cell.vAlign === 'bottom' ? 'flex-end' : 'center',
          fontFamily: resolveFont(st.fontFamily, theme), fontSize: st.fontSize, lineHeight: 1.25,
          color: header ? resolveColor(st.headerColor, theme) : resolveColor(st.color, theme), fontWeight: header ? 600 : undefined,
          textAlign: cell.align || 'left', pointerEvents: 'auto', boxShadow: '0 0 0 3px var(--accent)', borderRadius: 2,
        }} onPointerDown={(e) => e.stopPropagation()}>
          <div
            ref={ref}
            className="tb editing"
            contentEditable
            suppressContentEditableWarning
            style={{ outline: 'none', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', cursor: 'text' }}
            onInput={() => {
              const html = ref.current!.innerHTML;
              shown.current = html;
              updateElements([el.id], (e) => { if (e.type === 'table' && e.cells[r]?.[c]) e.cells[r][c].html = html; }, { key: `cell:${el.id}` });
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Tab') { e.preventDefault(); go(0, e.shiftKey ? -1 : 1); }
              else if (e.key === 'Escape') { e.preventDefault(); useEditor.setState({ editingId: null, selection: [el.id] }); }
              else if (e.key === 'ArrowDown' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(1, 0); }
              else if (e.key === 'ArrowUp' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(-1, 0); }
            }}
            onPaste={(e) => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }}
            onCopy={(e) => e.stopPropagation()}
            onCut={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
