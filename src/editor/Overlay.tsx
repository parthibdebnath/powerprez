import { memo } from 'react';
import { Lock } from 'lucide-react';
import type { SlideElement } from '../model/types';
import { unionBox, type Box } from '../model/util';
import { HANDLES, type Handle, type Guide } from './geometry';
import { SHAPES } from '../model/shapes';

interface Props {
  selected: SlideElement[];
  editing: boolean;
  scale: number;
  guides: Guide[];
  marquee: Box | null;
  grid?: number;
  /** Outline of the group being edited (slide space). */
  groupBox?: { x: number; y: number; w: number; h: number; rot: number } | null;
  onHandle: (kind: 'resize' | 'rotate' | 'line1' | 'line2' | 'adj', e: React.PointerEvent, h?: Handle) => void;
}

const CURSORS: Record<Handle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
function cursorFor(h: Handle, rot: number) {
  const a = (((CURSORS[h] + rot) % 180) + 180) % 180;
  if (a < 22.5 || a >= 157.5) return 'ns-resize';
  if (a < 67.5) return 'nesw-resize';
  if (a < 112.5) return 'ew-resize';
  return 'nwse-resize';
}

const HANDLE_POS: Record<Handle, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

function Handles({ w, h, rot, onHandle, small }: { w: number; h: number; rot: number; onHandle: Props['onHandle']; small: boolean }) {
  return (
    <>
      {HANDLES.filter((hd) => !(small && hd.length === 1)).map((hd) => {
        const [fx, fy] = HANDLE_POS[hd];
        return <div key={hd} className="handle" style={{ left: fx * w, top: fy * h, cursor: cursorFor(hd, rot) }} onPointerDown={(e) => onHandle('resize', e, hd)} />;
      })}
      <div className="rot-stem" style={{ left: w / 2 }} />
      <div className="rot-handle" style={{ left: w / 2 }} onPointerDown={(e) => onHandle('rotate', e)} title="Rotate (⇧ for 15° steps)" />
    </>
  );
}

export const Overlay = memo(function Overlay({ selected, editing, scale: s, guides, marquee, onHandle, grid, groupBox }: Props) {
  const single = selected.length === 1 ? selected[0] : null;
  const multiBox = selected.length > 1 ? unionBox(selected) : null;
  return (
    <div className="overlay">
      {grid ? <div className="grid-overlay" style={{ backgroundSize: `${grid * s}px ${grid * s}px` }} /> : null}
      {groupBox && <div className="group-edit-box" style={{ left: groupBox.x * s, top: groupBox.y * s, width: groupBox.w * s, height: groupBox.h * s, transform: groupBox.rot ? `rotate(${groupBox.rot}deg)` : undefined }}><span>Editing group · Esc to exit</span></div>}
      {/* outlines */}
      {selected.map((el) => {
        if (el.type === 'line' && !el.rot) return null;
        return (
          <div key={el.id} className={'sel-box' + (editing ? ' editing' : '') + (selected.length > 1 ? ' thin' : '')}
            style={{ left: el.x * s, top: el.y * s, width: el.w * s, height: el.h * s, transform: el.rot ? `rotate(${el.rot}deg)` : undefined }}>
            {single && !editing && !el.locked && (
              <>
                <Handles w={el.w * s} h={el.h * s} rot={el.rot} onHandle={onHandle} small={el.w * s < 28 || el.h * s < 28} />
                {el.type === 'shape' && SHAPES[el.shape]?.adj > 0 && (
                  <div className="adj-handle" style={{ left: Math.min(1, el.adj) * el.w * s, top: -1 }} title="Drag to adjust shape" onPointerDown={(e) => onHandle('adj', e)} />
                )}
              </>
            )}
            {el.locked && <div className="lock-badge"><Lock size={10} strokeWidth={2.5} /></div>}
          </div>
        );
      })}
      {/* line endpoints */}
      {single?.type === 'line' && !single.rot && (() => {
        const L = single;
        const a = { x: (L.x + L.x1 * L.w) * s, y: (L.y + L.y1 * L.h) * s };
        const b = { x: (L.x + L.x2 * L.w) * s, y: (L.y + L.y2 * L.h) * s };
        const len = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        return (
          <>
            <div className="line-sel" style={{ left: a.x, top: a.y, width: len, transform: `rotate(${ang}rad)` }} />
            {!L.locked && <div className="line-handle" style={{ left: a.x, top: a.y }} onPointerDown={(e) => onHandle('line1', e)} />}
            {!L.locked && <div className="line-handle" style={{ left: b.x, top: b.y }} onPointerDown={(e) => onHandle('line2', e)} />}
          </>
        );
      })()}
      {selected.length > 1 && selected.filter((e) => e.type === 'line').map((L) => {
        if (L.type !== 'line') return null;
        const a = { x: (L.x + L.x1 * L.w) * s, y: (L.y + L.y1 * L.h) * s };
        const b = { x: (L.x + L.x2 * L.w) * s, y: (L.y + L.y2 * L.h) * s };
        return <div key={L.id} className="line-sel" style={{ left: a.x, top: a.y, width: Math.hypot(b.x - a.x, b.y - a.y), transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)` }} />;
      })}
      {multiBox && !editing && (
        <div className="sel-box group" style={{ left: multiBox.x * s, top: multiBox.y * s, width: multiBox.w * s, height: multiBox.h * s }}>
          {!selected.every((e) => e.locked) && <Handles w={multiBox.w * s} h={multiBox.h * s} rot={0} onHandle={onHandle} small={false} />}
        </div>
      )}
      {/* guides */}
      {guides.map((g, i) => g.axis === 'x'
        ? <div key={i} className="guide v" style={{ left: g.pos * s, top: g.from * s, height: (g.to - g.from) * s }} />
        : <div key={i} className="guide h" style={{ top: g.pos * s, left: g.from * s, width: (g.to - g.from) * s }} />)}
      {marquee && <div className="marquee" style={{ left: marquee.x * s, top: marquee.y * s, width: marquee.w * s, height: marquee.h * s }} />}
    </div>
  );
});
