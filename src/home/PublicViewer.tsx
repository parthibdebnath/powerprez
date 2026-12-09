import { useEffect, useRef, useState } from 'react';
import { Play, Download, MonitorPlay, Maximize } from 'lucide-react';
import type { Deck } from '../model/types';
import { putAsset } from '../io/db';
import { Slideshow } from '../present/Slideshow';
import { Player, type PlayerControl } from '../present/Player';
import { deckToBlob, downloadBlob } from '../io/file';
import { toast } from '../store/editor';

import { loadPublic } from './loadPublic';
import { live } from '../engine/live';
import { ShowGuard } from '../present/ShowGuard';
import { SafeShow } from '../present/SafeShow';
import { useWakeLock } from '../present/wakeLock';

/** Public, read-only viewer for shared links. Inline player + full-screen play. */
export function PublicViewer({ id }: { id: string }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<null | { presenter: boolean }>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const at = useRef(0); // slide the page's own player is on
  const [shown, setShown] = useState(0); // the same, for the slide box
  const [resume, setResume] = useState(0); // bumped to restart the page's player where the show left off
  const player = useRef<PlayerControl>(null);
  const showAt = useRef(0);
  const [jump, setJump] = useState<string | null>(null); // the slide box while typing
  useWakeLock(); // a shared link is usually opened to present it

  useEffect(() => {
    loadPublic(id, (done, total) => setProgress({ done, total })).then((d) => { live.open('pub:' + id, { fresh: true }); setDeck(d); document.title = d.title; }).catch((e) => setError((e as Error).message));
  }, [id]);

  const download = async () => {
    if (!deck) return;
    toast('Preparing download…');
    try {
      // Pull remote media into local storage so the file is self-contained.
      const copy: Deck = structuredClone(deck);
      for (const a of Object.values(copy.assets)) {
        if (!a.url) continue;
        const b = await (await fetch(a.url)).blob();
        await putAsset(a.id, b);
        delete a.url;
      }
      downloadBlob(await deckToBlob(copy), (deck.title || 'Presentation') + '.pprez');
    } catch {
      toast('Download failed.');
    }
  };

  // Slide numbers count the slides that are shown (hidden ones are skipped in the show).
  const visible = deck ? deck.slides.map((x, i) => (x.hidden ? -1 : i)).filter((i) => i >= 0) : [];
  const numberOf = (i: number) => { const k = visible.findIndex((v) => v >= i); return k < 0 ? visible.length : k + 1; };
  const goTo = (n: number) => {
    if (!visible.length || !Number.isFinite(n)) return;
    const i = visible[Math.max(1, Math.min(visible.length, Math.round(n))) - 1];
    at.current = i; setShown(i);
    player.current?.goto(i);
  };
  const endShow = () => { at.current = showAt.current; setShown(showAt.current); setResume((r) => r + 1); setPlaying(null); };
  const present = (presenter: boolean) => { showAt.current = at.current; setPlaying({ presenter }); };

  if (error) return <div className="center-fill col"><img src={`${import.meta.env.BASE_URL}icon.svg`} width={56} height={56} alt="" /><div className="empty-title">{error}</div></div>;
  if (!deck) return <div className="center-fill col"><div className="spinner" />{progress && progress.total > 1 && <div className="pub-hint">Getting the presentation ready… {progress.done} of {progress.total} files</div>}</div>;

  return (
    <div className="public">
      <header className="pub-head">
        <div className="pub-title"><img src={`${import.meta.env.BASE_URL}icon.svg`} width={22} height={22} alt="" /><span>{deck.title}</span></div>
        <div className="pub-actions">
          {deck.settings.allowDownload && <button className="btn" onClick={download}><Download size={14} /> Download</button>}
          <button className="btn icon" title="Presenter view: notes and a timer here, slides in a second window" aria-label="Presenter view" onClick={() => present(true)}><MonitorPlay size={14} /></button>
          <button className="btn primary" onClick={(e) => { e.currentTarget.blur(); document.documentElement.requestFullscreen?.().catch(() => {}); present(false); }}><Play size={13} fill="currentColor" /> Present</button>
        </div>
      </header>
      <main className="pub-stage">
        <div className="pub-frame">
          {/* not while the full-screen show is up: its animations would keep running underneath */}
          {!playing && <ShowGuard key={resume} start={at.current} total={deck.slides.length} safe={(st) => <SafeShow deck={deck} startIndex={st} />}>{(st, k, track) => <Player key={k} ref={player} deck={deck} startIndex={st} onIndex={(i) => { at.current = i; track(i); queueMicrotask(() => setShown(i)); /* reported while the player renders */ }} />}</ShowGuard>}
          <button className="pub-fs" title="Full screen" onClick={() => { document.documentElement.requestFullscreen?.().catch(() => {}); present(false); }}><Maximize size={16} /></button>
        </div>
        <div className="pub-hint">
          <form className="pub-goto" onSubmit={(e) => { e.preventDefault(); if (jump != null) goTo(Number(jump)); setJump(null); (e.currentTarget.elements[0] as HTMLInputElement).blur(); }}>
            Slide <input className="field" inputMode="numeric" aria-label="Go to slide" title="Type a slide number and press Return"
              value={jump ?? String(numberOf(shown))} onFocus={(e) => { setJump(''); e.currentTarget.select(); }} onBlur={() => setJump(null)}
              onChange={(e) => setJump(e.target.value.replace(/\D/g, '').slice(0, 4))} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.blur(); }} /> of {visible.length}
          </form>
          <span>· Click the slide or press → to advance</span>
        </div>
      </main>
      {playing && (
        <Slideshow deck={deck} start={showAt.current} presenter={playing.presenter} onExit={endShow} onIndex={(i) => { showAt.current = i; }}
          channelId={id} audienceUrl={`/p/${id}?audience=1&slide=${showAt.current}`} />
      )}
    </div>
  );
}
