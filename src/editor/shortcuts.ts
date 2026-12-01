import { menuBar } from './menus';
import type { MenuItem } from '../ui/Menu';
import { isMac } from '../model/util';
import { useEditor, selectedElements, select, currentSlide, enterGroup, exitGroup, activeContainer } from '../store/editor';
import { useUI } from '../store/ui';
import * as C from './commands';
import { setPendingCaret } from './TextEditor';

const CODE_KEY: Record<string, string> = {
  Period: '.', Comma: ',', BracketRight: ']', BracketLeft: '[', Equal: '=', Minus: '-', Slash: '/', Backquote: '`',
  Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Escape: 'Escape', Tab: 'Tab', Space: 'Space',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', PageUp: 'PageUp', PageDown: 'PageDown',
  NumpadAdd: '=', NumpadSubtract: '-', Quote: "'", Backslash: '\\', Home: 'Home', End: 'End',
};

export function comboOf(e: KeyboardEvent): string {
  let key = CODE_KEY[e.code];
  if (!key) {
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^Numpad\d$/.test(e.code)) key = e.code.slice(6);
    else key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  }
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push('Mod');
  if (isMac && e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

function normalize(s: string) {
  const parts = s.split('+');
  const key = parts.pop()!;
  const order = ['Mod', 'Ctrl', 'Alt', 'Shift'];
  return [...parts.sort((a, b) => order.indexOf(a) - order.indexOf(b)), key.length === 1 ? key.toUpperCase() : key].join('+');
}

// Google Slides bindings that duplicate a menu command whose menu shows another shortcut.
// alias → the shortcut shown in the menu (older Keynote-style bindings stay as aliases too).
const ALIASES: Record<string, string> = {
  'Mod+Shift+N': 'Mod+M',            // new slide (Keynote)
  'Mod+H': 'Mod+F',                  // find and replace
  'Mod+Alt+G': 'Mod+G',              // group
  'Mod+Alt+Shift+G': 'Mod+Shift+G',  // ungroup
  'Mod+ArrowUp': 'Mod+]',            // bring forward
  'Mod+ArrowDown': 'Mod+[',          // send backward
  'Mod+Shift+ArrowUp': 'Mod+Shift+]',
  'Mod+Shift+ArrowDown': 'Mod+Shift+[',
  'Alt+Shift+5': 'Mod+Shift+X',      // strikethrough
  'Mod+Shift+=': 'Mod+.',            // superscript (Keynote-ish)
  'Mod+Alt+=': 'Mod+=',              // zoom in
  'Mod+Alt+-': 'Mod+-',              // zoom out
  'Mod+F5': 'Mod+Enter',             // present
  'Mod+Shift+F5': 'Mod+Shift+Enter', // present from beginning
};

function collect(items: MenuItem[], out: Map<string, () => void>) {
  for (const it of items) {
    if (!it || it === 'sep' || 'header' in it) continue;
    if (it.submenu) collect(it.submenu, out);
    if (it.shortcut && it.action && !it.disabled) out.set(normalize(it.shortcut), it.action);
  }
}

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

export function handleEditorKey(e: KeyboardEvent): boolean {
  if (useUI.getState().playing) return false;
  if (document.querySelector('.sheet-backdrop')) return false;
  const combo = comboOf(e);
  const typing = isTyping(e.target);
  const st = useEditor.getState();

  // Shortcuts that also work while editing text
  const map = new Map<string, () => void>();
  for (const m of menuBar()) collect(m.items(), map);
  for (const [alias, canon] of Object.entries(ALIASES)) { const f = map.get(normalize(canon)); if (f && !map.has(normalize(alias))) map.set(normalize(alias), f); }
  const textSafe = new Set(['Mod+S', 'Mod+Shift+S', 'Mod+O', 'Mod+P', 'Mod+Enter', 'Mod+Shift+Enter', 'Mod+Alt+Enter', 'Mod+Shift+.', 'Mod+Shift+,', 'Mod+=', 'Mod+-', 'Mod+0', 'Mod+Shift+N', 'Mod+/', 'Mod+Shift+7', 'Mod+Shift+8', 'Mod+Shift+X', 'Mod+K', 'Mod+Alt+I', 'Mod+F', 'Mod+Shift+=', 'Mod+Alt+=',
    // Google Slides text shortcuts
    'Mod+M', 'Mod+H', 'Mod+.', 'Mod+,', 'Mod+Shift+L', 'Mod+Shift+E', 'Mod+Shift+R', 'Mod+Shift+J', 'Mod+\\', 'Alt+Shift+5', 'Mod+Alt+-', 'Mod+F5', 'Mod+Shift+F5']);
  // Let native text editing handle these while typing
  const nativeWhileTyping = new Set(['Mod+Z', 'Mod+Shift+Z', 'Mod+X', 'Mod+C', 'Mod+V', 'Mod+A', 'Mod+B', 'Mod+I', 'Mod+U', 'Mod+Shift+A']);

  if (typing && (!textSafe.has(combo) || nativeWhileTyping.has(combo))) {
    if (e.target instanceof HTMLElement && e.target.classList.contains('tb') && (combo === 'Mod+Z' || combo === 'Mod+Shift+Z')) return false;
    return false;
  }
  if (!isMac && combo === 'Mod+Y') { map.get('Mod+Shift+Z')?.(); return true; }
  // Clipboard goes through native copy/cut/paste events (handled in Editor)
  if (combo === 'Mod+C' || combo === 'Mod+X' || combo === 'Mod+V') return false;
  const action = map.get(combo);
  if (action) { action(); return true; }

  if (typing) return false;
  const sel = selectedElements();
  const s = st.scale || 1;
  switch (combo) {
    case 'Backspace': case 'Delete':
      if (sel.length) C.deleteSelection();
      else if ((document.activeElement as HTMLElement | null)?.closest?.('.navigator')) C.deleteSlides();
      return true;
    case 'Escape':
      if (st.editingId || st.cropId) useEditor.setState({ editingId: null, cropId: null });
      else if (st.groupPath.length) exitGroup();
      else select([]);
      return true;
    case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': case 'Shift+ArrowLeft': case 'Shift+ArrowRight': case 'Shift+ArrowUp': case 'Shift+ArrowDown': {
      if (!sel.length) {
        if ((document.activeElement as HTMLElement | null)?.closest?.('.navigator') || true) {
          const d = st.deck!; const i = d.slides.findIndex((x) => x.id === st.slideId);
          const n = d.slides[i + (e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1)];
          if (n) useEditor.setState({ slideId: n.id, slideSelection: [n.id], selection: [] });
        }
        return true;
      }
      const step = (e.shiftKey ? 10 : 1) / Math.max(0.5, Math.min(1, s)) ;
      const k = e.key;
      C.nudge(k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0);
      return true;
    }
    case 'Alt+ArrowLeft': case 'Alt+ArrowRight': case 'Alt+Shift+ArrowLeft': case 'Alt+Shift+ArrowRight':
      // Google Slides: rotate 15° (Shift: 1°)
      if (sel.length) C.rotateBy((e.shiftKey ? 1 : 15) * (e.code === 'ArrowLeft' ? -1 : 1));
      return true;
    case 'Mod+ArrowUp': case 'Mod+ArrowDown': case 'Mod+Shift+ArrowUp': case 'Mod+Shift+ArrowDown': {
      // Nothing selected (filmstrip): move the selected slides, like Google Slides.
      const d = st.deck!;
      const ids = st.slideSelection.length ? st.slideSelection : st.slideId ? [st.slideId] : [];
      const idx = ids.map((id) => d.slides.findIndex((x) => x.id === id)).filter((i) => i >= 0);
      if (!idx.length) return true;
      const up = e.code === 'ArrowUp';
      const to = e.shiftKey ? (up ? 0 : d.slides.length) : up ? Math.max(0, Math.min(...idx) - 1) : Math.min(d.slides.length, Math.max(...idx) + 2);
      C.moveSlides(ids, to);
      return true;
    }
    case 'Mod+D': // Google Slides: with no object selected, Ctrl+D duplicates the slide
      if (!sel.length) C.duplicateSlides();
      return true;
    case 'Home': case 'End': {
      const d = st.deck!;
      const n = d.slides[combo === 'Home' ? 0 : d.slides.length - 1];
      if (n) useEditor.setState({ slideId: n.id, slideSelection: [n.id], selection: [] });
      return true;
    }
    case 'PageUp': case 'PageDown': {
      const d = st.deck!; const i = d.slides.findIndex((x) => x.id === st.slideId);
      const n = d.slides[i + (combo === 'PageUp' ? -1 : 1)];
      if (n) useEditor.setState({ slideId: n.id, slideSelection: [n.id], selection: [] });
      return true;
    }
    case 'Tab': case 'Shift+Tab': {
      const sl = currentSlide();
      const els = sl ? activeContainer(sl.elements) : [];
      if (!els.length) return true;
      const cur = sel[0] ? els.findIndex((x) => x.id === sel[0].id) : -1;
      const n = (cur + (e.shiftKey ? -1 : 1) + els.length) % els.length;
      select([els[n].id]);
      return true;
    }
    case 'Enter': {
      const el = sel[0];
      if (sel.length === 1 && el && (el.type === 'text' || el.type === 'shape')) { setPendingCaret(null); useEditor.setState({ editingId: el.id }); return true; }
      if (sel.length === 1 && el?.type === 'table') { useEditor.setState({ editingId: `${el.id}:0:0` }); return true; }
      if (sel.length === 1 && el?.type === 'image') { useEditor.setState({ cropId: el.id }); return true; }
      if (sel.length === 1 && el?.type === 'group' && !el.locked) { enterGroup(el.id); if (el.children[0]) select([el.children[el.children.length - 1].id]); return true; }
      return false;
    }
  }
  // Start typing into a selected text box / shape replaces its content (Keynote behaviour).
  if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && sel.length === 1 && (sel[0].type === 'text' || sel[0].type === 'shape') && !sel[0].locked) {
    const id = sel[0].id;
    setPendingCaret({ x: -1, y: -1 }); // select all → typing replaces
    useEditor.setState({ editingId: id });
    // The editor selects all on mount for placeholder text; type into it after mount.
    const ch = e.key;
    requestAnimationFrame(() => document.execCommand('insertText', false, ch));
    return true;
  }
  return false;
}
