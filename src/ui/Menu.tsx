import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { Check, ChevronRight } from 'lucide-react';
import { isMac } from '../model/util';

export type MenuItem =
  | { label: string; shortcut?: string; action?: () => void; disabled?: boolean; checked?: boolean; submenu?: MenuItem[]; icon?: ReactNode; danger?: boolean; hidden?: boolean; keep?: boolean; hint?: string; style?: CSSProperties }
  | { header: string }
  | 'sep'
  | null
  | false;

export function formatShortcut(s?: string): string {
  if (!s) return '';
  const parts = s.split('+');
  if (isMac) {
    const map: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃', Backspace: '⌫', Delete: '⌦', Enter: '↩', Escape: '⎋', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Tab: '⇥', Space: 'Space' };
    const order = ['Ctrl', 'Alt', 'Shift', 'Mod'];
    const mods = parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return mods.map((m) => map[m] || m).join('') + (map[parts[parts.length - 1]] || parts[parts.length - 1].toUpperCase());
  }
  const map: Record<string, string> = { Mod: 'Ctrl', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: 'Backspace', Escape: 'Esc' };
  return parts.map((p) => map[p] || (p.length === 1 ? p.toUpperCase() : p)).join('+');
}

type Real = Extract<MenuItem, { label: string }>;
const isReal = (m: MenuItem): m is Real => !!m && typeof m === 'object' && 'label' in m && !m.hidden;

interface ListProps {
  items: MenuItem[];
  x: number;
  y: number;
  onClose: () => void;
  /** For menubar: align so that left edge = x, top = y. For submenus, flip if needed. */
  minWidth?: number;
  anchorRight?: number; // for submenu flipping
  initialIndex?: number;
  onKeyNav?: (dir: 'left' | 'right') => void;
  checkGutter?: boolean;
  level?: number;
}

export function MenuList({ items, x, y, onClose, minWidth = 200, anchorRight, initialIndex = -1, onKeyNav, level = 0 }: ListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y, ready: false });
  const [active, setActive] = useState(initialIndex);
  const [sub, setSub] = useState<{ index: number; x: number; y: number; right: number } | null>(null);
  const subTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const openedAt = useRef(performance.now());
  const visible = items.filter((m) => m !== null && m !== false && !(isReal(m) === false && typeof m === 'object' && 'label' in m));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let nx = x, ny = y;
    if (nx + r.width > innerWidth - 6) nx = anchorRight != null ? anchorRight - r.width : innerWidth - r.width - 6;
    if (ny + r.height > innerHeight - 6) ny = Math.max(6, innerHeight - r.height - 6);
    setPos({ x: Math.max(6, nx), y: ny, ready: true });
  }, [x, y, anchorRight]);

  const realIdx = visible.map((m, i) => (isReal(m) && !m.disabled ? i : -1)).filter((i) => i >= 0);

  const run = (m: Real) => {
    if (m.disabled || m.submenu) return;
    if (!m.keep) onClose();
    m.action?.();
  };

  const openSub = (i: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setSub({ index: i, x: r.right - 2, y: r.top - 5, right: r.left + 2 });
  };

  useEffect(() => {
    if (sub) return; // submenu handles keys
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        if (!realIdx.length) return;
        const cur = realIdx.indexOf(active);
        const n = e.key === 'ArrowDown' ? (cur + 1) % realIdx.length : (cur <= 0 ? realIdx.length - 1 : cur - 1);
        setActive(realIdx[n]);
      } else if (e.key === 'ArrowRight') {
        const m = visible[active];
        if (isReal(m) && m.submenu) {
          e.preventDefault(); e.stopPropagation();
          const el = ref.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
          if (el) openSub(active, el);
        } else onKeyNav?.('right');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault(); e.stopPropagation();
        if (level > 0) onClose(); else onKeyNav?.('left');
      } else if (e.key === 'Enter' || e.key === ' ') {
        const m = visible[active];
        if (isReal(m)) {
          e.preventDefault(); e.stopPropagation();
          if (m.submenu) { const el = ref.current?.querySelector<HTMLElement>(`[data-i="${active}"]`); if (el) openSub(active, el); }
          else run(m);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const hasChecks = visible.some((m) => isReal(m) && m.checked !== undefined);
  const hasIcons = visible.some((m) => isReal(m) && m.icon);

  return (
    <>
      <div
        ref={ref}
        className="menu glass"
        role="menu"
        style={{ left: pos.x, top: pos.y, minWidth, visibility: pos.ready ? 'visible' : 'hidden' }}
        onMouseDown={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {visible.map((m, i) => {
          if (m === 'sep') return <div key={i} className="menu-sep" />;
          if (!m) return null;
          if ('header' in m) return <div key={i} className="menu-header">{m.header}</div>;
          if (m.hidden) return null;
          return (
            <div
              key={i}
              data-i={i}
              role="menuitem"
              aria-disabled={m.disabled}
              className={'menu-item' + (active === i ? ' active' : '') + (m.disabled ? ' disabled' : '') + (m.danger ? ' danger' : '')}
              onMouseEnter={(e) => {
                setActive(i);
                clearTimeout(subTimer.current);
                const el = e.currentTarget;
                if (m.submenu && !m.disabled) subTimer.current = setTimeout(() => openSub(i, el), 120);
                else if (sub) subTimer.current = setTimeout(() => setSub(null), 150);
              }}
              onMouseUp={() => { if (performance.now() - openedAt.current > 220) run(m); }}
              onClick={(e) => { if (m.submenu && !m.disabled) openSub(i, e.currentTarget); }}
            >
              {hasChecks && <span className="menu-check">{m.checked ? <Check size={13} strokeWidth={2.6} /> : null}</span>}
              {hasIcons && <span className="menu-icon">{m.icon}</span>}
              <span className="menu-label" style={m.style}>{m.label}</span>
              {m.hint && <span className="menu-shortcut menu-hint">{m.hint}</span>}
              {m.shortcut && <span className="menu-shortcut">{formatShortcut(m.shortcut)}</span>}
              {m.submenu && <ChevronRight className="menu-chev" size={13} strokeWidth={2.2} />}
            </div>
          );
        })}
      </div>
      {sub && isReal(visible[sub.index]) && (
        <MenuList
          items={(visible[sub.index] as Real).submenu!}
          x={sub.x} y={sub.y} anchorRight={sub.right} level={level + 1}
          onClose={() => setSub(null)}
          initialIndex={-1}
          minWidth={160}
        />
      )}
    </>
  );
}

// ---------------- Global context-menu host ----------------

interface MenuHostState { menu: { items: MenuItem[]; x: number; y: number; minWidth?: number; onClose?: () => void } | null }
const useMenuHost = create<MenuHostState>(() => ({ menu: null }));

export function openMenu(items: MenuItem[], x: number, y: number, opts: { minWidth?: number; onClose?: () => void } = {}) {
  useMenuHost.setState({ menu: { items, x, y, ...opts } });
}

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation?: () => void }, items: MenuItem[]) {
  e.preventDefault();
  e.stopPropagation?.();
  openMenu(items, e.clientX + 1, e.clientY + 1);
}

export function closeMenu() {
  const m = useMenuHost.getState().menu;
  useMenuHost.setState({ menu: null });
  m?.onClose?.();
}

export function MenuHost() {
  const menu = useMenuHost((s) => s.menu);
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.menu')) return;
      closeMenu();
    };
    const blur = () => closeMenu();
    window.addEventListener('mousedown', down, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', blur); };
  }, [menu]);
  if (!menu) return null;
  return createPortal(<MenuList key={`${menu.x},${menu.y}`} items={menu.items} x={menu.x} y={menu.y} minWidth={menu.minWidth} onClose={closeMenu} />, document.body);
}
