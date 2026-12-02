import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MenuList } from '../ui/Menu';
import { menuBar } from './menus';
import { useEditor } from '../store/editor';
import { renameDeck, goHome } from './actions';
import { CloudChip } from '../ui/Cloud';

// macOS-style menu bar row inside the window chrome. Click to open; once open,
// hovering another title switches menus; ←/→ move between menus.
export function MenuBar() {
  const menus = menuBar();
  const [open, setOpen] = useState<number | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const title = useEditor((s) => s.deck?.title ?? '');
  const saveState = useEditor((s) => s.saveState);

  useEffect(() => {
    if (open == null) return;
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.menu') || t.closest('.menubar-title')) return;
      setOpen(null);
    };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, [open]);

  const r = open != null ? refs.current[open]?.getBoundingClientRect() : null;
  return (
    <div className="titlebar">
      <div className="menubar" role="menubar">
        <button className="menubar-app" title="All Presentations" onClick={goHome}><img src={`${import.meta.env.BASE_URL}icon.svg`} width={16} height={16} alt="" /></button>
        {menus.map((m, i) => (
          <button
            key={m.title}
            ref={(n) => { refs.current[i] = n; }}
            className={'menubar-title' + (open === i ? ' open' : '')}
            onMouseDown={(e) => { e.preventDefault(); setOpen(open === i ? null : i); }}
            onMouseEnter={() => { if (open != null && open !== i) setOpen(i); }}
          >{m.title}</button>
        ))}
      </div>
      <div className="doc-title" onDoubleClick={renameDeck} title="Double-click to rename">
        <span>{title}</span>
        <span className="doc-state">{saveState === 'unsaved' || saveState === 'saving' ? '— Edited' : saveState === 'error' ? '— Not Saved' : ''}</span>
      </div>
      <div className="titlebar-right"><CloudChip className="plain" /></div>
      {open != null && r && createPortal(
        <MenuList
          key={open}
          items={menus[open].items()}
          x={r.left}
          y={r.bottom + 2}
          minWidth={220}
          onClose={() => setOpen(null)}
          onKeyNav={(d) => setOpen((o) => (o == null ? o : (o + (d === 'right' ? 1 : -1) + menus.length) % menus.length))}
        />,
        document.body,
      )}
    </div>
  );
}
