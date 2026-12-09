import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditor, currentSlide, updateSlide } from '../store/editor';
import { useUI } from '../store/ui';
import { MenuBar } from './MenuBar';
import { Toolbar } from './Toolbar';
import { Navigator } from './Navigator';
import { Canvas } from './Canvas';
import { Inspector } from '../inspector/Inspector';
import { handleEditorKey } from './shortcuts';
import { copySelectionTo, handlePaste, deleteSelection } from './commands';
import { saveDoc } from '../io/db';
import { debounce } from '../model/util';
import type { Deck } from '../model/types';
import { Player } from '../present/Player';
import { Slideshow } from '../present/Slideshow';
import { LiveProvider } from '../render/live';
import { ShareSheet } from './ShareSheet';
import { PrintView } from './PrintView';
import { ShortcutsSheet } from './ShortcutsSheet';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { FindSheet } from './FindSheet';

// ---------------- Autosave (IndexedDB) ----------------

function useAutosave() {
  useEffect(() => {
    // `d` is handed in: leaving with the Back button closes the deck before this runs.
    const save = debounce(async (d: Deck) => {
      useEditor.setState({ saveState: 'saving' });
      try {
        const t0 = performance.now();
        await saveDoc(d);
        (window as unknown as { __ppSaveMs: number }).__ppSaveMs = performance.now() - t0;
        if (useEditor.getState().deck === d) useEditor.setState({ saveState: 'saved' });
      } catch (e) {
        console.error(e);
        useEditor.setState({ saveState: 'error' });
      }
    }, 700);
    const unsub = useEditor.subscribe((s, p) => { if (s.deck && s.deck !== p.deck) save(s.deck); });
    const flush = () => save.flush();
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => { unsub(); flush(); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); };
  }, []);
}

// ---------------- Notes ----------------

function NotesPanel() {
  const slide = useEditor((s) => s.deck?.slides.find((x) => x.id === s.slideId));
  const [h, setH] = useState(() => Number(localStorage.getItem('pp.notesH')) || 150);
  const drag = useRef<{ y: number; h: number } | null>(null);
  if (!slide) return null;
  return (
    <div className="notes" style={{ height: h }}>
      <div className="notes-grip"
        onPointerDown={(e) => { drag.current = { y: e.clientY, h }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (drag.current) { const nh = Math.max(70, Math.min(500, drag.current.h - (e.clientY - drag.current.y))); setH(nh); } }}
        onPointerUp={() => { drag.current = null; localStorage.setItem('pp.notesH', String(h)); }} />
      <textarea
        className="notes-text"
        placeholder="Click to add presenter notes"
        value={slide.notes}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => updateSlide((s) => { s.notes = e.target.value; }, { key: 'notes:' + slide.id })}
      />
    </div>
  );
}

// ---------------- Transition / build preview on the canvas ----------------

function PreviewOverlay() {
  const token = useEditor((s) => s.previewToken);
  const [run, setRun] = useState(0);
  const ref = useRef<{ next(): void } | null>(null);
  useEffect(() => { if (token) setRun(token); }, [token]);
  const st = useEditor.getState();
  const deck = st.deck;
  const slide = currentSlide();
  useEffect(() => {
    if (!run || !deck || !slide) return;
    const t1 = setTimeout(() => ref.current?.next(), 60);
    const steps = slide.animations.filter((a) => a.trigger === 'click').length;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let at = 60 + slide.transition.duration + 250;
    for (let i = 0; i < steps; i++) { timers.push(setTimeout(() => ref.current?.next(), at)); at += 1200; }
    const total = at + slide.animations.reduce((m, a) => Math.max(m, a.duration + a.delay), 0) + 600;
    const t2 = setTimeout(() => setRun(0), total);
    return () => { clearTimeout(t1); clearTimeout(t2); timers.forEach(clearTimeout); };
  }, [run]); // eslint-disable-line
  if (!run || !deck || !slide) return null;
  const idx = deck.slides.indexOf(slide);
  const prev = deck.slides[idx - 1];
  const mini = { ...deck, slides: prev ? [{ ...prev, hidden: false, animations: [], transition: { ...prev.transition, sound: null } }, { ...slide, hidden: false }] : [{ ...slide, hidden: false }], settings: { ...deck.settings, loop: false } };
  const rect = document.querySelector('.canvas-slide')?.getBoundingClientRect();
  if (!rect) return null;
  return (
    <div className="preview-overlay" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} onClick={() => setRun(0)}>
      <Player key={run} ref={ref as never} deck={mini} interactive={false} startIndex={0} preview />
    </div>
  );
}

// ---------------- Shell ----------------

// Test hook (dev + automated QA only).
if (import.meta.env.DEV || sessionStorage.getItem('pp-qa') === '1') {
  import('./commands').then((C) => import('../store/editor').then((E) => { (window as unknown as Record<string, unknown>).__pp = { C, E }; }));
}

export function Editor() {
  const navigator = useEditor((s) => s.navigator);
  const notes = useEditor((s) => s.notes);
  const playing = useUI((s) => s.playing);
  const share = useUI((s) => s.share);
  const printing = useUI((s) => s.printing);
  const shortcuts = useUI((s) => s.shortcuts);
  const find = useUI((s) => s.find);
  useAutosave();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (handleEditorKey(e)) { e.preventDefault(); e.stopPropagation(); } };
    const isField = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable); };
    const onCopy = (e: ClipboardEvent) => { if (isField(e.target) || useUI.getState().playing) return; if (copySelectionTo(e.clipboardData)) e.preventDefault(); };
    const onCut = (e: ClipboardEvent) => { if (isField(e.target) || useUI.getState().playing) return; if (copySelectionTo(e.clipboardData)) { e.preventDefault(); if (useEditor.getState().selection.length) deleteSelection(); } };
    const onPaste = (e: ClipboardEvent) => { if (isField(e.target) || useUI.getState().playing) return; e.preventDefault(); handlePaste(e.clipboardData); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('copy', onCopy); document.removeEventListener('cut', onCut); document.removeEventListener('paste', onPaste); };
  }, []);

  return (
    <EditorLive>
    <div className="editor">
      <MenuBar />
      <Toolbar />
      <div className="editor-body">
        {navigator && <ErrorBoundary label="slide navigator" compact><Navigator /></ErrorBoundary>}
        <main className="editor-main">
          <ErrorBoundary label="canvas"><Canvas /></ErrorBoundary>
          {notes && <NotesPanel />}
        </main>
        <ErrorBoundary label="inspector" compact><Inspector /></ErrorBoundary>
      </div>
      <ErrorBoundary label="preview" compact><PreviewOverlay /></ErrorBoundary>
      {playing && <ErrorBoundary label="slideshow"><Slideshow start={playing.start} presenter={playing.presenter} onExit={() => useUI.setState({ playing: null })} /></ErrorBoundary>}
      {share && <ShareSheet onClose={() => useUI.setState({ share: false })} />}
      {printing && <PrintView onDone={() => useUI.setState({ printing: false })} />}
      {find && <FindSheet onClose={() => useUI.setState({ find: false })} />}
      {shortcuts && <ShortcutsSheet onClose={() => useUI.setState({ shortcuts: false })} />}
    </div>
    </EditorLive>
  );
}

/** Live values show their previews everywhere in the editor. */
function EditorLive({ children }: { children: ReactNode }) {
  const slides = useEditor((s) => s.deck?.slides);
  const variables = useEditor((s) => s.deck?.variables);
  const deck = useMemo(() => ({ slides: slides || [], variables }), [slides, variables]);
  return <LiveProvider deck={deck} show={false}>{children}</LiveProvider>;
}
