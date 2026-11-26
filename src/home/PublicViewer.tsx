import { useEffect, useState } from 'react';
import { Play, Download, MonitorPlay, Maximize } from 'lucide-react';
import type { Deck } from '../model/types';
import { fetchPublished } from '../io/publish';
import { registerRemoteAssets, putAsset } from '../io/db';
import { sanitizeDeck } from '../render/sanitize';
import { migrateDeck } from '../model/migrate';
import { Slideshow } from '../present/Slideshow';
import { Player } from '../present/Player';
import { deckToBlob, downloadBlob } from '../io/file';
import { toast } from '../store/editor';

export async function loadPublic(id: string): Promise<Deck> {
  const d = migrateDeck(sanitizeDeck(await fetchPublished(id)));
  registerRemoteAssets(d.assets);
  return d;
}

/** Public, read-only viewer for shared links. Inline player + full-screen play. */
export function PublicViewer({ id }: { id: string }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<null | { presenter: boolean }>(null);

  useEffect(() => {
    loadPublic(id).then((d) => { setDeck(d); document.title = d.title; }).catch((e) => setError((e as Error).message));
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

  if (error) return <div className="center-fill col"><img src="/icon.svg" width={56} height={56} alt="" /><div className="empty-title">{error}</div></div>;
  if (!deck) return <div className="center-fill"><div className="spinner" /></div>;

  return (
    <div className="public">
      <header className="pub-head">
        <div className="pub-title"><img src="/icon.svg" width={22} height={22} alt="" /><span>{deck.title}</span></div>
        <div className="pub-actions">
          {deck.settings.allowDownload && <button className="btn" onClick={download}><Download size={14} /> Download</button>}
          <button className="btn" onClick={() => setPlaying({ presenter: true })}><MonitorPlay size={14} /> Present</button>
          <button className="btn primary" onClick={() => { document.documentElement.requestFullscreen?.().catch(() => {}); setPlaying({ presenter: false }); }}><Play size={13} fill="currentColor" /> Play</button>
        </div>
      </header>
      <main className="pub-stage">
        <div className="pub-frame">
          <Player deck={deck} startIndex={0} interactive={!playing} />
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
