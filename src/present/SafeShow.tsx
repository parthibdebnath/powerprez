import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Deck } from '../model/types';
import { SlideView } from '../render/SlideView';
import { buildSteps, stateAfter } from '../engine/animations';
import type { PlayerControl, PlayerState } from './Player';
import { QA } from './qa';
import { ScreenChart } from './ScreenChart';
import { LiveProvider } from '../render/live';
import { swallowAnswerClick } from '../render/AnswerField';

// Last-resort slideshow, used only if the normal player keeps failing: every visible slide,
// finished (all builds done), with no transitions or animation. → / ← / click / Space step through,
// and the presenter view and on-screen controls still drive it.

interface Props { deck: Deck; startIndex: number; onExit?: () => void; onState?: (s: PlayerState) => void; keys?: boolean; /** Answer fields can be typed into (false for the audience window). */ answers?: boolean }

export const SafeShow = forwardRef<PlayerControl, Props>(function SafeShow({ deck, startIndex, onExit, onState, keys = true, answers = true }, ref) {
  const order = useMemo(() => deck.slides.map((s, i) => (s.hidden ? -1 : i)).filter((i) => i >= 0), [deck.slides]);
  const [pos, setPos] = useState(() => Math.max(0, order.findIndex((i) => i >= startIndex)));
  const [screen, setScreen] = useState<PlayerState['screen']>('none');
  const ended = pos >= order.length;
  const idx = ended ? deck.slides.length : order[pos];
  const slide = deck.slides[idx];
  const state: PlayerState = { index: idx, step: 0, steps: 0, total: deck.slides.length, slideId: slide?.id ?? '', ended, screen };
  const stateRef = useRef(state); stateRef.current = state;
  const hidden = useMemo(() => (slide ? stateAfter(slide, buildSteps(slide), Infinity).hidden : null), [slide]);
  const next = () => setPos((p) => Math.min(order.length, p + 1));
  const prev = () => setPos((p) => Math.max(0, p - 1));
  useImperativeHandle(ref, () => ({
    next, prev,
    goto: (i: number) => { const p = order.findIndex((x) => x >= i); setPos(p < 0 ? order.length : p); },
    getState: () => stateRef.current,
    setScreen,
    act: () => {},
  }), [order]); // eslint-disable-line
  useEffect(() => { onState?.(state); }, [idx, ended, screen]); // eslint-disable-line
  useEffect(() => { if (QA) (window as unknown as { __ppPlayer?: unknown }).__ppPlayer = { ...state, busy: false, safe: true }; });
  useEffect(() => {
    if (!keys) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.defaultPrevented || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) { e.preventDefault(); if (ended) onExit?.(); else next(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); prev(); }
      else if (e.key === 'Home') setPos(0);
      else if (e.key === 'End') setPos(Math.max(0, order.length - 1));
      else if (e.key === 'Escape') onExit?.();
      else if (e.key === 'b' || e.key === 'B') setScreen((x) => (x === 'black' ? 'none' : 'black'));
      else if (e.key === 'w' || e.key === 'W') setScreen((x) => (x === 'white' ? 'none' : 'white'));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const fit = () => { const r = el.getBoundingClientRect(); setScale(Math.min(r.width / deck.width, r.height / deck.height) || 1); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [deck.width, deck.height]);
  return (
    <div ref={box} className="player safe-show" style={{ position: 'absolute', inset: 0, background: '#000', overflow: 'hidden' }} onClick={(e) => { if ((e.target as Element).closest('.live-field') || swallowAnswerClick()) return; if (ended) onExit?.(); else next(); }}>
      <LiveProvider deck={deck} show canEdit={answers}>
      {slide && !ended && (
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: deck.width, height: deck.height, transform: `translate(-50%, -50%) scale(${scale})` }}>
          <SlideView slide={slide} theme={deck.theme} width={deck.width} height={deck.height} mode="present" hiddenIds={hidden} />
        </div>
      )}
      </LiveProvider>
      {slide?.screenChart && !ended && <ScreenChart key={slide.id} deck={deck} slide={slide} />}
      {ended && <div className="player-end">End of slideshow. Click to exit.</div>}
      {screen !== 'none' && <div style={{ position: 'absolute', inset: 0, background: screen }} />}
    </div>
  );
});
