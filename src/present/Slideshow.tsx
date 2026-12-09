import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Maximize, Minimize, Grid3x3, MonitorPlay, Pause, Play as PlayIcon, RotateCcw, Minus, Plus } from 'lucide-react';
import type { Deck } from '../model/types';
import { Player, type PlayerControl, type PlayerState, type PlayerAction } from './Player';
import { SlideThumb } from '../render/SlideView';
import { preloadDeckAssets, assetUrlSync } from '../io/db';
import { loadDeckFonts } from '../render/fontLoad';
import { useEditor, toast } from '../store/editor';
import { appUrl } from '../router';
import { ShowGuard } from './ShowGuard';
import { SafeShow } from './SafeShow';
import { useWakeLock } from './wakeLock';
import { live } from '../engine/live';
import { answering, swallowAnswerClick } from '../render/AnswerField';
import { LiveAnswers } from './LiveAnswers';
import { LiveProvider } from '../render/live';

export type ChannelMsg =
  | { type: 'cmd'; cmd: 'next' | 'prev' }
  | { type: 'goto'; index: number; step: number }
  | { type: 'screen'; screen: PlayerState['screen'] }
  | { type: 'act'; action: PlayerAction }
  | { type: 'ready' }
  | { type: 'vars'; values: Record<string, string> }
  | { type: 'state'; state: PlayerState }
  | { type: 'end' };

export const channelName = (id: string) => `pp-present-${id}`;

/** Decode every image of the deck so the first transition never stutters. */
export async function warmUp(deck: Deck) {
  const fonts = loadDeckFonts(deck);
  await preloadDeckAssets(deck);
  const imgs = Object.values(deck.assets).filter((a) => a.mime.startsWith('image/'));
  await Promise.all(imgs.map((a) => {
    const u = assetUrlSync(a.id) || a.url;
    if (!u) return null;
    const i = new Image();
    i.src = u;
    return i.decode().catch(() => null);
  }));
  await fonts;
  await document.fonts.ready;
}

/** Pointer state during the show. Nothing but the slide is shown until the mouse moves (cursor), and
 *  the controls only appear when it goes to the bottom middle of the screen, where they are. */
function usePointer(ms = 2200) {
  const [idle, setIdle] = useState(true);
  const [controls, setControls] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = (e: PointerEvent) => {
      setIdle(false);
      setControls(e.clientY > window.innerHeight - 100 && Math.abs(e.clientX - window.innerWidth / 2) < 240);
      clearTimeout(t);
      t = setTimeout(() => { setIdle(true); setControls(false); }, ms);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    return () => { clearTimeout(t); window.removeEventListener('pointermove', wake); window.removeEventListener('pointerdown', wake); };
  }, [ms]);
  return { idle, controls };
}

function Laser({ on }: { on: boolean }) {
  const [p, setP] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!on) return;
    const m = (e: PointerEvent) => setP({ x: e.clientX, y: e.clientY });
    window.addEventListener('pointermove', m);
    return () => window.removeEventListener('pointermove', m);
  }, [on]);
  if (!on || !p) return null;
  return <div className="laser" style={{ left: p.x, top: p.y }} />;
}

function SlideGrid({ deck, current, onPick, onClose }: { deck: Deck; current: number; onPick: (i: number) => void; onClose: () => void }) {
  return (
    <div className="slide-grid-overlay" onClick={onClose}>
      <div className="slide-grid" onClick={(e) => e.stopPropagation()}>
        {deck.slides.map((s, i) => (
          <button key={s.id} className={'sg-item' + (i === current ? ' on' : '') + (s.hidden ? ' skipped' : '')} onClick={() => onPick(i)}>
            <SlideThumb slide={s} theme={deck.theme} width={deck.width} height={deck.height} boxWidth={220} />
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface Props {
  deck?: Deck;
  start: number;
  presenter?: boolean;
  onExit: () => void;
  /** Told each slide the show moves to, so the page can carry on from there afterwards. */
  onIndex?: (index: number) => void;
  /** URL to open for the audience window in presenter mode. */
  audienceUrl?: string;
  channelId?: string;
}

export function Slideshow({ deck: deckProp, start, presenter, onExit, onIndex, audienceUrl, channelId }: Props) {
  useWakeLock();
  const storeDeck = useEditor((s) => s.deck);
  const docId = useEditor((s) => s.docId);
  const deck = (deckProp || storeDeck)!;
  const [ready, setReady] = useState(false);
  const [fs, setFs] = useState(!!document.fullscreenElement);
  const ref = useRef<HTMLDivElement>(null);
  const player = useRef<PlayerControl>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [grid, setGrid] = useState(false);
  const gridRef = useRef(grid);
  gridRef.current = grid;
  const [laser, setLaser] = useState(false);
  const { idle, controls } = usePointer();
  const chan = useRef<BroadcastChannel | null>(null);
  const audience = useRef<Window | null>(null);
  const [presenterMode, setPresenterMode] = useState(!!presenter);
  const manualFs = useRef(false);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  // Answers typed during the show: a show started from its first slide begins afresh; one
  // started further on keeps what was entered (an accidental Esc, a reload, a crash).
  useState(() => {
    const first = deck.slides.findIndex((x) => !x.hidden);
    live.open(deck.id, { fresh: start <= Math.max(0, first) });
    return 0;
  });
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;
  useEffect(() => { if (state) onIndexRef.current?.(state.index); }, [state?.index]); // eslint-disable-line
  const toggleFs = () => { manualFs.current = true; if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => { if (alive) setReady(true); }, 1500); // never block for long
    warmUp(deck).finally(() => { if (alive) { clearTimeout(t); setReady(true); } });
    return () => { alive = false; clearTimeout(t); };
  }, []); // eslint-disable-line

  // Fullscreen (audience view) — presenter mode stays windowed.
  // Leaving full screen only ends the show when it was the presenter's Esc. Switching windows, a
  // notification or plugging in a projector can also end full screen: then the show carries on and
  // the next click or key press goes back to full screen.
  useEffect(() => {
    type Kb = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };
    const kb = (navigator as unknown as { keyboard?: Kb }).keyboard;
    // Chrome / Edge: claim Esc while full screen, so a tap reaches the slideshow (which ends the show)
    // and the browser only leaves full screen on a long press.
    let escLocked = false;
    const lockEsc = () => { if (document.fullscreenElement && kb?.lock) kb.lock(['Escape']).then(() => { escLocked = true; }, () => { escLocked = false; }); };
    // Usually already full screen (requested synchronously by the Play action).
    if (!presenterMode && !document.fullscreenElement && navigator.userActivation?.isActive) document.documentElement.requestFullscreen?.().then(lockEsc, () => {});
    else lockEsc();
    let lastAway = 0; // last time the window was hidden or lost focus
    const away = () => { lastAway = performance.now(); };
    const onVis = () => { if (document.visibilityState === 'hidden') away(); };
    let wantFs = false;
    const restore = () => {
      if (!wantFs || document.fullscreenElement || presenterMode) return;
      wantFs = false;
      document.documentElement.requestFullscreen?.().then(lockEsc, () => {});
    };
    // What was full screen last: the page, or a video on it (its own full-screen button).
    let fsEl: Element | null = document.fullscreenElement;
    // A video's own full screen ending can take the page out a moment later, or (Safari's native
    // video player) without ever showing up as the full-screen element: remember when one was seen.
    let mediaFsAt = -1e9;
    const onMediaFs = (e: Event) => { const t = e.target as Element | null; if (t && t !== document.documentElement && (t.tagName === 'VIDEO' || t.tagName === 'IFRAME')) mediaFsAt = performance.now(); };
    const inVideo = () => { const a = document.activeElement; return !!a && (a.tagName === 'IFRAME' || a.tagName === 'VIDEO'); };
    const onFs = () => {
      const now = !!document.fullscreenElement;
      const was = fsEl;
      fsEl = document.fullscreenElement;
      if (fsEl && fsEl !== document.documentElement) mediaFsAt = performance.now();
      if (was && was !== document.documentElement) mediaFsAt = performance.now();
      setFs(now);
      if (now) { lockEsc(); manualFs.current = false; return; }
      const wasLocked = escLocked;
      escLocked = false;
      if ((inVideo() || performance.now() - mediaFsAt < 4000) && !manualFs.current && !presenterMode) {
        // A video (a YouTube player, or a video's own controls) left full screen and the browser took
        // the page out with it: carry on with the show, full screen again (or at the next click or key).
        wantFs = true;
        document.documentElement.requestFullscreen?.().then(() => { wantFs = false; lockEsc(); }, () => {});
        return;
      }
      if (!manualFs.current && !presenterMode) {
        // Without the Esc lock, a full-screen exit while the window is in front is taken as Esc
        // (the browser swallows that key); one while it's hidden or just lost focus is not.
        const accidental = wasLocked || answering() || document.visibilityState === 'hidden' || !document.hasFocus() || performance.now() - lastAway < 1500;
        if (accidental) wantFs = true;
        else onExitRef.current();
      }
      manualFs.current = false;
    };
    document.addEventListener('fullscreenchange', onFs);
    for (const ev of ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitfullscreenchange']) document.addEventListener(ev, onMediaFs, true);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', away);
    window.addEventListener('pointerdown', restore, true);
    window.addEventListener('keydown', restore, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      for (const ev of ['webkitbeginfullscreen', 'webkitendfullscreen', 'webkitfullscreenchange']) document.removeEventListener(ev, onMediaFs, true);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', away);
      window.removeEventListener('pointerdown', restore, true);
      window.removeEventListener('keydown', restore, true);
      kb?.unlock?.();
      if (document.fullscreenElement) { manualFs.current = true; document.exitFullscreen().catch(() => {}); }
    };
  }, [presenterMode]);

  // Presenter: open audience window + channel.
  const cid = channelId || docId || deck.id;
  useEffect(() => {
    if (!presenterMode) return;
    const bc = new BroadcastChannel(channelName(cid));
    chan.current = bc;
    bc.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.type === 'ready') {
        bc.postMessage({ type: 'vars', values: live.all() } satisfies ChannelMsg);
        const s = player.current?.getState(); if (s) bc.postMessage({ type: 'goto', index: s.index, step: s.step } satisfies ChannelMsg);
      }
    };
    // answers reach the audience window as they're typed
    const unsub = live.subscribe(() => bc.postMessage({ type: 'vars', values: live.all() } satisfies ChannelMsg));
    const url = appUrl(audienceUrl || `/play/${cid}?slide=${start}`);
    const w = window.open(url, 'pp-audience', 'popup=yes,width=1280,height=760');
    if (!w) toast('Allow pop-ups to open the audience window, or press “Open Audience Window”.');
    audience.current = w;
    return () => { unsub(); bc.postMessage({ type: 'end' } satisfies ChannelMsg); bc.close(); chan.current = null; try { audience.current?.close(); } catch { /* ignore */ } };
  }, [presenterMode]); // eslint-disable-line

  const send = (m: ChannelMsg) => chan.current?.postMessage(m);
  const next = useCallback(() => { player.current?.next(); send({ type: 'cmd', cmd: 'next' }); }, []);
  const prev = useCallback(() => { player.current?.prev(); send({ type: 'cmd', cmd: 'prev' }); }, []);
  const goto = useCallback((i: number) => { player.current?.goto(i); send({ type: 'goto', index: i, step: 0 }); setGrid(false); }, []);

  // Extra keys (G = grid, L = laser, F = fullscreen)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; // typing an answer
      // Esc while a video on the slide is full screen: back to the slide, not the end of the show
      if (e.key === 'Escape' && document.fullscreenElement && document.fullscreenElement !== document.documentElement) {
        e.preventDefault(); e.stopImmediatePropagation();
        document.exitFullscreen().catch(() => {});
        return;
      }
      if (e.key === 'Escape' && gridRef.current) { setGrid(false); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (e.key === 'g' || e.key === 'G' || e.key === '-') { setGrid((g) => !g); e.stopImmediatePropagation(); }
      else if (e.key === 'l' || e.key === 'L') setLaser((x) => !x);
      else if (e.key === 'f' || e.key === 'F') toggleFs();
      else if (presenterMode) {
        const keyNext = ['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'n', 'N'];
        const keyPrev = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'];
        if (keyNext.includes(e.key)) { e.preventDefault(); next(); }
        else if (keyPrev.includes(e.key)) { e.preventDefault(); prev(); }
        else if (e.key === 'Escape') onExit();
        else if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
          const s = e.key.toLowerCase() === 'b' ? 'black' : 'white';
          const cur = player.current?.getState().screen;
          const nx = cur === s ? 'none' : s;
          player.current?.setScreen(nx); send({ type: 'screen', screen: nx });
        }
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [presenterMode, next, prev, onExit]);

  const startIdx = Math.min(Math.max(0, start), deck.slides.length - 1);

  if (presenterMode) {
    return createPortal(
      <LiveProvider deck={deck} show>
      <PresenterView deck={deck} start={startIdx} playerRef={player} state={state} setState={setState} onAction={(a) => send({ type: 'act', action: a })}
        onNext={next} onPrev={prev} onGoto={goto} onExit={onExit}
        onReopen={() => { const w = window.open(appUrl(audienceUrl || `/play/${cid}?slide=${state?.index ?? start}`), 'pp-audience', 'popup=yes,width=1280,height=760'); audience.current = w; }}
        onSingle={() => { send({ type: 'end' }); setPresenterMode(false); }} />
      </LiveProvider>,
      document.body,
    );
  }

  return createPortal(
    <LiveProvider deck={deck} show>
    <div ref={ref} className={'slideshow' + (idle ? ' idle' : '') + (controls ? ' controls-on' : '') + (laser ? ' laser-on' : '')}>
      {ready ? (
        <ShowGuard start={startIdx} total={deck.slides.length} safe={(st) => <SafeShow ref={player} deck={deck} startIndex={st} onExit={onExit} onState={setState} />}>{(st, k, track) => <Player key={k} ref={player} deck={deck} startIndex={st} onExit={onExit} onIndex={track} onState={setState} />}</ShowGuard>
      ) : <div className="ss-loading"><div className="spinner" /></div>}
      <div className="player-controls glass" onClick={(e) => e.stopPropagation()}>
        <button title="Previous (←)" onClick={prev}><ChevronLeft size={18} /></button>
        <span className="pc-count">{state ? `${state.index + 1} / ${state.total}` : ''}</span>
        <button title="Next (→)" onClick={next}><ChevronRight size={18} /></button>
        <span className="pc-sep" />
        <button title="All slides (G)" onClick={() => setGrid(true)}><Grid3x3 size={16} /></button>
        <button title="Laser pointer (L)" className={laser ? 'on' : ''} onClick={() => setLaser(!laser)}><span className="pc-laser" /></button>
        <button title={fs ? 'Exit full screen (F)' : 'Full screen (F)'} onClick={toggleFs}>{fs ? <Minimize size={16} /> : <Maximize size={16} />}</button>
        <button title="End slideshow (Esc)" onClick={onExit}><X size={17} /></button>
      </div>
      <Laser on={laser} />
      {grid && <SlideGrid deck={deck} current={state?.index ?? 0} onPick={goto} onClose={() => setGrid(false)} />}
    </div>
    </LiveProvider>,
    document.body,
  );
}

// ============================================================================
// Presenter view
// ============================================================================

function fmtTime(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(ss).padStart(2, '0');
}

function PresenterView({ deck, start, playerRef, state, setState, onAction, onNext, onPrev, onGoto, onExit, onReopen, onSingle }: {
  deck: Deck; start: number; playerRef: React.RefObject<PlayerControl | null>; state: PlayerState | null; setState: (s: PlayerState) => void; onAction: (a: PlayerAction) => void;
  onNext: () => void; onPrev: () => void; onGoto: (i: number) => void; onExit: () => void; onReopen: () => void; onSingle: () => void;
}) {
  const [t0, setT0] = useState(() => Date.now());
  const [paused, setPaused] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [notesSize, setNotesSize] = useState(() => Number(localStorage.getItem('pp.notesSize')) || 22);
  const [grid, setGrid] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { localStorage.setItem('pp.notesSize', String(notesSize)); }, [notesSize]);
  const elapsed = (paused ?? now) - t0;
  const idx = state?.index ?? start;
  const slide = deck.slides[idx];
  let nextIdx = idx + 1;
  while (deck.slides[nextIdx]?.hidden) nextIdx++;
  const nextSlide = deck.slides[nextIdx];
  const buildsLeft = state ? state.steps - state.step : 0;

  return (
    <div className="presenter">
      <header className="pv-top">
        <div className="pv-clock">{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
        <div className="pv-timer">
          <span className={paused ? 'paused' : ''}>{fmtTime(elapsed)}</span>
          <button className="pv-btn" title={paused ? 'Resume' : 'Pause'} onClick={() => { if (paused) { setT0(t0 + (Date.now() - paused)); setPaused(null); } else setPaused(Date.now()); }}>{paused ? <PlayIcon size={14} /> : <Pause size={14} />}</button>
          <button className="pv-btn" title="Reset timer" onClick={() => { setT0(Date.now()); setPaused(null); }}><RotateCcw size={14} /></button>
        </div>
        <div className="pv-right">
          <button className="pv-btn wide" onClick={onReopen}><MonitorPlay size={14} /> Open Audience Window</button>
          <button className="pv-btn wide" onClick={onSingle}>Play Without Presenter View</button>
          <button className="pv-btn wide danger" onClick={onExit}>End Show</button>
        </div>
      </header>
      <div className="pv-main">
        <div className="pv-current">
          <div className="pv-label">Current — Slide {idx + 1} of {deck.slides.length}{buildsLeft > 0 ? ` · ${buildsLeft} build${buildsLeft > 1 ? 's' : ''} remaining` : ''}</div>
          <div className="pv-stage" onClick={(e) => { if ((e.target as Element).closest('.live-field') || swallowAnswerClick()) return; onNext(); }}>
            <ShowGuard start={start} total={deck.slides.length} safe={(st) => <SafeShow ref={playerRef} deck={deck} startIndex={st} onState={setState} keys={false} />}>{(st, k, track) => <Player key={k} ref={playerRef} deck={deck} startIndex={st} interactive={false} pointer onAction={onAction} onIndex={track} onState={setState} sounds={false} />}</ShowGuard>
          </div>
        </div>
        <div className="pv-side">
          <div className="pv-label">Next</div>
          <div className="pv-next">
            {nextSlide ? <SlideThumb slide={nextSlide} theme={deck.theme} width={deck.width} height={deck.height} boxWidth={360} /> : <div className="pv-end">End of slideshow</div>}
          </div>
          <div className="pv-notes-head">
            <span className="pv-label">Notes</span>
            <span>
              <button className="pv-btn" title="Smaller" onClick={() => setNotesSize(Math.max(12, notesSize - 2))}><Minus size={13} /></button>
              <button className="pv-btn" title="Larger" onClick={() => setNotesSize(Math.min(64, notesSize + 2))}><Plus size={13} /></button>
            </span>
          </div>
          <div className="pv-notes" style={{ fontSize: notesSize }}>{slide?.notes || <span className="pv-empty">No notes for this slide.</span>}</div>
          <LiveAnswers deck={deck} current={idx} />
        </div>
      </div>
      <footer className="pv-bottom">
        <button className="pv-btn big" onClick={onPrev}><ChevronLeft size={20} /> Previous</button>
        <button className="pv-btn big" onClick={() => setGrid(true)}><Grid3x3 size={16} /> Slides</button>
        <button className="pv-btn big primary" onClick={onNext}>Next <ChevronRight size={20} /></button>
      </footer>
      {grid && <SlideGrid deck={deck} current={idx} onPick={(i) => { onGoto(i); setGrid(false); }} onClose={() => setGrid(false)} />}
    </div>
  );
}
