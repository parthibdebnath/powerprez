import { useEffect, useRef, useState } from 'react';
import { Play, Download, MonitorPlay, Maximize } from 'lucide-react';
import type { Deck } from '../model/types';
import { putAsset } from '../io/db';
import { Slideshow } from '../present/Slideshow';
import { Player } from '../present/Player';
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

  if (error) return <div className="center-fill col"><img src={`${import.meta.env.BASE_URL}icon.svg`} width={56} height={56} alt="" /><div className="empty-title">{error}</div></div>;
  if (!deck) return <div className="center-fill col"><div className="spinner" />{progress && progress.total > 1 && <div className="pub-hint">Getting the presentation ready… {progress.done} of {progress.total} files</div>}</div>;

  return (
    <div className="public">
      <header className="pub-head">
        <div className="pub-title"><img src={`${import.meta.env.BASE_URL}icon.svg`} width={22} height={22} alt="" /><span>{deck.title}</span></div>
        <div className="pub-actions">
          {deck.settings.allowDownload && <button className="btn" onClick={download}><Download size={14} /> Download</button>}
          <button className="btn icon" title="Presenter view: notes and a timer here, slides in a second window" aria-label="Presenter view" onClick={() => setPlaying({ presenter: true })}><MonitorPlay size={14} /></button>
          <button className="btn primary" onClick={(e) => { e.currentTarget.blur(); document.documentElement.requestFullscreen?.().catch(() => {}); setPlaying({ presenter: false }); }}><Play size={13} fill="currentColor" /> Present</button>
        </div>
      </header>
      <main className="pub-stage">
        <div className="pub-frame">
          {/* not while the full-screen show is up: its animations would keep running underneath */}
          {!playing && <ShowGuard start={at.current} total={deck.slides.length} safe={(st) => <SafeShow deck={deck} startIndex={st} />}>{(st, k, track) => <Player key={k} deck={deck} startIndex={st} onIndex={(i) => { at.current = i; track(i); }} />}</ShowGuard>}
          <button className="pub-fs" title="Full screen" onClick={() => { document.documentElement.requestFullscreen?.().catch(() => {}); setPlaying({ presenter: false }); }}><Maximize size={16} /></button>
        </div>
        <div className="pub-hint">Click the slide or press → to advance · {deck.slides.filter((s) => !s.hidden).length} slides</div>
      </main>
      {playing && (
        <Slideshow deck={deck} start={0} presenter={playing.presenter} onExit={() => setPlaying(null)}
          channelId={id} audienceUrl={`/p/${id}?audience=1&slide=0`} />
      )}
    </div>
  );
}
