import { useEffect, useRef } from 'react';
import type { ImageElement, SlideElement } from '../model/types';
import { useEditor, beginGesture, endGesture, updateElements, update } from '../store/editor';
import { setWorldBox, findDeep } from '../model/groupGeom';
import { useAssetUrl } from '../render/useAsset';
import { imageFilterCss } from '../render/ElementView';
import { HANDLES, HANDLE_DIR, resizeBox, type Handle } from './geometry';
import { rotatePt, clamp, type Pt } from '../model/util';

// Image crop mode (double-click an image). The full image is shown ghosted;
// drag edges to crop, drag inside to reposition the image within the frame.
export function CropOverlay({ el, scale: s, toSlide }: { el: ImageElement; scale: number; toSlide: (x: number, y: number) => Pt }) {
  const url = useAssetUrl(el.assetId);
  const { l, t, r, b } = el.crop;
  const FW = el.w / Math.max(0.01, 1 - l - r), FH = el.h / Math.max(0.01, 1 - t - b);
  const op = useRef<null | { kind: 'pan' | 'edge'; h?: Handle; start: Pt; orig: ImageElement }>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); useEditor.setState({ cropId: null }); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);

  const down = (kind: 'pan' | 'edge', e: React.PointerEvent, h?: Handle) => {
    e.stopPropagation(); e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    op.current = { kind, h, start: toSlide(e.clientX, e.clientY), orig: el };
    beginGesture();
  };
  const move = (e: React.PointerEvent) => {
    const o = op.current;
    if (!o) return;
    const p = toSlide(e.clientX, e.clientY);
    const O = o.orig;
    const fw = O.w / (1 - O.crop.l - O.crop.r), fh = O.h / (1 - O.crop.t - O.crop.b);
    if (o.kind === 'pan') {
      const d0 = rotatePt({ x: p.x - o.start.x, y: p.y - o.start.y }, { x: 0, y: 0 }, -O.rot);
      let dl = -d0.x / fw, dt = -d0.y / fh;
      dl = clamp(dl, -O.crop.l, O.crop.r); dt = clamp(dt, -O.crop.t, O.crop.b);
      updateElements([O.id], (x) => { if (x.type === 'image') x.crop = { l: O.crop.l + dl, r: O.crop.r - dl, t: O.crop.t + dt, b: O.crop.b - dt }; });
    } else {
      const h = o.h!;
      const [hx, hy] = HANDLE_DIR[h];
      // Max size so the crop can't exceed the picture.
      const nb = resizeBox({ x: O.x, y: O.y, w: O.w, h: O.h, rot: O.rot }, h, p, { min: 8 });
      let w = nb.w, hh = nb.h;
      if (hx < 0) w = Math.min(w, O.w + O.crop.l * fw); if (hx > 0) w = Math.min(w, O.w + O.crop.r * fw);
      if (hy < 0) hh = Math.min(hh, O.h + O.crop.t * fh); if (hy > 0) hh = Math.min(hh, O.h + O.crop.b * fh);
      const fixed = resizeBox({ x: O.x, y: O.y, w: O.w, h: O.h, rot: O.rot }, h, edgePoint(O, h, w, hh), { min: 8 });
      const crop = { ...O.crop };
      if (hx < 0) crop.l = O.crop.l + (O.w - w) / fw; if (hx > 0) crop.r = O.crop.r + (O.w - w) / fw;
      if (hy < 0) crop.t = O.crop.t + (O.h - hh) / fh; if (hy > 0) crop.b = O.crop.b + (O.h - hh) / fh;
      const sid = useEditor.getState().slideId;
      update((d) => {
        const sl = d.slides.find((s) => s.id === sid);
        if (!sl) return;
        setWorldBox(sl.elements as SlideElement[], O.id, { x: fixed.x, y: fixed.y, w: fixed.w, h: fixed.h, rot: O.rot }); // works inside groups too
        const x = findDeep(sl.elements as SlideElement[], O.id);
        if (x?.type === 'image') x.crop = { l: Math.max(0, crop.l), r: Math.max(0, crop.r), t: Math.max(0, crop.t), b: Math.max(0, crop.b) };
      });
    }
  };
  const up = () => { if (op.current) { op.current = null; endGesture(); } };

  const fx = -l * FW, fy = -t * FH;
  return (
    <div className="crop-ui" onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ position: 'absolute', left: el.x * s, top: el.y * s, width: el.w * s, height: el.h * s, transform: el.rot ? `rotate(${el.rot}deg)` : undefined }}>
      {url && <img src={url} alt="" className="crop-ghost" draggable={false} style={{ left: fx * s, top: fy * s, width: FW * s, height: FH * s, filter: imageFilterCss(el) }} />}
      <div className="crop-frame" onPointerDown={(e) => down('pan', e)}>
        {url && <img src={url} alt="" draggable={false} style={{ position: 'absolute', left: fx * s, top: fy * s, width: FW * s, height: FH * s, maxWidth: 'none', filter: imageFilterCss(el) }} />}
      </div>
      {HANDLES.map((h) => {
        const [hx, hy] = HANDLE_DIR[h];
        return <div key={h} className={'crop-handle ' + h} style={{ left: ((hx + 1) / 2) * el.w * s, top: ((hy + 1) / 2) * el.h * s }} onPointerDown={(e) => down('edge', e, h)} />;
      })}
      <div className="crop-done" onPointerDown={(e) => { e.stopPropagation(); useEditor.setState({ cropId: null }); }}>Done</div>
    </div>
  );
}

/** Slide-space point for handle h such that the box resizes to w×h. */
function edgePoint(O: ImageElement, h: Handle, w: number, hh: number): Pt {
  const [hx, hy] = HANDLE_DIR[h];
  const c = { x: O.x + O.w / 2, y: O.y + O.h / 2 };
  const ax = -hx * O.w / 2, ay = -hy * O.h / 2;
  const lx = hx ? ax + hx * w : 0, ly = hy ? ay + hy * hh : 0;
  return rotatePt({ x: c.x + lx, y: c.y + ly }, c, O.rot);
}
