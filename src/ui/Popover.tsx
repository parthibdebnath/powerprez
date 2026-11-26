import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  anchor: HTMLElement | DOMRect | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  placement?: 'bottom' | 'left' | 'right' | 'top';
  width?: number;
  className?: string;
  /** Don't close when clicking inside these selectors. */
  keepOpenFor?: string;
}

// Anchored popover with an arrow, macOS NSPopover style.
export function Popover({ anchor, open, onClose, children, placement = 'bottom', width, className, keepOpenFor }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; ax: number; ay: number; side: string } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor) { setPos(null); return; }
    const place = () => {
      const r = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
      const el = ref.current;
      if (!el) return;
      const pw = el.offsetWidth, ph = el.offsetHeight, m = 10;
      let side = placement, x = 0, y = 0;
      if (side === 'bottom' && r.bottom + ph + m > innerHeight && r.top - ph - m > 0) side = 'top';
      if (side === 'left' && r.left - pw - m < 0) side = 'right';
      if (side === 'right' && r.right + pw + m > innerWidth) side = 'left';
      if (side === 'bottom' || side === 'top') {
        x = r.left + r.width / 2 - pw / 2;
        y = side === 'bottom' ? r.bottom + m : r.top - ph - m;
      } else {
        x = side === 'left' ? r.left - pw - m : r.right + m;
        y = r.top + r.height / 2 - ph / 2;
      }
      x = Math.max(8, Math.min(innerWidth - pw - 8, x));
      y = Math.max(8, Math.min(innerHeight - ph - 8, y));
      setPos({ x, y, ax: r.left + r.width / 2 - x, ay: r.top + r.height / 2 - y, side });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [open, anchor, placement]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t)) return;
      if (t.closest?.('.menu')) return;
      if (keepOpenFor && t.closest?.(keepOpenFor)) return;
      if (anchor instanceof HTMLElement && anchor.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open, onClose, anchor, keepOpenFor]);

  if (!open) return null;
  return createPortal(
    <div ref={ref} className={'popover glass ' + (className || '') + (pos ? ' side-' + pos.side : '')} style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999, width }} onMouseDown={(e) => e.stopPropagation()}>
      {pos && (pos.side === 'bottom' || pos.side === 'top') && <div className="popover-arrow" style={{ left: Math.max(14, Math.min((width || 200) - 14, pos.ax)) }} />}
      {pos && (pos.side === 'left' || pos.side === 'right') && <div className="popover-arrow" style={{ top: pos.ay }} />}
      {children}
    </div>,
    document.body,
  );
}
