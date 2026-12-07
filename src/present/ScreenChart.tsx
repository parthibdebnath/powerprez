import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Deck, Slide } from '../model/types';
import { SlideView } from '../render/SlideView';
import { chartElements, CHART_H, type ScreenInfo } from '../engine/screenChart';
import type { FrameMeter } from './frameMeter';

/** A screen chart drawn for the exact shape of the screen, over the whole show (see engine/screenChart.ts). */
export function ScreenChart({ deck, slide, meter }: { deck: Deck; slide: Slide; meter?: FrameMeter | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<(ScreenInfo & { w: number; h: number }) | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      // F11 counts as full screen too; a preview pane inside a full-screen window doesn't
      const fs = !!document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches;
      const full = fs && r.width >= innerWidth - 1 && r.height >= innerHeight - 1;
      const d = window.devicePixelRatio || 1;
      setBox({ w: r.width, h: r.height, px: Math.round(r.width * d), py: Math.round(r.height * d), full });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    document.addEventListener('fullscreenchange', measure);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); document.removeEventListener('fullscreenchange', measure); window.removeEventListener('resize', measure); };
  }, []);
  const W = box ? (CHART_H * box.w) / box.h : 0;
  // In a window or the presenter's pane there's no screen to measure: the slide's own copy beneath,
  // which says so, shows instead. The report is worth reading anywhere.
  const drawn = useMemo<Slide | null>(() => (box && slide.screenChart && (box.full || slide.screenChart === 'report')
    ? { ...slide, animations: [], elements: chartElements(slide.screenChart, W, box, slide.screenChart === 'report' ? meter?.report(deck) ?? null : null) } : null), [slide, box, W, meter, deck]);
  return (
    <div ref={ref} className="player-chart">
      {drawn && box && (
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: CHART_H, transform: `scale(${box.h / CHART_H})`, transformOrigin: '0 0' }}>
          <SlideView slide={drawn} theme={deck.theme} width={W} height={CHART_H} mode="present" />
        </div>
      )}
    </div>
  );
}
