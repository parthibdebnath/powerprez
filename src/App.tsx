import { useEffect, useRef, useState } from 'react';
import type { Route } from './router';
import { navigate } from './router';
import type { Deck } from './model/types';
import { loadDoc } from './io/db';
import { loadDeck, closeDeck, useEditor } from './store/editor';
import { Editor } from './editor/Editor';
import { Home } from './home/Home';
import { MenuHost } from './ui/Menu';
import { AlertHost } from './ui/Dialog';
import { Player, type PlayerControl } from './present/Player';
import { channelName, warmUp, type ChannelMsg } from './present/Slideshow';
import { migrateDeck } from './model/migrate';
import { PublicViewer, loadPublic } from './home/PublicViewer';
import './styles/ui.css';
import './styles/app.css';

function Toast() {
  const t = useEditor((s) => s.toast);
  return t ? <div className="toast" key={t.id}>{t.msg}</div> : null;
}

function EditorRoute({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading');
  useEffect(() => {
    let alive = true;
    loadDoc(id).then((d) => {
      if (!alive) return;
      if (!d) { setState('missing'); return; }
      loadDeck(migrateDeck(d), id);
      document.title = `${d.title} — Powerprez`;
      setState('ok');
    }).catch(() => setState('missing'));
    return () => { alive = false; closeDeck(); document.title = 'Powerprez'; };
  }, [id]);
  if (state === 'loading') return <div className="center-fill"><div className="spinner" /></div>;
  if (state === 'missing') return (
    <div className="center-fill col">
      <div className="empty-title">This presentation isn’t on this computer.</div>
      <button className="btn large primary" onClick={() => navigate('/')}>Show All Presentations</button>
    </div>
  );
  return <Editor />;
}

/** Audience window for presenter view (driven over BroadcastChannel). */
function AudienceRoute({ id, slide, publicId }: { id: string; slide: number; publicId?: boolean }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [ended, setEnded] = useState(false);
  const player = useRef<PlayerControl>(null);
  const [needsFs, setNeedsFs] = useState(true);
  useEffect(() => {
    (publicId ? loadPublic(id) : loadDoc(id).then((d) => (d ? migrateDeck(d) : null))).then(async (d) => {
      if (!d) return;
      await warmUp(d);
      setDeck(d);
      document.title = `${d.title} — Audience`;
    });
  }, [id, publicId]);
  useEffect(() => {
    if (!deck) return;
    const bc = new BroadcastChannel(channelName(id));
    bc.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.type === 'cmd') (m.cmd === 'next' ? player.current?.next() : player.current?.prev());
      else if (m.type === 'goto') player.current?.goto(m.index, m.step);
      else if (m.type === 'screen') player.current?.setScreen(m.screen);
      else if (m.type === 'end') { setEnded(true); setTimeout(() => window.close(), 200); }
    };
    bc.postMessage({ type: 'ready' } satisfies ChannelMsg);
    return () => bc.close();
  }, [deck, id]);
  if (ended) return <div className="center-fill dark">The slideshow has ended.</div>;
  if (!deck) return <div className="center-fill dark"><div className="spinner" /></div>;
  return (
    <div className="audience" onClick={() => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => setNeedsFs(false)).catch(() => {}); }}>
      <Player ref={player} deck={deck} startIndex={slide} interactive={false} />
      {needsFs && !document.fullscreenElement && <div className="aud-hint">Move this window to the projector, then click to go full screen</div>}
    </div>
  );
}

export default function App({ route }: { route: Route }) {
  return (
    <>
      {route.name === 'home' && <Home />}
      {route.name === 'edit' && <EditorRoute key={route.id} id={route.id} />}
      {route.name === 'play' && <AudienceRoute id={route.id} slide={route.slide} />}
      {route.name === 'public' && (new URLSearchParams(location.search).get('audience')
        ? <AudienceRoute id={route.id} slide={Number(new URLSearchParams(location.search).get('slide') || 0)} publicId />
        : <PublicViewer id={route.id} />)}
      <MenuHost />
      <AlertHost />
      <Toast />
    </>
  );
}

